/**
 * Operator artifacts for the policy diff: least-privilege derivation, SOD/NIST/OWASP citations,
 * and copyable IAM JSON, AWS CLI / Terraform scope, and signed evidence bundles.
 *
 * The least-privilege table mirrors `backend/app/guardrails/agentic_policy.py::recommend_scope`
 * so the live API and the static in-browser engine propose the same replacement actions.
 */
import type { PolicyDecision, PrincipalType, Receipt, SourceSystem } from '../api/types';
import { canonicalJson, sha256Hex } from '../api/sha256';

export const MAX_JIT_MINUTES = 240;

const LEAST_PRIVILEGE: Record<string, string[]> = {
  s3: ['s3:GetObject', 's3:ListBucket'],
  iam: ['iam:GetRole', 'iam:ListAttachedRolePolicies'],
  ec2: ['ec2:DescribeInstances'],
  eks: ['eks:DescribeCluster'],
  ssm: ['ssm:DescribeInstanceInformation'],
  lambda: ['lambda:GetFunction'],
  kms: ['kms:DescribeKey'],
  logs: ['logs:FilterLogEvents'],
  dynamodb: ['dynamodb:GetItem', 'dynamodb:Query'],
  codedeploy: ['codedeploy:GetDeployment'],
  directory: ['Directory.Read.All'],
  user: ['User.Read.All'],
  group: ['Group.Read.All'],
  okta: ['okta.users.read', 'okta.groups.read'],
};

const RESOURCE_HINTS = ['s3', 'ec2', 'eks', 'lambda', 'kms', 'dynamodb', 'codedeploy'];

const PROVIDER_DEFAULT: Record<SourceSystem, string[]> = {
  'AWS IAM': ['sts:GetCallerIdentity', 's3:GetObject', 's3:ListBucket'],
  Okta: ['okta.users.read', 'okta.groups.read'],
  'Entra ID': ['User.Read.All', 'Group.Read.All'],
  Drata: ['controls:read', 'evidence:read'],
};

const ACTION_RE = /^[A-Za-z0-9_-]+[:.][A-Za-z0-9_.-]+$/;

export function scopeTokens(scope: string): string[] {
  return scope
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export const isWildcardToken = (t: string) => t.includes('*') || /^(fulladmin|administratoraccess|superadmin|globaladministrator)$/i.test(t);
export const isWildcardResource = (r: string) => r.trim() === '*' || r.trim().endsWith(':*') || r.trim().endsWith('/*');

/**
 * Enumerated replacement actions. A clean engine recommendation wins; otherwise wildcard tokens
 * are replaced by the service's read-only floor, falling back to the resource then the provider.
 */
export function leastPrivilegeActions(system: SourceSystem, resource: string, scope: string, recommended?: string): string[] {
  const rec = recommended ? scopeTokens(recommended) : [];
  if (rec.length && rec.every((t) => ACTION_RE.test(t) && !isWildcardToken(t))) return rec;
  const tokens = scopeTokens(scope);
  const safe = tokens.filter((t) => !isWildcardToken(t));
  const suggestions: string[] = [];
  for (const t of tokens.filter(isWildcardToken)) {
    const prefix = t.split(/[:.]/)[0].toLowerCase().replace(/\*/g, '');
    if (prefix && LEAST_PRIVILEGE[prefix]) suggestions.push(...LEAST_PRIVILEGE[prefix]);
  }
  if (tokens.some(isWildcardToken) && !suggestions.length) {
    const res = resource.toLowerCase();
    const hint = RESOURCE_HINTS.find((k) => res.includes(k));
    suggestions.push(...(hint ? LEAST_PRIVILEGE[hint] : PROVIDER_DEFAULT[system] ?? ['read-only:describe']));
  }
  const merged: string[] = [];
  for (const a of [...safe, ...suggestions]) if (!merged.includes(a)) merged.push(a);
  return merged.length ? merged : PROVIDER_DEFAULT[system] ?? ['read-only:describe'];
}

export function scopedResource(system: SourceSystem, resource: string): string {
  if (!isWildcardResource(resource)) return resource;
  return system === 'AWS IAM' ? 'arn:aws:iam::210000000001:role/REPLACE_WITH_NAMED_ROLE' : 'REPLACE_WITH_NAMED_RESOURCE';
}

export function boundedTtlMinutes(requestedMinutes: number): number {
  if (!Number.isFinite(requestedMinutes) || requestedMinutes <= 0) return 60;
  return Math.min(MAX_JIT_MINUTES, Math.round(requestedMinutes));
}

/* ------------------------------------------------------------------ */
/* Citations                                                            */
/* ------------------------------------------------------------------ */

export interface Citation {
  rule: string;
  title: string;
  refs: string[];
}

/** Rule catalogue citations, verbatim from `SOD_RULES[*].framework_ref` in the backend guardrails. */
const DECISION_CITES: Record<PolicyDecision, Citation> = {
  BLOCKED_WILDCARD: { rule: 'SOD-001', title: 'Zero standing or requested wildcard scopes', refs: ['OWASP ASI02', 'NIST AC-6', 'SOC 2 CC6.1'] },
  BLOCKED_DURATION: { rule: 'SOD-002', title: 'JIT duration capped at 4 hours', refs: ['NIST AC-2(2)', 'SOC 2 CC6.2'] },
  BLOCKED_SOD: { rule: 'SOD-003', title: 'Separation of duties and no self approval', refs: ['NIST AC-5', 'SOC 2 CC5.1', 'ISO 27001 A.5.3'] },
  BLOCKED_TERMINATED: { rule: 'SOD-004', title: 'Terminated or suspended principals get nothing', refs: ['NIST AC-2(3)', 'SOC 2 CC6.2', 'OWASP ASI10'] },
  BLOCKED_CROSS_TENANT: { rule: 'SOD-005', title: 'No cross tenant token reuse', refs: ['OWASP ASI03', 'NIST IA-5', 'ISO 27001 A.5.17'] },
  BLOCKED_EXPIRED_EVIDENCE: { rule: 'SOD-006', title: 'Expired evidence cannot back a claim', refs: ['SOC 2 CC4.1', 'ISO 42001 A.6.2.6', 'EU AI Act Art. 72'] },
  READY_FOR_HUMAN_GATE: { rule: 'JIT-GATE', title: 'Bounded JIT with a named human approver', refs: ['NIST AC-6', 'NIST AC-2(2)', 'SOC 2 CC6.3', 'OWASP ASI03'] },
};

const ORDER: PolicyDecision[] = [
  'BLOCKED_WILDCARD',
  'BLOCKED_DURATION',
  'BLOCKED_SOD',
  'BLOCKED_TERMINATED',
  'BLOCKED_CROSS_TENANT',
  'BLOCKED_EXPIRED_EVIDENCE',
];

/** Live rule ids are SOD-001..006; the in-browser engine reports POL-* plus SOD-01..08 pair rules. */
function decisionForRule(rule: string): PolicyDecision | null {
  const r = rule.toUpperCase();
  if (r === 'SOD-001' || r === 'POL-WILDCARD') return 'BLOCKED_WILDCARD';
  if (r === 'SOD-002' || r === 'POL-DURATION') return 'BLOCKED_DURATION';
  if (r === 'SOD-003' || /^SOD-0\d$/.test(r)) return 'BLOCKED_SOD';
  if (r === 'SOD-004' || r === 'POL-TERMINATED') return 'BLOCKED_TERMINATED';
  if (r === 'SOD-005' || r === 'POL-CROSS-TENANT') return 'BLOCKED_CROSS_TENANT';
  if (r === 'SOD-006' || r === 'POL-EXPIRED-EVIDENCE') return 'BLOCKED_EXPIRED_EVIDENCE';
  return null;
}

export function citationsFor(decision: PolicyDecision, blockedRules: string[] = []): Citation[] {
  if (decision === 'READY_FOR_HUMAN_GATE' && !blockedRules.length) return [DECISION_CITES.READY_FOR_HUMAN_GATE];
  const hit = new Set<PolicyDecision>([decision]);
  for (const r of blockedRules) {
    const d = decisionForRule(r);
    if (d) hit.add(d);
  }
  hit.delete('READY_FOR_HUMAN_GATE');
  const list = ORDER.filter((d) => hit.has(d)).map((d) => DECISION_CITES[d]);
  return list.length ? list : [DECISION_CITES.READY_FOR_HUMAN_GATE];
}

/* ------------------------------------------------------------------ */
/* Artifacts                                                            */
/* ------------------------------------------------------------------ */

export interface DiffInput {
  subjectId: string;
  principal: { id: string; name: string; type: PrincipalType };
  system: SourceSystem;
  resource: string;
  requestedScope: string;
  recommendedScope?: string;
  requestedMinutes: number;
  decision: PolicyDecision;
  blockedRules: string[];
  /** ISO start for the TTL window. Defaults to now. */
  startAt?: string;
  receipt?: Receipt | null;
  chainHead?: string;
  profileId?: string;
}

export interface DiffModel {
  removed: string[];
  added: string[];
  kept: string[];
  resource: string;
  resourceChanged: boolean;
  ttlMinutes: number;
  ttlChanged: boolean;
  expiresAt: string;
  citations: Citation[];
}

export function buildDiff(d: DiffInput): DiffModel {
  const requested = scopeTokens(d.requestedScope);
  const lp = leastPrivilegeActions(d.system, d.resource, d.requestedScope, d.recommendedScope);
  const kept = requested.filter((t) => lp.includes(t));
  const removed = requested.filter((t) => !lp.includes(t));
  const added = lp.filter((t) => !requested.includes(t));
  const ttl = boundedTtlMinutes(d.requestedMinutes);
  const start = d.startAt ? new Date(d.startAt) : new Date();
  const base = Number.isNaN(start.getTime()) ? new Date() : start;
  const resource = scopedResource(d.system, d.resource);
  return {
    removed,
    added,
    kept,
    resource,
    resourceChanged: resource !== d.resource,
    ttlMinutes: ttl,
    ttlChanged: ttl !== Math.round(d.requestedMinutes),
    expiresAt: new Date(base.getTime() + ttl * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    citations: citationsFor(d.decision, d.blockedRules),
  };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'grant';

export function iamPolicyJson(d: DiffInput, m: DiffModel): string {
  const actions = [...m.kept, ...m.added];
  if (d.system === 'AWS IAM') {
    return JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [
          {
            Sid: `AegisJit${slug(d.subjectId).replace(/-/g, '')}`,
            Effect: 'Allow',
            Action: actions,
            Resource: m.resource,
            Condition: { DateLessThan: { 'aws:CurrentTime': m.expiresAt } },
          },
        ],
      },
      null,
      2,
    );
  }
  return JSON.stringify(
    {
      grant: {
        system: d.system,
        principal: d.principal.id,
        resource: m.resource,
        scopes: actions,
        not_after: m.expiresAt,
        ttl_minutes: m.ttlMinutes,
        approval: 'named_human_required',
      },
    },
    null,
    2,
  );
}

export function cliTerraformScope(d: DiffInput, m: DiffModel): string {
  const name = `aegisjit-${slug(d.subjectId)}`;
  const actions = [...m.kept, ...m.added];
  if (d.system === 'AWS IAM') {
    const role = m.resource.match(/:role\/([^/\s]+)/)?.[1] ?? 'REPLACE_WITH_ROLE_NAME';
    return [
      '# AWS CLI: attach the bounded inline policy (save the IAM JSON as least-privilege.json first)',
      `aws iam put-role-policy --role-name ${role} --policy-name ${name} --policy-document file://least-privilege.json`,
      `aws iam simulate-principal-policy --policy-source-arn ${m.resource.includes(':role/') ? m.resource : 'REPLACE_WITH_ROLE_ARN'} --action-names ${actions.join(' ')}`,
      '',
      '# Terraform',
      `data "aws_iam_policy_document" "${name.replace(/-/g, '_')}" {`,
      '  statement {',
      '    effect    = "Allow"',
      `    actions   = [${actions.map((a) => `"${a}"`).join(', ')}]`,
      `    resources = ["${m.resource}"]`,
      '    condition {',
      '      test     = "DateLessThan"',
      '      variable = "aws:CurrentTime"',
      `      values   = ["${m.expiresAt}"]`,
      '    }',
      '  }',
      '}',
      '',
      `resource "aws_iam_role_policy" "${name.replace(/-/g, '_')}" {`,
      `  name   = "${name}"`,
      `  role   = "${role}"`,
      `  policy = data.aws_iam_policy_document.${name.replace(/-/g, '_')}.json`,
      '}',
    ].join('\n');
  }
  return [
    `# ${d.system}: bounded scope manifest for ${d.principal.id} (apply through your IdP change process)`,
    `# Grant expires ${m.expiresAt} (${m.ttlMinutes} min). A named human approver is required.`,
    `resource "aegisjit_scoped_grant" "${name.replace(/-/g, '_')}" {`,
    `  system      = "${d.system}"`,
    `  principal   = "${d.principal.id}"`,
    `  resource    = "${m.resource}"`,
    `  scopes      = [${actions.map((a) => `"${a}"`).join(', ')}]`,
    `  ttl_minutes = ${m.ttlMinutes}`,
    '}',
  ].join('\n');
}

const FRAMEWORK_PREFIXES = ['EU AI Act', 'ISO 27001', 'ISO 42001', 'SOC 2', 'OWASP', 'NIST'];

function frameworkMapping(citations: Citation[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const ref of citations.flatMap((c) => c.refs)) {
    const fw = FRAMEWORK_PREFIXES.find((p) => ref.startsWith(`${p} `)) ?? 'Other';
    const code = fw === 'Other' ? ref : ref.slice(fw.length + 1);
    const list = (out[fw] ??= []);
    if (!list.includes(code)) list.push(code);
  }
  return out;
}

export function evidenceBundle(d: DiffInput, m: DiffModel): { json: string; sha256: string } {
  const body = {
    schema_version: 'aegisjit.policy-diff/1.0',
    subject_id: d.subjectId,
    profile_id: d.profileId ?? null,
    principal: d.principal,
    system: d.system,
    decision: d.decision,
    blocked_rules: d.blockedRules,
    citations: m.citations,
    framework_mapping: frameworkMapping(m.citations),
    requested: { scope: scopeTokens(d.requestedScope), resource: d.resource, ttl_minutes: Math.round(d.requestedMinutes) },
    least_privilege: { scope: [...m.kept, ...m.added], resource: m.resource, ttl_minutes: m.ttlMinutes, not_after: m.expiresAt },
    diff: { removed: m.removed, added: m.added, kept: m.kept },
    receipt: d.receipt
      ? {
          seq: d.receipt.seq,
          event_type: d.receipt.event_type,
          payload_sha256: d.receipt.payload_sha256,
          prev_hash: d.receipt.prev_hash,
          receipt_hash: d.receipt.receipt_hash,
        }
      : null,
    chain_head_sha256: d.chainHead ?? null,
  };
  const sha = sha256Hex(canonicalJson(body));
  return { json: JSON.stringify({ ...body, bundle_sha256: sha }, null, 2), sha256: sha };
}
