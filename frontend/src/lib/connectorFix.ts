/**
 * Copyable remediation artifacts for the Connector Debugger: a read-only API check or fix command
 * per fault category, and a plain-text evidence summary for the ticket or auditor workpaper.
 * Every command is read-only; write remediation still goes through the human gate.
 */
import type { ConnectorDebugResponse, ConnectorLog } from '../api/types';

type Provider = 'okta' | 'entra' | 'aws' | 'drata';

const BASE: Record<Provider, string> = {
  okta: 'https://corp.okta.example',
  entra: 'https://graph.entra.example',
  aws: 'https://iam.aws.example',
  drata: 'https://api.drata.example',
};

const AUTH: Record<Provider, string> = {
  okta: '-H "Authorization: SSWS $OKTA_API_TOKEN"',
  entra: '-H "Authorization: Bearer $GRAPH_TOKEN"',
  aws: '',
  drata: '-H "Authorization: Bearer $DRATA_API_KEY"',
};

const TOKEN_VAR: Record<Provider, string> = {
  okta: 'OKTA_ACCESS_TOKEN',
  entra: 'GRAPH_TOKEN',
  aws: 'AWS_SESSION_TOKEN',
  drata: 'DRATA_API_KEY',
};

function providerOf(raw: string): Provider {
  const p = raw.toLowerCase();
  if (p.includes('okta')) return 'okta';
  if (p.includes('entra') || p.includes('azure')) return 'entra';
  if (p.includes('aws') || p.includes('iam')) return 'aws';
  return 'drata';
}

/** Accepts both seed shapes: a full URL, or "GET /path", or an AWS action like "iam:ListRoles". */
function urlOf(endpoint: string, provider: Provider): string {
  const e = endpoint.trim();
  if (/^https?:\/\//.test(e)) return e;
  const path = e.replace(/^(GET|POST|PUT|PATCH|DELETE)\s+/i, '');
  return path.startsWith('/') ? `${BASE[provider]}${path}` : BASE[provider];
}

const jwtClaims = (v: string, claims: string) => `echo "$${v}" | cut -d. -f2 | base64 --decode 2>/dev/null | jq '${claims}'`;

export function fixCommand(result: ConnectorDebugResponse, log: ConnectorLog | null): string {
  const provider = providerOf(log?.provider ?? result.provider ?? result.connector_name);
  const url = urlOf(log?.endpoint ?? '', provider);
  const auth = AUTH[provider];
  const curl = (extra = '') => `curl -sS ${extra}"${url}" ${auth}`.trim();
  const head = `# ${result.connector_name}: ${result.fault_category} (read only check)`;

  switch (result.fault_category) {
    case 'pagination_cutoff':
      if (provider === 'aws') return [head, "aws iam list-users --max-items 1000 --query '[IsTruncated, Marker]'", '# Keep paging while IsTruncated is true; assert fetched count equals total before commit.'].join('\n');
      if (provider === 'entra') return [head, `${curl()} | jq '{count: (.value | length), next: ."@odata.nextLink"}'`, '# Follow @odata.nextLink until it is absent.'].join('\n');
      if (provider === 'okta') return [head, `${curl('-D /dev/stdout -o /dev/null ')} | grep -i '^link:'`, '# Expect rel="next" on every page but the last; assert fetched equals totalResults.'].join('\n');
      return [head, `${curl()} | jq '{page: .page, total: .total, returned: (.data | length)}'`].join('\n');
    case 'rate_limit_429':
      return [head, `${curl('-D /dev/stdout -o /dev/null ')} | grep -iE '^(retry-after|x-rate-limit-(limit|remaining|reset)):'`, '# Back off for Retry-After seconds with jitter before the next page.'].join('\n');
    case 'iam_explicit_deny':
      return [
        head,
        'aws iam simulate-principal-policy --policy-source-arn "$CONNECTOR_ROLE_ARN" \\',
        '  --action-names iam:ListUsers iam:ListRoles iam:GetAccountAuthorizationDetails \\',
        "  --query 'EvaluationResults[].[EvalActionName,EvalDecision,MatchedStatements[0].SourcePolicyId]' --output table",
      ].join('\n');
    case 'expired_token':
      if (provider === 'aws') return [head, 'aws sts get-caller-identity', "aws configure export-credentials --format env | grep -i expiration"].join('\n');
      return [head, jwtClaims(TOKEN_VAR[provider], '{exp: (.exp | todate), iat: (.iat | todate)}'), `${curl('-o /dev/null -w "%{http_code}\\n" ')}`].join('\n');
    case 'oauth_scope_denied':
    case 'idp_403_handoff':
      if (provider === 'aws') return [head, 'aws sts get-caller-identity', 'aws iam list-attached-role-policies --role-name "$CONNECTOR_ROLE_NAME"'].join('\n');
      return [head, jwtClaims(TOKEN_VAR[provider], '{scp, roles, aud, iss}'), `${curl('-o /dev/null -w "%{http_code}\\n" ')}`, '# Expect 200 once the integration holds the read scope again.'].join('\n');
    case 'cross_tenant_mismatch':
      if (provider === 'aws') return [head, "aws sts get-caller-identity --query Account --output text", '# Compare against the tenant bound to this connector before any sync.'].join('\n');
      return [head, jwtClaims(TOKEN_VAR[provider], '{tid, iss, aud}'), '# The tid and iss claims must match the connector tenant of record.'].join('\n');
    case 'schema_drift':
      if (provider === 'aws') return [head, "aws iam get-account-authorization-details --max-items 1 --query 'keys(@)'"].join('\n');
      return [head, `${curl()} | jq '(.Resources // .value // .data)[0] | keys'`, '# Diff these keys against the connector mapping before re-enabling writes.'].join('\n');
    case 'healthy':
    default:
      if (provider === 'aws') return [head, 'aws sts get-caller-identity'].join('\n');
      return [head, `${curl('-o /dev/null -w "%{http_code}\\n" ')}`].join('\n');
  }
}

export function evidenceSummary(result: ConnectorDebugResponse, log: ConnectorLog | null, chainHead?: string): string {
  return [
    'AegisJIT connector evidence summary',
    `Connector: ${result.connector_name} (${result.provider})`,
    log ? `Request: ${log.method} ${log.endpoint}` : 'Request: pasted payload',
    log ? `Observed: ${log.observed_at}` : null,
    `HTTP ${result.http_status} · severity ${result.severity} · fault ${result.fault_category}`,
    '',
    `Summary: ${result.summary}`,
    `Root cause: ${result.root_cause}`,
    '',
    'Evidence fields:',
    ...result.evidence_fields.map((f) => `  ${f.field} = ${f.value}`),
    '',
    'Remediation checklist:',
    ...result.remediation_steps.map((s, i) => `  ${i + 1}. ${s}`),
    '',
    `Mapped controls: ${result.mapped_controls.join(', ') || 'none'}`,
    `Auto fix eligible: ${result.safe_for_auto_fix ? 'read only re-sync only' : 'no'}`,
    `Human gate: ${result.human_gate_note}`,
    chainHead ? `Receipt chain head: sha256 ${chainHead}` : null,
  ]
    .filter((l) => l !== null)
    .join('\n');
}
