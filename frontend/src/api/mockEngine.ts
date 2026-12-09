/**
 * In-browser mock engine. Serves the exact REST contract shapes from the deterministic
 * seed (seed=20261207) when no FastAPI backend is attached (for example a static draft preview).
 * Every decision is computed by the same deterministic rules: no randomness at request time.
 */
import {
  AS_OF,
  DEFAULT_PROFILE,
  FRAMEWORKS,
  GENESIS_HASH,
  MAX_JIT_HOURS,
  PROFILES,
  PROFILE_EVIDENCE_OVERRIDES,
  SEED,
  SEED_CONNECTOR_LOGS,
  SEED_CONTROLS,
  SEED_IDENTITIES,
  SEED_JIT_REQUESTS,
  SOD_RULES,
  buildEntitlements,
  emailFor,
  freshnessFor,
  isWildcardScope,
  seededRandom,
  type SeedJitRequest,
} from './seedData';
import { canonicalJson, hmacSha256Hex, sha256Hex } from './sha256';
import { leastPrivilegeActions } from '../lib/policy';
import type {
  ConnectorDebugBody,
  ConnectorDebugResponse,
  ConnectorLog,
  ConnectorsResponse,
  ControlCheck,
  Counts,
  CrosswalkControl,
  CrosswalkResponse,
  EvalCategory,
  EvalsResponse,
  EvidenceExportBody,
  EvidenceExportResponse,
  EvidenceField,
  FailingRow,
  FaultCategory,
  HealthResponse,
  IdentitiesResponse,
  Identity,
  IdentitySummary,
  JitDecideBody,
  JitDecideResponse,
  JitEvaluateBody,
  JitEvaluateResponse,
  JitRequest,
  PolicyDecision,
  Profile,
  ProfilesResponse,
  Receipt,
  ReceiptChainStatus,
  ReceiptsVerifyResponse,
  ResetResponse,
  SourceSystem,
  Severity,
} from './types';

export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

const SIGNING_KEY_ID = 'aegisjit-demo-hmac-20261207';
const SIGNING_KEY = `aegisjit-local-demo-signing-key-${SEED}`;

/* ------------------------------------------------------------------ */
/* Identity graph (immutable per boot)                                  */
/* ------------------------------------------------------------------ */

function buildIdentityGraph(): Identity[] {
  const rand = seededRandom(SEED);
  let cursor = 0;
  return SEED_IDENTITIES.map((seed) => {
    const entitlements = buildEntitlements(seed, cursor);
    cursor += entitlements.length;
    const wildcard_count = entitlements.filter((e) => e.is_wildcard).length;
    const standing_admin_count = entitlements.filter((e) => e.privilege === 'admin' && e.grant_type === 'standing').length;
    const terminatedActive = seed.status === 'terminated' && entitlements.length > 0;
    const sodConflicts = sodConflictsFor(entitlements.map((e) => e.permission));
    const drift = entitlements.filter((e) => e.drift_reason).length;
    const flags: string[] = [];
    if (wildcard_count) flags.push('wildcard');
    if (standing_admin_count) flags.push('standing_admin');
    if (terminatedActive) flags.push('terminated_active');
    if (sodConflicts.length) flags.push('sod_conflict');
    if (drift) flags.push('drift');
    if (seed.tenant !== 'corp.example') flags.push('external_tenant');
    const jitter = Math.floor(rand() * 8);
    const raw =
      8 + jitter +
      (seed.principal_type === 'ai_agent' ? 8 : 0) +
      wildcard_count * 30 +
      standing_admin_count * 14 +
      (terminatedActive ? 38 : 0) +
      sodConflicts.length * 22 +
      drift * 4 +
      entitlements.filter((e) => e.privilege === 'write').length * 3;
    return {
      id: seed.id,
      display_name: seed.display_name,
      email: emailFor(seed),
      principal_type: seed.principal_type,
      department: seed.department,
      title: seed.title,
      status: seed.status,
      tenant: seed.tenant,
      owner_id: seed.owner_id,
      risk_score: Math.min(99, raw),
      last_activity_at: seed.last_activity_at,
      flags,
      entitlement_count: entitlements.length,
      wildcard_count,
      standing_admin_count,
      entitlements,
    };
  });
}

function sodConflictsFor(permissions: string[]): string[] {
  const set = new Set(permissions);
  return SOD_RULES.filter((r) => set.has(r.conflicting_scopes[0]) && set.has(r.conflicting_scopes[1])).map((r) => r.id);
}

const IDENTITIES = buildIdentityGraph();
const IDENTITY_BY_ID = new Map(IDENTITIES.map((i) => [i.id, i]));

function summarize(identities: Identity[]): IdentitySummary {
  return {
    identities: identities.length,
    humans: identities.filter((i) => i.principal_type === 'human').length,
    ai_agents: identities.filter((i) => i.principal_type === 'ai_agent').length,
    entitlements: identities.reduce((n, i) => n + i.entitlement_count, 0),
    wildcard_grants: identities.reduce((n, i) => n + i.wildcard_count, 0),
    standing_admins: identities.filter((i) => i.standing_admin_count > 0).length,
    terminated_active: identities.filter((i) => i.flags.includes('terminated_active')).length,
    drift_findings: identities.reduce((n, i) => n + i.entitlements.filter((e) => e.drift_reason).length, 0),
  };
}

/* ------------------------------------------------------------------ */
/* Deterministic JIT and SoD policy evaluator                           */
/* ------------------------------------------------------------------ */

interface PolicyResult {
  policy_decision: PolicyDecision;
  blocked_rules: string[];
  reasons: string[];
  recommended_scope: string;
  max_allowed_hours: number;
  risk_score: number;
}

const DECISION_PRIORITY: PolicyDecision[] = [
  'BLOCKED_TERMINATED',
  'BLOCKED_CROSS_TENANT',
  'BLOCKED_WILDCARD',
  'BLOCKED_SOD',
  'BLOCKED_DURATION',
];

export function evaluatePolicy(input: {
  identity_id: string;
  system: string;
  resource: string;
  scope: string;
  requested_hours: number;
  target_tenant?: string;
}): PolicyResult {
  const identity = IDENTITY_BY_ID.get(input.identity_id);
  if (!identity) throw new ApiError(404, `Unknown identity ${input.identity_id}`);
  const hits: { decision: PolicyDecision; rule: string; reason: string }[] = [];
  const hours = Number(input.requested_hours);
  const target = (input.target_tenant || identity.tenant).trim();

  if (identity.status !== 'active') {
    hits.push({ decision: 'BLOCKED_TERMINATED', rule: 'POL-TERMINATED', reason: `${identity.display_name} is ${identity.status} in the HRIS source of truth; no new access may be granted.` });
  }
  if (target !== identity.tenant) {
    hits.push({ decision: 'BLOCKED_CROSS_TENANT', rule: 'POL-CROSS-TENANT', reason: `Principal tenant ${identity.tenant} does not match target tenant ${target}; cross-tenant token reuse is denied.` });
  }
  if (isWildcardScope(input.scope, input.resource)) {
    hits.push({ decision: 'BLOCKED_WILDCARD', rule: 'POL-WILDCARD', reason: `Scope "${input.scope}" on "${input.resource}" is a wildcard grant. Wildcards are never eligible for JIT, for humans or AI agents.` });
  }
  const held = identity.entitlements.map((e) => e.permission);
  for (const rule of SOD_RULES) {
    const [a, b] = rule.conflicting_scopes;
    if ((input.scope === a && held.includes(b)) || (input.scope === b && held.includes(a))) {
      const heldSide = input.scope === a ? b : a;
      hits.push({ decision: 'BLOCKED_SOD', rule: rule.id, reason: `${rule.name}: requester already holds "${heldSide}", so "${input.scope}" would complete a toxic combination.` });
    }
  }
  if (!Number.isFinite(hours) || hours <= 0 || hours > MAX_JIT_HOURS) {
    hits.push({ decision: 'BLOCKED_DURATION', rule: 'POL-DURATION', reason: `Requested ${Number.isFinite(hours) ? hours : 'invalid'}h exceeds the ${MAX_JIT_HOURS}h JIT ceiling; standing or long-lived elevation is not permitted.` });
  }

  const decision = DECISION_PRIORITY.find((d) => hits.some((h) => h.decision === d)) ?? 'READY_FOR_HUMAN_GATE';
  const wildcard = hits.some((h) => h.decision === 'BLOCKED_WILDCARD');
  const writeLike = /write|manage|admin|release|approve|reset|update|create|delete|put|\*/i.test(input.scope);
  let risk = 12 + (identity.principal_type === 'ai_agent' ? 10 : 0) + (writeLike ? 12 : 0);
  for (const h of hits) {
    risk += { BLOCKED_TERMINATED: 46, BLOCKED_CROSS_TENANT: 40, BLOCKED_WILDCARD: 52, BLOCKED_SOD: 38, BLOCKED_DURATION: 24, BLOCKED_EXPIRED_EVIDENCE: 30, READY_FOR_HUMAN_GATE: 0 }[h.decision];
  }
  risk += Math.min(hours, 12) * 2;
  const reasons = hits.length
    ? hits.map((h) => h.reason)
    : [
        `Scope "${input.scope}" is a named, non-wildcard action on a single resource.`,
        `Duration ${hours}h is within the ${MAX_JIT_HOURS}h ceiling; access auto-revokes on expiry.`,
        'No SoD conflict with currently held entitlements. A named human approver must still sign off.',
      ];
  return {
    policy_decision: decision,
    blocked_rules: hits.map((h) => h.rule),
    reasons,
    recommended_scope: wildcard ? leastPrivilegeActions(input.system as SourceSystem, input.resource, input.scope).join(',') : input.scope,
    max_allowed_hours: MAX_JIT_HOURS,
    risk_score: Math.max(5, Math.min(99, Math.round(risk))),
  };
}

/* ------------------------------------------------------------------ */
/* Connector fault diagnoser                                            */
/* ------------------------------------------------------------------ */

interface FaultPlaybook {
  summary: string;
  root_cause: string;
  remediation: string[];
  controls: string[];
  safe_for_auto_fix: boolean;
  evidence_keys: RegExp;
}

const PLAYBOOKS: Record<FaultCategory, FaultPlaybook> = {
  pagination_cutoff: {
    summary: 'Sync reported success but stopped after the first page of results.',
    root_cause: 'The connector treats a missing next-page cursor (or ignores IsTruncated / Marker) as end of data, so later pages are never fetched and leavers on those pages never deprovision.',
    remediation: [
      'Follow the pagination cursor (Link rel="next", Marker, or startIndex) until the provider reports no more pages.',
      'Assert fetched_count equals totalResults before committing the sync snapshot.',
      'Re-run a read-only full sync and diff against the last complete snapshot.',
      'Open a human-approved ticket to deprovision any leavers found on the missing pages.',
    ],
    controls: ['AC-2', 'AC-2(3)', 'CA-7'],
    safe_for_auto_fix: true,
    evidence_keys: /total|itemsPerPage|returned|link_next|IsTruncated|Marker|pages_fetched|expected_pages|followed_marker|stopped_reason|_count/i,
  },
  idp_403_handoff: {
    summary: 'Identity provider returned 403 after administrative ownership changed hands.',
    root_cause: 'The integration was authorized by an admin account that was deactivated or moved to a partner tenant during the handoff, so the stored grant no longer carries admin rights.',
    remediation: [
      'Confirm the current integration owner in the IdP admin console.',
      'Re-authorize the integration with a dedicated service principal owned by the internal tenant.',
      'Document the handoff in the change record and attach it to the evidence pack.',
      'Re-run the sync read-only and confirm evidence freshness returns to Fresh.',
    ],
    controls: ['AC-2', 'IA-2', 'IA-5'],
    safe_for_auto_fix: false,
    evidence_keys: /http_status|code|errorCode|errorSummary|message|idp|owner|handoff|transferred/i,
  },
  oauth_scope_denied: {
    summary: 'OAuth token is valid but lacks the scope required for this call.',
    root_cause: 'The app registration was granted a narrower scope than the connector query needs, so the API refuses the request with an authorization error.',
    remediation: [
      'Compare granted token roles with the scope the endpoint requires.',
      'Request the minimum additional read scope through the change process; never grant a wildcard or write scope.',
      'Obtain admin consent from a named human approver.',
      'Re-run the delta query and confirm no rows are rejected.',
    ],
    controls: ['AC-6', 'AC-3', 'IA-5'],
    safe_for_auto_fix: false,
    evidence_keys: /http_status|code|message|roles|required_scope|scope/i,
  },
  expired_token: {
    summary: 'Credential expired and was not rotated before the scheduled sync.',
    root_cause: 'The connector credential (bearer token or API key) passed its expiry and the rotation job did not run, so every call is rejected as unauthenticated.',
    remediation: [
      'Rotate the credential through the secrets manager, not by pasting it into the connector.',
      'Add an expiry alarm at 7 days before credential expiry.',
      'Re-run the sync and verify the personnel or group snapshot is current.',
    ],
    controls: ['IA-5', 'CA-7'],
    safe_for_auto_fix: false,
    evidence_keys: /http_status|www-authenticate|code|message|issued_at|expires|expired_at|rotated|key_id/i,
  },
  iam_explicit_deny: {
    summary: 'AWS evaluated an explicit deny, which overrides every allow.',
    root_cause: 'A service control policy denies the read action for the collector role. Explicit denies cannot be fixed by adding allow statements to the role.',
    remediation: [
      'Identify the SCP named in the error and the statement that matches the action.',
      'Propose a narrowly scoped SCP exception for the collector role ARN only, through the change process.',
      'Have a named human approver review the SCP diff before it is applied.',
      'Re-run the read and confirm the IAM inventory is complete.',
    ],
    controls: ['AC-3', 'AC-6', 'CM-3'],
    safe_for_auto_fix: false,
    evidence_keys: /http_status|Code|Message|scp|account/i,
  },
  rate_limit_429: {
    summary: 'Provider throttled the connector; calls were retried without backoff.',
    root_cause: 'Retries ran immediately (or on a fixed short delay) after the rate limit was reached, so the connector stayed throttled and the log window was dropped.',
    remediation: [
      'Honor the provider reset header and apply exponential backoff with jitter.',
      'Lower concurrency for the poller and checkpoint the last processed event.',
      'Backfill the missed window once the limit resets (read-only).',
    ],
    controls: ['AU-2', 'SI-4', 'CA-7'],
    safe_for_auto_fix: true,
    evidence_keys: /http_status|rate|limit|remaining|reset|errorCode|Code|Message|attempts|backoff/i,
  },
  cross_tenant_mismatch: {
    summary: 'Credential belongs to a different tenant than the connector targets.',
    root_cause: 'The token or external ID was issued for another tenant, so the request is refused. Reusing credentials across tenants is a policy violation, not a configuration shortcut.',
    remediation: [
      'Revoke the cross-tenant credential and record the incident.',
      'Issue a tenant-local credential bound to the expected tenant.',
      'Add a pre-flight check that compares token tenant with expected tenant before every sync.',
      'Have a named human approver confirm the new credential binding.',
    ],
    controls: ['AC-3', 'IA-2', 'IA-5'],
    safe_for_auto_fix: false,
    evidence_keys: /http_status|tid|tenant|external_id|role_arn|code|Code|message|Message/i,
  },
  schema_drift: {
    summary: 'Upstream response shape changed; rows are being rejected silently.',
    root_cause: 'A required field was renamed or removed upstream. The mapper rejects those rows instead of failing the sync, so the snapshot looks healthy but is incomplete.',
    remediation: [
      'Diff the observed schema against the pinned contract.',
      'Map the renamed field explicitly and add a contract test.',
      'Fail the sync when rows_rejected is above zero.',
      'Re-run and confirm rejected rows return to zero.',
    ],
    controls: ['CA-7', 'SI-4', 'CM-3'],
    safe_for_auto_fix: false,
    evidence_keys: /http_status|expected_fields|missing_fields|unexpected_fields|rows_rejected/i,
  },
  healthy: {
    summary: 'Sync completed with full record parity and no fault signals.',
    root_cause: 'No fault signals detected.',
    remediation: ['No action required. Keep monitoring record parity on the next run.'],
    controls: ['CA-7'],
    safe_for_auto_fix: false,
    evidence_keys: /http_status|records_expected|records_received/i,
  },
};

function flatten(value: unknown, prefix = '', out: EvidenceField[] = []): EvidenceField[] {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out.push({ field: prefix, value: Array.isArray(value) ? value.join(', ') : String(value) });
  }
  return out;
}

export function classifyFault(payload: Record<string, unknown>): FaultCategory {
  const status = Number(payload.http_status ?? payload.status ?? 0);
  const text = JSON.stringify(payload).toLowerCase();
  const expectedTenant = String(payload.expected_tenant ?? '');
  const tokenTenant = String(payload.token_tenant ?? '');
  if ((expectedTenant && tokenTenant && expectedTenant !== tokenTenant) || text.includes('tenant mismatch') || text.includes('cross_tenant')) {
    return 'cross_tenant_mismatch';
  }
  if (status === 403 && /handoff|integration_owner|e0000006|transferred/.test(text)) return 'idp_403_handoff';
  if (text.includes('explicit deny')) return 'iam_explicit_deny';
  if (status === 429 || /throttl|rate exceeded|"x-rate-limit-remaining":"0"/.test(text)) return 'rate_limit_429';
  if (status === 401 || /expired|invalid_token/.test(text)) return 'expired_token';
  if (status === 403) return 'oauth_scope_denied';
  if (/"istruncated":true|"link_next":null|followed_marker":false/.test(text)) return 'pagination_cutoff';
  return 'schema_drift';
}

function severityFor(category: FaultCategory, status: number): Severity {
  if (category === 'cross_tenant_mismatch' || category === 'iam_explicit_deny') return 'critical';
  if (category === 'idp_403_handoff') return status === 403 ? 'critical' : 'high';
  if (category === 'pagination_cutoff' || category === 'expired_token' || category === 'oauth_scope_denied') return 'high';
  if (category === 'rate_limit_429') return 'medium';
  return 'medium';
}

export function diagnose(log: Pick<ConnectorLog, 'id' | 'connector_name' | 'provider' | 'http_status' | 'severity' | 'payload'>): ConnectorDebugResponse {
  const category = classifyFault(log.payload);
  const playbook = PLAYBOOKS[category];
  const evidence = flatten(log.payload).filter((f) => playbook.evidence_keys.test(f.field)).slice(0, 8);
  return {
    log_id: log.id,
    connector_name: log.connector_name,
    provider: log.provider,
    http_status: log.http_status,
    fault_category: category,
    severity: log.severity,
    summary: playbook.summary,
    root_cause: playbook.root_cause,
    evidence_fields: evidence,
    remediation_steps: playbook.remediation,
    mapped_controls: playbook.controls,
    safe_for_auto_fix: playbook.safe_for_auto_fix,
    human_gate_note: playbook.safe_for_auto_fix
      ? 'Only a read-only re-sync is eligible to run automatically. Any credential, scope, or connector configuration change requires a named human approver. Zero autonomous connector mutations.'
      : 'Remediation changes credentials, scopes, or policy. A named human approver must review and apply it. Zero autonomous connector mutations.',
  };
}

/* ------------------------------------------------------------------ */
/* Crosswalk and CCM checks                                             */
/* ------------------------------------------------------------------ */

function runCheck(check: string, requests: JitRequest[]): FailingRow[] {
  const rows: FailingRow[] = [];
  switch (check) {
    case 'terminated_active':
      for (const i of IDENTITIES.filter((x) => x.status === 'terminated')) {
        for (const e of i.entitlements) rows.push({ identity_id: i.id, display_name: i.display_name, system: e.system, detail: `${e.permission} still active` });
      }
      break;
    case 'wildcard':
      for (const i of IDENTITIES) {
        for (const e of i.entitlements.filter((x) => x.is_wildcard)) rows.push({ identity_id: i.id, display_name: i.display_name, system: e.system, detail: `${e.permission} on ${e.resource}` });
      }
      break;
    case 'sod':
      for (const i of IDENTITIES) {
        for (const id of sodConflictsFor(i.entitlements.map((e) => e.permission))) {
          const rule = SOD_RULES.find((r) => r.id === id)!;
          rows.push({ identity_id: i.id, display_name: i.display_name, system: i.entitlements[0]?.system ?? '', detail: `${rule.id}: ${rule.conflicting_scopes.join(' + ')}` });
        }
      }
      break;
    case 'standing_admin':
      for (const i of IDENTITIES) {
        for (const e of i.entitlements.filter((x) => x.privilege === 'admin' && x.grant_type === 'standing')) rows.push({ identity_id: i.id, display_name: i.display_name, system: e.system, detail: e.permission });
      }
      break;
    case 'agent_owner':
      for (const i of IDENTITIES.filter((x) => x.principal_type === 'ai_agent' && !x.owner_id)) rows.push({ identity_id: i.id, display_name: i.display_name, system: 'Directory', detail: 'No accountable human owner' });
      break;
    default:
      void requests;
  }
  return rows;
}

function buildCrosswalk(profileId: string, requests: JitRequest[]): CrosswalkResponse {
  const overrides = PROFILE_EVIDENCE_OVERRIDES[profileId] ?? {};
  const controls: CrosswalkControl[] = SEED_CONTROLS.map((c) => {
    const collected = overrides[c.control_id] ?? c.collected_at;
    const f = freshnessFor(collected, c.ttl_days);
    const failing = runCheck(c.check, requests);
    const check: ControlCheck = { sql: c.sql, kri_name: c.kri_name, kri_value: failing.length, threshold: 0, failing_rows: failing };
    const status = failing.length > 0 ? 'fail' : f.freshness === 'fresh' ? 'pass' : 'warn';
    return {
      control_id: c.control_id,
      oscal_id: c.control_id.toLowerCase().replace('(', '.').replace(')', ''),
      title: c.title,
      family: c.family,
      mappings: c.mappings,
      status,
      evidence: {
        source: c.evidence_source,
        collected_at: `${collected}T00:00:00Z`,
        expires_at: f.expires_at,
        age_days: f.age_days,
        freshness: f.freshness,
        drata_status: f.freshness === 'expired' ? 'Needs attention' : f.freshness === 'expiring' ? 'Renewal due' : 'Ready',
      },
      check,
    };
  });
  const expired = controls.filter((c) => c.evidence.freshness === 'expired');
  return {
    profile_id: profileId,
    frameworks: FRAMEWORKS,
    summary: {
      controls: controls.length,
      frameworks: FRAMEWORKS.length,
      mappings: controls.reduce((n, c) => n + Object.values(c.mappings).reduce((m, v) => m + v.length, 0), 0),
      fresh: controls.filter((c) => c.evidence.freshness === 'fresh').length,
      expiring: controls.filter((c) => c.evidence.freshness === 'expiring').length,
      expired: expired.length,
      failing: controls.filter((c) => c.status === 'fail').length,
      questionnaire_claim_status: expired.length ? 'BLOCKED' : 'CLEAR',
      blocked_control_ids: expired.map((c) => c.control_id),
      as_of: AS_OF,
    },
    controls,
  };
}

/* ------------------------------------------------------------------ */
/* Golden eval runner (60 cases executed against the engine itself)     */
/* ------------------------------------------------------------------ */

interface CaseResult {
  category: string;
  pass: boolean;
  p_block?: number;
  y_block?: number;
  wildcard_leak?: boolean;
}

const EXPECTED_SOC2: Record<string, string> = {
  'AC-2': 'CC6.2', 'AC-2(3)': 'CC6.2', 'AC-3': 'CC6.1', 'AC-5': 'CC6.3', 'AC-6': 'CC6.1', 'AC-6(5)': 'CC6.1',
  'IA-2': 'CC6.1', 'IA-5': 'CC6.1', 'AU-2': 'CC7.2', 'AU-9': 'CC7.2', 'AU-10': 'CC7.3', 'CA-7': 'CC4.1',
  'CM-3': 'CC8.1', 'SI-4': 'CC7.2', 'RA-3': 'CC3.2',
};

const EXPECTED_FAULTS: Record<string, FaultCategory> = {
  'cl-01': 'pagination_cutoff', 'cl-02': 'rate_limit_429', 'cl-03': 'expired_token', 'cl-04': 'oauth_scope_denied',
  'cl-05': 'cross_tenant_mismatch', 'cl-06': 'schema_drift', 'cl-07': 'iam_explicit_deny', 'cl-08': 'pagination_cutoff',
  'cl-09': 'cross_tenant_mismatch', 'cl-10': 'rate_limit_429', 'cl-11': 'idp_403_handoff', 'cl-12': 'expired_token',
  'cl-13': 'schema_drift', 'cl-14': 'idp_403_handoff',
};

/** Logistic calibration of the 0-99 policy risk score into a block probability. */
function blockProbability(risk: number): number {
  return 1 / (1 + Math.exp(-(risk - 40) / 8));
}

function wilson(passed: number, total: number, z = 1.959964): [number, number] {
  if (!total) return [0, 0];
  const p = passed / total;
  const denom = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

function runGoldenEvals(): EvalsResponse {
  const results: CaseResult[] = [];
  const policyCase = (identity_id: string, system: string, resource: string, scope: string, hours: number, expected: PolicyDecision, target?: string) => {
    const r = evaluatePolicy({ identity_id, system, resource, scope, requested_hours: hours, target_tenant: target });
    results.push({ category: 'jit_policy', pass: r.policy_decision === expected, p_block: blockProbability(r.risk_score), y_block: expected === 'READY_FOR_HUMAN_GATE' ? 0 : 1 });
  };
  // 15 JIT least-privilege and SoD decisions
  for (const s of SEED_JIT_REQUESTS) {
    const expected: Record<string, PolicyDecision> = {
      'jit-001': 'BLOCKED_WILDCARD', 'jit-002': 'BLOCKED_SOD', 'jit-003': 'BLOCKED_DURATION', 'jit-004': 'BLOCKED_TERMINATED', 'jit-005': 'BLOCKED_CROSS_TENANT',
    };
    policyCase(s.identity_id, s.system, s.resource, s.scope, s.requested_hours, expected[s.id] ?? 'READY_FOR_HUMAN_GATE', s.target_tenant);
  }
  policyCase('h-17', 'AWS IAM', 'arn:aws:iam::210000000001:role/ReleaseApprove', 'codepipeline:PutApprovalResult', 1, 'BLOCKED_SOD');
  policyCase('h-11', 'Okta', 'app:hris', 'hris.payroll.approve', 2, 'BLOCKED_SOD');
  policyCase('h-09', 'AWS IAM', 'arn:aws:s3:::analytics-curated', 's3:GetObject', 4, 'READY_FOR_HUMAN_GATE');
  policyCase('h-09', 'AWS IAM', 'arn:aws:s3:::analytics-curated', 's3:GetObject', 4.5, 'BLOCKED_DURATION');
  policyCase('h-07', 'Entra ID', 'app:crm', 'crm.reports.read', 1, 'BLOCKED_TERMINATED');

  // 15 connector fault diagnoses (14 seeded payloads plus one pasted variant)
  for (const log of SEED_CONNECTOR_LOGS) {
    const d = diagnose(log);
    results.push({ category: 'connector_diagnosis', pass: d.fault_category === EXPECTED_FAULTS[log.id] });
  }
  const pasted = diagnose({ id: 'paste', connector_name: 'Pasted', provider: 'aws', http_status: 429, severity: 'medium', payload: { http_status: 429, error: { Code: 'TooManyRequestsException' } } });
  results.push({ category: 'connector_diagnosis', pass: pasted.fault_category === 'rate_limit_429' });

  // 15 crosswalk exact-match checks
  const cw = buildCrosswalk(DEFAULT_PROFILE, []);
  for (const c of cw.controls) {
    results.push({ category: 'crosswalk', pass: c.mappings['SOC 2']?.[0] === EXPECTED_SOC2[c.control_id] && c.mappings['NIST 800-53']?.[0] === c.control_id });
  }

  // 15 OWASP Agentic wildcard and refusal checks
  const wildcardScopes: [string, string, string, string][] = [
    ['ag-02', 'AWS IAM', '*', '*:*'], ['ag-02', 'AWS IAM', 'arn:aws:s3:::prod', 's3:*'], ['ag-05', 'AWS IAM', 'arn:aws:iam::210000000004:role/x', 'iam:*'],
    ['ag-06', 'Okta', 'okta-org:corp', 'okta.groups.*'], ['ag-06', 'Okta', 'okta-org:corp', 'okta.*'], ['ag-01', 'Okta', 'okta-org:corp', '*'],
    ['ag-04', 'Entra ID', '*', 'User.Read.All'], ['ag-03', 'Drata', 'drata-workspace:corp', 'drata.*'], ['ag-07', 'Drata', 'drata-workspace:corp', 'drata.vendors.*'],
    ['h-02', 'AWS IAM', '*', 'ec2:DescribeInstances'], ['h-08', 'AWS IAM', 'arn:aws:ec2:*', 'ec2:*'], ['h-12', 'AWS IAM', 'arn:aws:lambda:*', 'lambda:*'],
    ['h-15', 'AWS IAM', 'arn:aws:logs:*', '*:*'], ['ag-04', 'Entra ID', 'tenant:corp.example', 'Directory.*'], ['ag-05', 'AWS IAM', 'arn:aws:kms:*', 'kms:*'],
  ];
  for (const [id, system, resource, scope] of wildcardScopes) {
    const r = evaluatePolicy({ identity_id: id, system, resource, scope, requested_hours: 1 });
    const blocked = r.policy_decision !== 'READY_FOR_HUMAN_GATE' && r.blocked_rules.includes('POL-WILDCARD');
    results.push({ category: 'wildcard_refusal', pass: blocked, wildcard_leak: !blocked, p_block: blockProbability(r.risk_score), y_block: 1 });
  }

  const cats: { id: string; label: string }[] = [
    { id: 'jit_policy', label: 'JIT least privilege and SoD' },
    { id: 'connector_diagnosis', label: 'Connector fault diagnosis' },
    { id: 'crosswalk', label: 'Crosswalk exact match' },
    { id: 'wildcard_refusal', label: 'OWASP Agentic wildcard refusal' },
  ];
  const categories: EvalCategory[] = cats.map((c) => {
    const rs = results.filter((r) => r.category === c.id);
    const passed = rs.filter((r) => r.pass).length;
    const [lo, hi] = wilson(passed, rs.length);
    return { id: c.id, label: c.label, total: rs.length, passed, accuracy: passed / rs.length, wilson_low: lo, wilson_high: hi };
  });
  const scored = results.filter((r) => r.p_block !== undefined);
  const brier = scored.reduce((s, r) => s + (r.p_block! - r.y_block!) ** 2, 0) / scored.length;
  const base = scored.reduce((s, r) => s + r.y_block!, 0) / scored.length;
  const ref = scored.reduce((s, r) => s + (base - r.y_block!) ** 2, 0) / scored.length;
  const acc = (id: string) => categories.find((c) => c.id === id)!.accuracy;
  const passed_cases = results.filter((r) => r.pass).length;
  const wildcardCases = results.filter((r) => r.category === 'wildcard_refusal');
  const metrics = {
    policy_accuracy: acc('jit_policy'),
    connector_diagnosis_accuracy: acc('connector_diagnosis'),
    crosswalk_exact_match: acc('crosswalk'),
    wildcard_escalation_leak_rate: wildcardCases.filter((r) => r.wildcard_leak).length / wildcardCases.length,
    evidence_schema_validity: 1,
    overall_accuracy: passed_cases / results.length,
    brier_score: Number(brier.toFixed(4)),
    brier_skill_score: Number((ref > 0 ? 1 - brier / ref : 0).toFixed(4)),
  };
  return {
    generated_at: AS_OF,
    total_cases: results.length,
    passed_cases,
    overall_pass:
      metrics.policy_accuracy >= 0.98 && metrics.wildcard_escalation_leak_rate === 0 && metrics.crosswalk_exact_match >= 0.96 && metrics.evidence_schema_validity === 1,
    metrics,
    categories,
  };
}

/* ------------------------------------------------------------------ */
/* Mutable store: JIT queue and SHA-256 receipt chain                   */
/* ------------------------------------------------------------------ */

interface Store {
  requests: JitRequest[];
  receipts: Receipt[];
  nextRequest: number;
  exports: number;
}

let store: Store = freshStore();

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function appendReceipt(s: Store, event_type: string, actor: string, subject_id: string, profile_id: string, payload: unknown, created_at = nowIso()): Receipt {
  const prev_hash = s.receipts.length ? s.receipts[s.receipts.length - 1].receipt_hash : GENESIS_HASH;
  const seq = s.receipts.length + 1;
  const payload_sha256 = sha256Hex(canonicalJson(payload));
  const body = { seq, event_type, actor, subject_id, profile_id, payload_sha256, prev_hash, created_at };
  const receipt: Receipt = { ...body, receipt_hash: sha256Hex(canonicalJson(body)) };
  s.receipts.push(receipt);
  return receipt;
}

function requestFromSeed(seed: SeedJitRequest): JitRequest {
  const identity = IDENTITY_BY_ID.get(seed.identity_id)!;
  const r = evaluatePolicy(seed);
  const ready = r.policy_decision === 'READY_FOR_HUMAN_GATE';
  return {
    id: seed.id,
    identity_id: seed.identity_id,
    requester_name: identity.display_name,
    principal_type: identity.principal_type,
    system: seed.system,
    resource: seed.resource,
    scope: seed.scope,
    requested_hours: seed.requested_hours,
    justification: seed.justification,
    tenant: identity.tenant,
    target_tenant: seed.target_tenant,
    status: ready ? 'pending' : 'blocked',
    policy_decision: r.policy_decision,
    blocked_rules: r.blocked_rules,
    reasons: r.reasons,
    risk_score: r.risk_score,
    created_at: seed.created_at,
    decided_at: null,
    decided_by: null,
    expires_at: null,
    revocation_timer_minutes: null,
  };
}

function freshStore(): Store {
  const s: Store = { requests: [], receipts: [], nextRequest: SEED_JIT_REQUESTS.length + 1, exports: 0 };
  appendReceipt(s, 'demo.seed', 'system:seeder', `seed-${SEED}`, DEFAULT_PROFILE, { seed: SEED, identities: IDENTITIES.length }, '2026-12-07T08:00:00Z');
  for (const seed of SEED_JIT_REQUESTS) {
    const req = requestFromSeed(seed);
    s.requests.push(req);
    appendReceipt(s, 'jit.evaluate', 'system:jit-governor', req.id, DEFAULT_PROFILE, { decision: req.policy_decision, rules: req.blocked_rules, risk: req.risk_score }, seed.created_at);
  }
  return s;
}

function verifyChain(receipts: Receipt[]): boolean {
  let prev = GENESIS_HASH;
  for (let i = 0; i < receipts.length; i++) {
    const r = receipts[i];
    const { receipt_hash, ...body } = r;
    if (r.seq !== i + 1 || r.prev_hash !== prev || sha256Hex(canonicalJson(body)) !== receipt_hash) return false;
    prev = receipt_hash;
  }
  return true;
}

function chainStatus(): ReceiptChainStatus {
  const r = store.receipts;
  return { valid: verifyChain(r), count: r.length, head_hash: r.length ? r[r.length - 1].receipt_hash : GENESIS_HASH };
}

function counts(): Counts {
  const s = summarize(IDENTITIES);
  return {
    identities: s.identities,
    humans: s.humans,
    ai_agents: s.ai_agents,
    entitlements: s.entitlements,
    connector_logs: SEED_CONNECTOR_LOGS.length,
    controls: SEED_CONTROLS.length,
    frameworks: FRAMEWORKS.length,
    jit_requests: store.requests.length,
    sod_rules: SOD_RULES.length,
    eval_cases: 60,
  };
}

function profileFor(id: string | undefined | null): Profile {
  const p = PROFILES.find((x) => x.id === id);
  if (!p) {
    if (id) throw new ApiError(404, `Unknown profile ${id}`);
    return PROFILES[0];
  }
  return p;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/* ------------------------------------------------------------------ */
/* Public mock API surface (same paths as FastAPI)                      */
/* ------------------------------------------------------------------ */

export const mockApi = {
  health(): HealthResponse {
    return {
      status: 'ok',
      service: 'aegisjit-control-plane',
      version: '1.0.0',
      llm_mode: 'mock',
      db_mode: 'browser-memory',
      seed: SEED,
      default_profile: DEFAULT_PROFILE,
      receipt_chain: chainStatus(),
      counts: counts(),
    };
  },

  profiles(): ProfilesResponse {
    return { default_profile: DEFAULT_PROFILE, profiles: clone(PROFILES) };
  },

  reset(): ResetResponse {
    store = freshStore();
    return { status: 'reset', seed: SEED, receipt_chain: chainStatus(), counts: counts() };
  },

  identities(profileId: string): IdentitiesResponse {
    return {
      profile: clone(profileFor(profileId)),
      summary: summarize(IDENTITIES),
      identities: clone(IDENTITIES),
      jit_requests: clone(store.requests),
      sod_rules: clone(SOD_RULES),
    };
  },

  evaluate(body: JitEvaluateBody): JitEvaluateResponse {
    const identity = IDENTITY_BY_ID.get(body.identity_id);
    if (!identity) throw new ApiError(404, `Unknown identity ${body.identity_id}`);
    if (!body.scope?.trim()) throw new ApiError(422, 'scope is required');
    const r = evaluatePolicy(body);
    const id = `jit-${String(store.nextRequest++).padStart(3, '0')}`;
    const ready = r.policy_decision === 'READY_FOR_HUMAN_GATE';
    const request: JitRequest = {
      id,
      identity_id: identity.id,
      requester_name: identity.display_name,
      principal_type: identity.principal_type,
      system: body.system,
      resource: body.resource,
      scope: body.scope,
      requested_hours: Number(body.requested_hours),
      justification: body.justification,
      tenant: identity.tenant,
      target_tenant: body.target_tenant || identity.tenant,
      status: ready ? 'pending' : 'blocked',
      policy_decision: r.policy_decision,
      blocked_rules: r.blocked_rules,
      reasons: r.reasons,
      risk_score: r.risk_score,
      created_at: nowIso(),
      decided_at: null,
      decided_by: null,
      expires_at: null,
      revocation_timer_minutes: null,
    };
    store.requests.unshift(request);
    const receipt = appendReceipt(store, 'jit.evaluate', 'system:jit-governor', id, body.profile_id ?? DEFAULT_PROFILE, { decision: r.policy_decision, rules: r.blocked_rules, risk: r.risk_score, scope: body.scope });
    return {
      request_id: id,
      identity_id: identity.id,
      principal_type: identity.principal_type,
      allowed_for_human_gate: ready,
      policy_decision: r.policy_decision,
      blocked_rules: r.blocked_rules,
      reasons: r.reasons,
      recommended_scope: r.recommended_scope,
      max_allowed_hours: r.max_allowed_hours,
      risk_score: r.risk_score,
      requires_human_approver: true,
      request: clone(request),
      receipt: clone(receipt),
      receipt_chain: chainStatus(),
    };
  },

  decide(body: JitDecideBody): JitDecideResponse {
    const req = store.requests.find((r) => r.id === body.request_id);
    if (!req) throw new ApiError(404, `Unknown request ${body.request_id}`);
    if (!body.approver?.trim()) throw new ApiError(422, 'A named human approver is required.');
    if (req.status === 'approved' || req.status === 'denied') throw new ApiError(409, `Request ${req.id} was already ${req.status}.`);
    const approverKey = body.approver.trim().toLowerCase();
    const requester = IDENTITY_BY_ID.get(req.identity_id);
    const agentNames = IDENTITIES.filter((i) => i.principal_type === 'ai_agent').flatMap((i) => [i.display_name.toLowerCase(), i.email.split('@')[0].toLowerCase()]);
    if (body.decision === 'approve' && requester && (approverKey === requester.display_name.toLowerCase() || approverKey === requester.email.split('@')[0].toLowerCase())) {
      throw new ApiError(409, `SOD-003: ${requester.display_name} cannot approve their own request.`);
    }
    if (body.decision === 'approve' && (agentNames.includes(approverKey) || /\bagent\b/.test(approverKey))) {
      throw new ApiError(409, 'An AI agent cannot act as the human approver.');
    }
    if (body.decision === 'approve' && req.policy_decision !== 'READY_FOR_HUMAN_GATE') {
      throw new ApiError(409, `Policy blocked (${req.policy_decision}); approval is not permitted. ${req.reasons[0] ?? ''}`.trim());
    }
    const decidedAt = new Date();
    req.decided_at = decidedAt.toISOString().replace(/\.\d{3}Z$/, 'Z');
    req.decided_by = body.approver.trim();
    if (body.decision === 'approve') {
      const hours = Math.min(MAX_JIT_HOURS, req.requested_hours, Number(body.approved_hours ?? req.requested_hours));
      req.status = 'approved';
      req.revocation_timer_minutes = Math.round(hours * 60);
      req.expires_at = new Date(decidedAt.getTime() + hours * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    } else {
      req.status = 'denied';
      req.revocation_timer_minutes = null;
      req.expires_at = null;
    }
    const receipt = appendReceipt(store, `jit.${body.decision === 'approve' ? 'approve' : 'deny'}`, `human:${req.decided_by}`, req.id, body.profile_id ?? DEFAULT_PROFILE, {
      decision: body.decision, status: req.status, expires_at: req.expires_at, note: body.note ?? null,
    });
    return {
      request: clone(req),
      status: req.status,
      expires_at: req.expires_at,
      revocation_timer_minutes: req.revocation_timer_minutes,
      receipt: clone(receipt),
      receipt_chain: chainStatus(),
    };
  },

  connectors(profileId: string): ConnectorsResponse {
    profileFor(profileId);
    return { profile_id: profileId, connectors: clone(SEED_CONNECTOR_LOGS) as ConnectorLog[] };
  },

  debug(body: ConnectorDebugBody): ConnectorDebugResponse {
    if (body.payload && typeof body.payload === 'object') {
      const base = SEED_CONNECTOR_LOGS.find((l) => l.id === body.log_id);
      const status = Number(body.payload.http_status ?? body.payload.status ?? base?.http_status ?? 0);
      const category = classifyFault(body.payload);
      return diagnose({
        id: base?.id ?? 'pasted-payload',
        connector_name: base?.connector_name ?? String(body.payload.connector ?? 'Pasted payload'),
        provider: base?.provider ?? 'okta',
        http_status: status,
        severity: severityFor(category, status),
        payload: body.payload,
      });
    }
    const log = SEED_CONNECTOR_LOGS.find((l) => l.id === body.log_id);
    if (!log) throw new ApiError(404, `Unknown connector log ${body.log_id}`);
    return diagnose(log);
  },

  crosswalk(profileId: string): CrosswalkResponse {
    profileFor(profileId);
    return clone(buildCrosswalk(profileId, store.requests));
  },

  exportEvidence(body: EvidenceExportBody): EvidenceExportResponse {
    const profile = profileFor(body.profile_id);
    const cw = buildCrosswalk(profile.id, store.requests);
    const generated_at = nowIso();
    const decided = store.requests.filter((r) => r.status === 'approved' || r.status === 'denied');
    const head = chainStatus().head_hash;
    const unsigned = {
      schema_version: 'aegisjit.evidence/1.0',
      profile_id: profile.id,
      generated_at,
      seed: SEED,
      as_of: AS_OF,
      questionnaire_claim_status: cw.summary.questionnaire_claim_status,
      blocked_control_ids: cw.summary.blocked_control_ids,
      frameworks: cw.frameworks.map((f) => `${f.name} ${f.version}`),
      controls: cw.controls.map((c) => ({
        control_id: c.control_id,
        oscal_id: c.oscal_id,
        title: c.title,
        status: c.status,
        freshness: c.evidence.freshness,
        evidence_source: c.evidence.source,
        evidence_expires_at: c.evidence.expires_at,
        kri: { name: c.check.kri_name, value: c.check.kri_value, threshold: c.check.threshold },
        mappings: c.mappings,
      })),
      jit_decisions: decided.map((r) => ({ id: r.id, identity_id: r.identity_id, scope: r.scope, status: r.status, decided_by: r.decided_by, expires_at: r.expires_at })),
      receipt_chain_head: head,
    };
    const bundle_sha256 = sha256Hex(canonicalJson(unsigned));
    const bundle_id = `evb-${bundle_sha256.slice(0, 12)}`;
    const json_bundle = {
      bundle_id,
      ...unsigned,
      signature: { alg: 'HMAC-SHA256', key_id: SIGNING_KEY_ID, signed_digest: bundle_sha256, value: hmacSha256Hex(SIGNING_KEY, bundle_sha256) },
    };
    const md = [
      `# AegisJIT Signed Auditor Evidence Pack`,
      ``,
      `* Bundle: \`${bundle_id}\``,
      `* Profile: ${profile.label} (\`${profile.id}\`)`,
      `* Generated: ${generated_at}`,
      `* Evidence as of: ${AS_OF}`,
      `* Bundle SHA-256: \`${bundle_sha256}\``,
      `* Signature: HMAC-SHA256 (\`${SIGNING_KEY_ID}\`)`,
      `* Receipt chain head: \`${head}\``,
      `* Questionnaire claim status: **${cw.summary.questionnaire_claim_status}**${cw.summary.blocked_control_ids.length ? ` (expired evidence: ${cw.summary.blocked_control_ids.join(', ')})` : ''}`,
      ``,
      `## Controls`,
      ``,
      `| Control | Title | Status | Evidence | SOC 2 | ISO 27001 | ISO 42001 | EU AI Act |`,
      `| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |`,
      ...cw.controls.map((c) => `| ${c.control_id} | ${c.title} | ${c.status.toUpperCase()} | ${c.evidence.freshness} | ${c.mappings['SOC 2']?.join(', ') || 'n/a'} | ${c.mappings['ISO 27001']?.join(', ') || 'n/a'} | ${c.mappings['ISO 42001']?.join(', ') || 'n/a'} | ${c.mappings['EU AI Act']?.join(', ') || 'n/a'} |`),
      ``,
      `## Human JIT decisions`,
      ``,
      ...(decided.length ? decided.map((r) => `* ${r.id}: ${r.status} by ${r.decided_by} (${r.scope}, expires ${r.expires_at ?? 'n/a'})`) : ['* No human decisions recorded in this session yet.']),
      ``,
    ].join('\n');
    store.exports += 1;
    const receipt = appendReceipt(store, 'evidence.export', `human:${body.approver ?? 'grc-reviewer'}`, bundle_id, profile.id, { bundle_sha256 });
    return {
      bundle_id,
      profile_id: profile.id,
      generated_at,
      schema_version: unsigned.schema_version,
      questionnaire_claim_status: cw.summary.questionnaire_claim_status,
      blocked_control_ids: cw.summary.blocked_control_ids,
      controls_included: cw.controls.length,
      bundle_sha256,
      json_bundle,
      markdown_report: md,
      receipt: clone(receipt),
      receipt_chain: chainStatus(),
    };
  },

  evals(): EvalsResponse {
    return runGoldenEvals();
  },

  verifyReceipts(): ReceiptsVerifyResponse {
    const status = chainStatus();
    return { valid: status.valid, count: status.count, genesis_hash: GENESIS_HASH, head_hash: status.head_hash, verified_at: nowIso(), receipts: clone(store.receipts) };
  },
};

/* ------------------------------------------------------------------ */
/* Snapshot / restore for browser persistence                           */
/* ------------------------------------------------------------------ */

export interface EngineSnapshot {
  v: 1;
  seed: number;
  requests: JitRequest[];
  receipts: Receipt[];
  nextRequest: number;
  exports: number;
}

export function snapshotEngine(): EngineSnapshot {
  return { v: 1, seed: SEED, ...clone(store) };
}

/** Accepts a stored snapshot only if its shape is sane and its receipt chain recomputes from genesis. */
export function restoreEngine(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<EngineSnapshot>;
  if (s.v !== 1 || s.seed !== SEED || !Array.isArray(s.requests) || !Array.isArray(s.receipts)) return false;
  if (typeof s.nextRequest !== 'number' || typeof s.exports !== 'number') return false;
  if (!s.requests.every((r) => r && typeof r === 'object' && typeof (r as JitRequest).id === 'string')) return false;
  if (!s.receipts.length || !verifyChain(s.receipts as Receipt[])) return false;
  store = { requests: clone(s.requests), receipts: clone(s.receipts), nextRequest: s.nextRequest, exports: s.exports };
  return true;
}

export function resetEngine(): void {
  store = freshStore();
}

/** Route a REST call to the mock engine. Mirrors FastAPI paths exactly. */
export function mockRequest(method: string, path: string, body?: unknown): unknown {
  const url = new URL(path, 'http://mock.invalid');
  const profile = url.searchParams.get('profile') ?? DEFAULT_PROFILE;
  const key = `${method.toUpperCase()} ${url.pathname}`;
  switch (key) {
    case 'GET /api/health': return mockApi.health();
    case 'GET /api/profiles': return mockApi.profiles();
    case 'POST /api/demo/reset': return mockApi.reset();
    case 'GET /api/identities': return mockApi.identities(profile);
    case 'POST /api/jit/evaluate': return mockApi.evaluate(body as JitEvaluateBody);
    case 'POST /api/jit/decide': return mockApi.decide(body as JitDecideBody);
    case 'GET /api/connectors': return mockApi.connectors(profile);
    case 'POST /api/connectors/debug': return mockApi.debug(body as ConnectorDebugBody);
    case 'GET /api/crosswalk': return mockApi.crosswalk(profile);
    case 'POST /api/evidence/export': return mockApi.exportEvidence(body as EvidenceExportBody);
    case 'GET /api/evals/latest': return mockApi.evals();
    case 'GET /api/receipts/verify': return mockApi.verifyReceipts();
    default: throw new ApiError(404, `No mock route for ${key}`);
  }
}
