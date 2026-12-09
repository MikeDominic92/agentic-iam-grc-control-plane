/**
 * REST client. By default the app runs entirely on the deterministic in-browser engine and never
 * calls `fetch`: zero network egress. The live FastAPI `/api/*` path is opt-in only, when the build
 * sets `VITE_API_ENABLED=true` or the URL carries `?backend=live`, and never when the build sets
 * `VITE_APP_MODE=browser`. A live call that fails falls back to the browser engine silently.
 *
 * The live backend speaks its own field vocabulary (`provider`, `requested_scope`,
 * `human_status: "pending_human"`, `ALLOW_PENDING_HUMAN`, metric objects, ...). Every live
 * response passes through a normalizer below that adapts it into `types.ts`, and every outgoing
 * POST body is mapped onto the FastAPI Pydantic request models. A 2xx live response that cannot
 * be normalized surfaces as an ApiError instead of silently mixing in mock data.
 */
import { ApiError, mockRequest } from './mockEngine';
import { FRAMEWORKS as KNOWN_FRAMEWORKS } from './seedData';
import type {
  ConnectorDebugBody,
  ConnectorDebugResponse,
  ConnectorLog,
  ConnectorsResponse,
  ControlCheck,
  Counts,
  CrosswalkControl,
  CrosswalkResponse,
  Entitlement,
  EvalCategory,
  EvalsResponse,
  EvidenceExportBody,
  EvidenceExportResponse,
  EvidenceField,
  FaultCategory,
  Framework,
  Freshness,
  HealthResponse,
  IdentitiesResponse,
  Identity,
  IdentityStatus,
  JitDecideBody,
  JitDecideResponse,
  JitEvaluateBody,
  JitEvaluateResponse,
  JitRequest,
  JitStatus,
  PolicyDecision,
  PrincipalType,
  Privilege,
  Profile,
  ProfilesResponse,
  Receipt,
  ReceiptChainStatus,
  ReceiptsVerifyResponse,
  ResetResponse,
  Severity,
  SodRule,
  SourceSystem,
} from './types';

export { ApiError };
export type ApiMode = 'live' | 'mock';

const PROBE_TIMEOUT_MS = 1500;
const CALL_TIMEOUT_MS = 6000;

/* ------------------------------------------------------------------ */
/* Typed readers for untrusted JSON                                     */
/* ------------------------------------------------------------------ */

type Json = Record<string, unknown>;

/** Raised when a live payload is missing a field the contract cannot do without. */
class ContractError extends Error {}

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function asObj(v: unknown, what: string): Json {
  if (!isObj(v)) throw new ContractError(`${what} is not an object`);
  return v;
}

/** First string value among `keys` (backend name first, contract name as fallback). */
function str(o: Json, ...keys: string[]): string {
  for (const k of keys) if (typeof o[k] === 'string') return o[k] as string;
  return '';
}

function strOrNull(o: Json, ...keys: string[]): string | null {
  for (const k of keys) if (typeof o[k] === 'string') return o[k] as string;
  return null;
}

function num(o: Json, ...keys: string[]): number {
  for (const k of keys) if (typeof o[k] === 'number' && Number.isFinite(o[k])) return o[k] as number;
  return 0;
}

function numOrNull(o: Json, ...keys: string[]): number | null {
  for (const k of keys) if (typeof o[k] === 'number' && Number.isFinite(o[k])) return o[k] as number;
  return null;
}

const bool = (o: Json, key: string): boolean => o[key] === true;

/** Required array: its absence means the response is not the shape we know. */
function list(o: Json, key: string): unknown[] {
  const v = o[key];
  if (!Array.isArray(v)) throw new ContractError(`missing array "${key}"`);
  return v;
}

const optList = (o: Json, key: string): unknown[] => (Array.isArray(o[key]) ? (o[key] as unknown[]) : []);
const strings = (v: unknown[]): string[] => v.filter((x): x is string => typeof x === 'string');

/** Strings of the first array present among `keys` (backend name first, contract name as fallback). */
function strList(o: Json, ...keys: string[]): string[] {
  for (const k of keys) if (Array.isArray(o[k])) return strings(o[k] as unknown[]);
  return [];
}

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/* ------------------------------------------------------------------ */
/* Vocabulary maps (backend -> contract)                                */
/* ------------------------------------------------------------------ */

const PRINCIPALS = ['human', 'ai_agent'] as const satisfies readonly PrincipalType[];
const IDENTITY_STATUSES = ['active', 'terminated', 'suspended'] as const satisfies readonly IdentityStatus[];
const SYSTEMS = ['Okta', 'Entra ID', 'AWS IAM', 'Drata'] as const satisfies readonly SourceSystem[];
const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const satisfies readonly Severity[];
const FRESHNESS = ['fresh', 'expiring', 'expired'] as const satisfies readonly Freshness[];
const FAULTS = [
  'pagination_cutoff',
  'idp_403_handoff',
  'oauth_scope_denied',
  'expired_token',
  'iam_explicit_deny',
  'rate_limit_429',
  'cross_tenant_mismatch',
  'schema_drift',
  'healthy',
] as const satisfies readonly FaultCategory[];
const BLOCKED_DECISIONS = [
  'BLOCKED_WILDCARD',
  'BLOCKED_SOD',
  'BLOCKED_DURATION',
  'BLOCKED_TERMINATED',
  'BLOCKED_CROSS_TENANT',
  'BLOCKED_EXPIRED_EVIDENCE',
] as const satisfies readonly PolicyDecision[];

/** Backend `ALLOW_PENDING_HUMAN` is the contract's `READY_FOR_HUMAN_GATE`. Unknown codes fail closed. */
function policyDecision(raw: string): PolicyDecision {
  if (raw === 'ALLOW_PENDING_HUMAN' || raw === 'READY_FOR_HUMAN_GATE') return 'READY_FOR_HUMAN_GATE';
  if ((BLOCKED_DECISIONS as readonly string[]).includes(raw)) return raw as PolicyDecision;
  throw new ContractError(`unknown policy_decision "${raw}"`);
}

const JIT_STATUS: Record<string, JitStatus> = {
  pending_human: 'pending',
  pending: 'pending',
  blocked_auto: 'blocked',
  blocked: 'blocked',
  approved: 'approved',
  denied: 'denied',
};

/** Backend reports healthy syncs as `info`; the contract's lowest tier is `low`. */
const severity = (raw: string): Severity => oneOf(raw === 'info' ? 'low' : raw, SEVERITIES, 'medium');

const CONNECTOR_PROVIDER: Record<string, ConnectorLog['provider']> = {
  okta: 'okta',
  'entra id': 'entra',
  entra: 'entra',
  'aws iam': 'aws',
  aws: 'aws',
  drata: 'drata',
};

const EVAL_CATEGORY_LABELS: Record<string, string> = {
  jit_sod_policy: 'JIT least privilege and SoD',
  connector_fault_diagnosis: 'Connector fault diagnosis',
  framework_crosswalk: 'Crosswalk exact match',
  owasp_agentic_wildcard: 'OWASP Agentic wildcard refusal',
};

const titleCase = (id: string) => id.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Backend snake_case receipt events mapped onto the contract's dotted vocabulary. */
function receiptEventType(raw: string, payload: Json): string {
  switch (raw) {
    case 'seed_initialized':
      return 'demo.seed';
    case 'jit_evaluated':
      return 'jit.evaluate';
    case 'jit_decision':
      return str(payload, 'decision') === 'approved' ? 'jit.approve' : 'jit.deny';
    case 'jit_approval_rejected':
      return 'jit.approve.rejected';
    case 'evidence_exported':
      return 'evidence.export';
    default:
      return raw;
  }
}

/* ------------------------------------------------------------------ */
/* Response normalizers                                                 */
/* ------------------------------------------------------------------ */

function normChain(v: unknown): ReceiptChainStatus {
  const o = asObj(v, 'receipt_chain');
  if (typeof o.valid !== 'boolean') throw new ContractError('receipt_chain.valid missing');
  return { valid: o.valid, count: num(o, 'count'), head_hash: str(o, 'head_hash') };
}

function normReceipt(v: unknown): Receipt {
  const o = asObj(v, 'receipt');
  const payload = isObj(o.payload) ? o.payload : {};
  return {
    seq: num(o, 'seq'),
    event_type: receiptEventType(str(o, 'event_type'), payload),
    actor: str(o, 'actor'),
    subject_id: str(o, 'target_id', 'subject_id'),
    profile_id: str(o, 'profile_id') || str(payload, 'profile_id'),
    payload_sha256: str(o, 'payload_sha256'),
    prev_hash: str(o, 'prev_hash'),
    receipt_hash: str(o, 'receipt_hash'),
    created_at: str(o, 'created_at'),
  };
}

function normCounts(v: unknown): Counts {
  const o = isObj(v) ? v : {};
  return {
    identities: num(o, 'identities'),
    humans: num(o, 'human_identities', 'humans'),
    ai_agents: num(o, 'ai_agent_identities', 'ai_agents'),
    entitlements: num(o, 'entitlements'),
    connector_logs: num(o, 'connector_logs'),
    controls: num(o, 'framework_controls', 'controls'),
    frameworks: numOrNull(o, 'frameworks') ?? undefined,
    jit_requests: num(o, 'jit_requests'),
    sod_rules: numOrNull(o, 'sod_rules') ?? undefined,
    eval_cases: numOrNull(o, 'eval_cases') ?? undefined,
  };
}

function normHealth(v: unknown): HealthResponse {
  const o = asObj(v, 'health');
  if (!str(o, 'status')) throw new ContractError('health.status missing');
  return {
    status: str(o, 'status'),
    service: str(o, 'service'),
    version: str(o, 'version'),
    llm_mode: str(o, 'llm_mode'),
    db_mode: str(o, 'db_mode'),
    seed: num(o, 'seed'),
    default_profile: str(o, 'default_profile'),
    receipt_chain: normChain(o.receipt_chain),
    counts: normCounts(o.counts),
  };
}

function normReset(v: unknown): ResetResponse {
  const o = asObj(v, 'reset');
  return { status: str(o, 'status'), seed: num(o, 'seed'), receipt_chain: normChain(o.receipt_chain), counts: normCounts(o.counts) };
}

function normProfile(v: unknown): Profile {
  const o = asObj(v, 'profile');
  const focus = isObj(o.focus) ? o.focus : {};
  const first = (key: string) => strList(focus, key)[0] ?? '';
  return {
    id: str(o, 'id'),
    label: str(o, 'name', 'label'),
    archetype: str(o, 'archetype'),
    primary_workflow: str(o, 'primary_workflow'),
    headline: str(o, 'tagline', 'headline'),
    emphasis_frameworks: strList(o, 'featured_frameworks', 'emphasis_frameworks'),
    focus: {
      identity_id: first('identity_ids') || str(focus, 'identity_id'),
      request_id: str(o, 'featured_jit_request_id') || first('jit_request_ids') || str(focus, 'request_id'),
      log_id: str(o, 'featured_connector_log_id') || first('connector_ids') || str(focus, 'log_id'),
      control_id: first('control_ids') || str(focus, 'control_id'),
    },
  };
}

/** The backend also ships a generic `default` preset that aliases the default scenario; the switcher lists only named scenarios. */
const ALIAS_PROFILE_IDS = new Set(['default']);

function normProfiles(v: unknown): ProfilesResponse {
  const o = asObj(v, 'profiles');
  return {
    default_profile: str(o, 'default_profile'),
    profiles: list(o, 'profiles').map(normProfile).filter((p) => p.id && !ALIAS_PROFILE_IDS.has(p.id)),
  };
}

function normEntitlement(v: unknown, identityId: string): Entitlement {
  const o = asObj(v, 'entitlement');
  const level = str(o, 'privilege_level', 'privilege');
  const standing = typeof o.is_standing === 'boolean' ? o.is_standing : str(o, 'grant_type') !== 'ephemeral';
  return {
    id: str(o, 'id'),
    identity_id: str(o, 'identity_id') || identityId,
    system: oneOf(str(o, 'provider', 'system'), SYSTEMS, 'Okta'),
    resource: str(o, 'resource'),
    permission: str(o, 'permission_scope', 'permission'),
    // A backend `wildcard` privilege level is admin-equivalent; `is_wildcard` keeps the distinction visible.
    privilege: oneOf<Privilege>(level === 'wildcard' ? 'admin' : level, ['read', 'write', 'admin'], 'read'),
    grant_type: standing ? 'standing' : 'ephemeral',
    is_wildcard: bool(o, 'is_wildcard'),
    granted_at: str(o, 'granted_at'),
    expires_at: strOrNull(o, 'expires_at'),
    drift_reason: strOrNull(o, 'drift_reason'),
  };
}

function normIdentity(v: unknown, homeTenant: string): Identity {
  const o = asObj(v, 'identity');
  const id = str(o, 'id');
  const status = oneOf(str(o, 'status'), IDENTITY_STATUSES, 'active');
  const tenant = str(o, 'tenant_id', 'tenant');
  const entitlements = optList(o, 'entitlements').map((e) => normEntitlement(e, id));
  const wildcard_count = entitlements.filter((e) => e.is_wildcard).length;
  const standing_admin_count = entitlements.filter((e) => e.privilege === 'admin' && e.grant_type === 'standing').length;
  const flags: string[] = [];
  if (wildcard_count) flags.push('wildcard');
  if (standing_admin_count) flags.push('standing_admin');
  if (status !== 'active' && entitlements.length > 0) flags.push('terminated_active');
  if (entitlements.some((e) => e.drift_reason)) flags.push('drift');
  if (o.mfa_enabled === false) flags.push('mfa_disabled');
  if (homeTenant && tenant && tenant !== homeTenant) flags.push('external_tenant');
  return {
    id,
    display_name: str(o, 'display_name'),
    email: str(o, 'email'),
    principal_type: oneOf(str(o, 'principal_type'), PRINCIPALS, 'human'),
    department: str(o, 'department'),
    title: str(o, 'title'),
    status,
    tenant,
    owner_id: strOrNull(o, 'owner_email', 'owner_id'),
    risk_score: num(o, 'risk_score'),
    last_activity_at: str(o, 'last_login_at', 'last_activity_at'),
    flags,
    entitlement_count: entitlements.length,
    wildcard_count,
    standing_admin_count,
    entitlements,
  };
}

function normJitRequest(v: unknown): JitRequest {
  const o = asObj(v, 'jit request');
  const status = JIT_STATUS[str(o, 'human_status', 'status')] ?? 'blocked';
  const tenant = str(o, 'tenant_id', 'tenant');
  const approvedHours = numOrNull(o, 'approved_duration_hours');
  return {
    id: str(o, 'id'),
    identity_id: str(o, 'identity_id'),
    requester_name: str(o, 'requester_name'),
    principal_type: oneOf(str(o, 'principal_type'), PRINCIPALS, 'human'),
    system: oneOf(str(o, 'provider', 'system'), SYSTEMS, 'Okta'),
    resource: str(o, 'target_resource', 'resource'),
    scope: str(o, 'requested_scope', 'scope'),
    requested_hours: num(o, 'duration_hours', 'requested_hours'),
    justification: str(o, 'justification'),
    tenant,
    target_tenant: str(o, 'token_tenant_id', 'target_tenant') || tenant,
    status,
    policy_decision: policyDecision(str(o, 'policy_decision')),
    blocked_rules: strList(o, 'blocked_rules'),
    reasons: strList(o, 'policy_reasons', 'reasons'),
    risk_score: num(o, 'risk_score'),
    created_at: str(o, 'created_at'),
    decided_at: strOrNull(o, 'decided_at'),
    decided_by: strOrNull(o, 'decided_by'),
    expires_at: strOrNull(o, 'expires_at'),
    revocation_timer_minutes:
      numOrNull(o, 'revocation_timer_minutes') ?? (status === 'approved' && approvedHours !== null ? Math.round(approvedHours * 60) : null),
  };
}

function normSodRule(v: unknown): SodRule {
  const o = asObj(v, 'sod rule');
  const ref = str(o, 'framework_ref');
  return {
    id: str(o, 'id'),
    name: str(o, 'name'),
    description: str(o, 'description'),
    conflicting_scopes: strList(o, 'conflicting_scopes'),
    severity: severity(str(o, 'severity')),
    control_id: str(o, 'control_id') || (/\b([A-Z]{2}-\d+(?:\(\d+\))?)/.exec(ref)?.[1] ?? ''),
  };
}

function normIdentities(v: unknown): IdentitiesResponse {
  const o = asObj(v, 'identities response');
  const rawIdentities = list(o, 'identities');
  // The most common tenant is the home tenant; anything else is flagged as external.
  const tally = new Map<string, number>();
  for (const i of rawIdentities) if (isObj(i)) tally.set(str(i, 'tenant_id', 'tenant'), (tally.get(str(i, 'tenant_id', 'tenant')) ?? 0) + 1);
  const homeTenant = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const identities = rawIdentities.map((i) => normIdentity(i, homeTenant));
  const s = asObj(o.summary, 'summary');
  return {
    profile: normProfile(o.profile),
    summary: {
      identities: num(s, 'total_identities', 'identities'),
      humans: num(s, 'human_count', 'humans'),
      ai_agents: num(s, 'ai_agent_count', 'ai_agents'),
      entitlements: num(s, 'total_entitlements', 'entitlements'),
      wildcard_grants: num(s, 'wildcard_entitlements', 'wildcard_grants'),
      standing_admins: num(s, 'standing_admin_count', 'standing_admins'),
      terminated_active: num(s, 'terminated_active_drift_count', 'terminated_active'),
      drift_findings: numOrNull(s, 'drift_findings') ?? identities.reduce((n, i) => n + i.entitlements.filter((e) => e.drift_reason).length, 0),
    },
    identities,
    jit_requests: list(o, 'jit_requests').map(normJitRequest),
    sod_rules: optList(o, 'sod_rules').map(normSodRule),
  };
}

function normEvaluate(v: unknown): JitEvaluateResponse {
  const o = asObj(v, 'evaluate response');
  const request = normJitRequest(o.request);
  return {
    request_id: str(o, 'request_id') || request.id,
    identity_id: str(o, 'identity_id') || request.identity_id,
    principal_type: oneOf(str(o, 'principal_type'), PRINCIPALS, request.principal_type),
    allowed_for_human_gate: bool(o, 'allowed_for_human_gate'),
    policy_decision: policyDecision(str(o, 'policy_decision')),
    blocked_rules: strList(o, 'blocked_rules'),
    reasons: strList(o, 'reasons'),
    recommended_scope: str(o, 'recommended_scope'),
    max_allowed_hours: num(o, 'max_allowed_hours'),
    risk_score: num(o, 'risk_score'),
    requires_human_approver: o.requires_human_approver !== false,
    request,
    receipt: normReceipt(o.receipt),
    receipt_chain: normChain(o.receipt_chain),
  };
}

function normDecide(v: unknown): JitDecideResponse {
  const o = asObj(v, 'decide response');
  const request = normJitRequest(o.request);
  return {
    request,
    status: JIT_STATUS[str(o, 'status')] ?? request.status,
    expires_at: strOrNull(o, 'expires_at'),
    revocation_timer_minutes: numOrNull(o, 'revocation_timer_minutes') ?? request.revocation_timer_minutes,
    receipt: normReceipt(o.receipt),
    receipt_chain: normChain(o.receipt_chain),
  };
}

function normConnectorLog(v: unknown): ConnectorLog {
  const o = asObj(v, 'connector log');
  // Backend endpoints read "GET /scim/v2/Users?..."; the contract splits method and path.
  const rawEndpoint = str(o, 'endpoint');
  const m = /^([A-Z]+)\s+(\S.*)$/.exec(rawEndpoint);
  const provider = str(o, 'provider').toLowerCase();
  return {
    id: str(o, 'id'),
    connector_name: str(o, 'connector_name'),
    provider: CONNECTOR_PROVIDER[provider] ?? 'okta',
    operation: str(o, 'operation', 'sync_status'),
    endpoint: m ? m[2] : rawEndpoint,
    method: str(o, 'method') || (m ? m[1] : 'GET'),
    http_status: num(o, 'http_status'),
    severity: severity(str(o, 'severity')),
    observed_at: str(o, 'observed_at'),
    headline: str(o, 'headline', 'error_message') || str(o, 'fault_category').replace(/_/g, ' '),
    payload: isObj(o.payload) ? o.payload : {},
  };
}

function normConnectors(v: unknown): ConnectorsResponse {
  const o = asObj(v, 'connectors response');
  return { profile_id: str(o, 'profile_id'), connectors: list(o, 'connectors').map(normConnectorLog) };
}

/** Backend evidence is `"records_received=1000"` or `"headers.link present"`; the contract wants field/value pairs. */
function normEvidenceField(v: unknown): EvidenceField {
  if (isObj(v)) return { field: str(v, 'field'), value: str(v, 'value') };
  const text = String(v);
  const eq = text.indexOf('=');
  if (eq > 0) return { field: text.slice(0, eq), value: text.slice(eq + 1) };
  const sp = text.lastIndexOf(' ');
  return sp > 0 ? { field: text.slice(0, sp), value: text.slice(sp + 1) } : { field: text, value: '' };
}

function normDebug(v: unknown): ConnectorDebugResponse {
  const o = asObj(v, 'debug response');
  const fault = str(o, 'fault_category');
  if (!(FAULTS as readonly string[]).includes(fault)) throw new ContractError(`unknown fault_category "${fault}"`);
  return {
    log_id: str(o, 'log_id'),
    connector_name: str(o, 'connector_name'),
    provider: str(o, 'provider'),
    http_status: num(o, 'http_status'),
    fault_category: fault as FaultCategory,
    severity: severity(str(o, 'severity')),
    summary: str(o, 'summary'),
    root_cause: str(o, 'root_cause'),
    evidence_fields: optList(o, 'evidence_fields').map(normEvidenceField),
    remediation_steps: strings(list(o, 'remediation_steps')),
    mapped_controls: strList(o, 'mapped_controls'),
    safe_for_auto_fix: bool(o, 'safe_for_auto_fix'),
    human_gate_note: str(o, 'human_gate_note'),
  };
}

function normFramework(v: unknown): Framework {
  if (isObj(v)) return { id: str(v, 'id'), name: str(v, 'name'), version: str(v, 'version') };
  const id = String(v);
  return KNOWN_FRAMEWORKS.find((f) => f.id === id) ?? { id, name: id, version: '' };
}

function addDays(isoDate: string, days: number): string {
  const t = Date.parse(isoDate.length === 10 ? `${isoDate}T00:00:00Z` : isoDate);
  return Number.isFinite(t) ? new Date(t + days * 86_400_000).toISOString() : '';
}

function normControl(v: unknown, names: Map<string, string>): CrosswalkControl {
  const o = asObj(v, 'control');
  const controlId = str(o, 'control_id');
  const freshness = oneOf(str(o, 'evidence_freshness'), FRESHNESS, 'expired');
  const failingIds = strList(o, 'failing_source_ids');
  const rawStatus = str(o, 'status');
  // Contract: failing CCM rows -> fail; otherwise fresh evidence -> pass; stale or expiring -> warn.
  const status: CrosswalkControl['status'] =
    rawStatus === 'fail' || rawStatus === 'drift' || failingIds.length ? 'fail' : rawStatus === 'pass' && freshness === 'fresh' ? 'pass' : 'warn';
  const crosswalk = isObj(o.crosswalk) ? o.crosswalk : {};
  const mappings: Record<string, string[]> = {};
  for (const [fw, ref] of Object.entries(crosswalk)) mappings[fw] = typeof ref === 'string' && ref ? [ref] : [];
  const collected = str(o, 'evidence_collected_at');
  const source = str(o, 'evidence_source');
  const check: ControlCheck = {
    sql: str(o, 'ccm_sql_check'),
    kri_name: str(o, 'drata_check') || `${controlId} CCM check`,
    kri_value: failingIds.length,
    threshold: 0,
    failing_rows: failingIds.map((id) => ({
      identity_id: id,
      display_name: names.get(id) ?? id,
      system: source,
      detail: `Fails ${controlId} ${str(o, 'title')}`.trim(),
    })),
  };
  return {
    control_id: controlId,
    oscal_id: str(o, 'oscal_id'),
    title: str(o, 'title'),
    family: str(o, 'family'),
    mappings,
    status,
    evidence: {
      source,
      collected_at: collected.length === 10 ? `${collected}T00:00:00Z` : collected,
      expires_at: addDays(collected, num(o, 'max_freshness_days')),
      age_days: num(o, 'evidence_age_days'),
      freshness,
      drata_status: freshness === 'expired' ? 'Needs attention' : freshness === 'expiring' ? 'Renewal due' : 'Ready',
    },
    check,
  };
}

function normCrosswalk(v: unknown, names: Map<string, string>): CrosswalkResponse {
  const o = asObj(v, 'crosswalk response');
  const frameworks = list(o, 'frameworks').map(normFramework);
  const controls = list(o, 'controls').map((c) => normControl(c, names));
  const s = isObj(o.summary) ? o.summary : {};
  const blocked = controls.filter((c) => c.evidence.freshness === 'expired').map((c) => c.control_id);
  return {
    profile_id: str(o, 'profile_id'),
    frameworks,
    summary: {
      controls: num(s, 'total_controls') || controls.length,
      frameworks: frameworks.length,
      mappings: controls.reduce((n, c) => n + Object.values(c.mappings).reduce((m, codes) => m + codes.length, 0), 0),
      fresh: controls.filter((c) => c.evidence.freshness === 'fresh').length,
      expiring: controls.filter((c) => c.evidence.freshness === 'expiring').length,
      expired: blocked.length,
      failing: controls.filter((c) => c.status === 'fail').length,
      questionnaire_claim_status: s.questionnaire_auto_blocked === true || blocked.length ? 'BLOCKED' : 'CLEAR',
      blocked_control_ids: blocked,
      as_of: str(o, 'as_of'),
    },
    controls,
  };
}

/** Backend claim states (`blocked_stale_evidence`, `attestable`) collapse onto the contract's CLEAR/BLOCKED. */
const claimStatus = (raw: string): 'CLEAR' | 'BLOCKED' => (/block/i.test(raw) ? 'BLOCKED' : 'CLEAR');

function normExport(v: unknown): EvidenceExportResponse {
  const o = asObj(v, 'export response');
  const sha = str(o, 'bundle_sha256');
  if (!sha || typeof o.markdown_report !== 'string') throw new ContractError('bundle_sha256 or markdown_report missing');
  return {
    bundle_id: str(o, 'bundle_id'),
    profile_id: str(o, 'profile_id'),
    generated_at: str(o, 'generated_at'),
    schema_version: str(o, 'schema_version'),
    questionnaire_claim_status: claimStatus(str(o, 'questionnaire_claim_status')),
    blocked_control_ids: strList(o, 'blocked_control_ids'),
    controls_included: num(o, 'controls_included'),
    bundle_sha256: sha,
    json_bundle: isObj(o.json_bundle) ? o.json_bundle : {},
    markdown_report: o.markdown_report,
    receipt: normReceipt(o.receipt),
    receipt_chain: normChain(o.receipt_chain),
  };
}

/** Backend metrics are `{ value, correct, n, ci_low, ci_high }` objects; the contract wants the scalar. */
function metric(o: Json, key: string): number {
  const v = o[key];
  if (typeof v === 'number') return v;
  if (isObj(v) && typeof v.value === 'number') return v.value;
  throw new ContractError(`metric "${key}" missing`);
}

function normEvals(v: unknown): EvalsResponse {
  const o = asObj(v, 'evals response');
  const total = num(o, 'total_cases');
  const passed = num(o, 'passed_cases');
  const src = isObj(o.metrics) ? o.metrics : o;
  const rawCats = o.categories;
  let categories: EvalCategory[];
  if (Array.isArray(rawCats)) {
    categories = rawCats.map((c) => {
      const x = asObj(c, 'category');
      return {
        id: str(x, 'id'),
        label: str(x, 'label'),
        total: num(x, 'total'),
        passed: num(x, 'passed'),
        accuracy: num(x, 'accuracy'),
        wilson_low: num(x, 'wilson_low'),
        wilson_high: num(x, 'wilson_high'),
      };
    });
  } else {
    categories = Object.entries(asObj(rawCats, 'categories')).map(([id, c]) => {
      const x = asObj(c, `category ${id}`);
      return {
        id,
        label: EVAL_CATEGORY_LABELS[id] ?? titleCase(id),
        total: num(x, 'n', 'total'),
        passed: num(x, 'correct', 'passed'),
        accuracy: num(x, 'value', 'accuracy'),
        wilson_low: num(x, 'ci_low', 'wilson_low'),
        wilson_high: num(x, 'ci_high', 'wilson_high'),
      };
    });
  }
  return {
    generated_at: str(o, 'generated_at'),
    total_cases: total,
    passed_cases: passed,
    overall_pass: typeof o.overall_pass === 'boolean' ? o.overall_pass : o.all_thresholds_passed === true && total > 0 && passed === total,
    metrics: {
      policy_accuracy: metric(src, 'policy_accuracy'),
      connector_diagnosis_accuracy: metric(src, 'connector_diagnosis_accuracy'),
      crosswalk_exact_match: metric(src, 'crosswalk_exact_match'),
      wildcard_escalation_leak_rate: metric(src, 'wildcard_escalation_leak_rate'),
      evidence_schema_validity: metric(src, 'evidence_schema_validity'),
      overall_accuracy: metric(src, 'overall_accuracy'),
      brier_score: metric(src, 'brier_score'),
      brier_skill_score: metric(src, 'brier_skill_score'),
    },
    categories,
  };
}

function normVerify(v: unknown): ReceiptsVerifyResponse {
  const o = asObj(v, 'verify response');
  if (typeof o.valid !== 'boolean') throw new ContractError('valid missing');
  return {
    valid: o.valid,
    count: num(o, 'count'),
    genesis_hash: str(o, 'genesis_hash'),
    head_hash: str(o, 'head_hash'),
    verified_at: str(o, 'verified_at'),
    receipts: list(o, 'receipts').map(normReceipt),
  };
}

/* ------------------------------------------------------------------ */
/* Request body mappers (contract -> FastAPI Pydantic models)           */
/* ------------------------------------------------------------------ */

/** `JitEvaluateIn`: provider, target_resource, requested_scope, duration_hours, token_tenant_id. */
function toEvaluateIn(b: JitEvaluateBody) {
  return {
    identity_id: b.identity_id,
    provider: b.system,
    target_resource: b.resource,
    requested_scope: b.scope,
    duration_hours: b.requested_hours,
    justification: b.justification,
    ...(b.target_tenant ? { token_tenant_id: b.target_tenant } : {}),
  };
}

/** `JitDecideIn`: approver_email, approved_duration_hours. */
function toDecideIn(b: JitDecideBody) {
  return {
    request_id: b.request_id,
    decision: b.decision,
    approver_email: b.approver,
    ...(b.approved_hours !== undefined ? { approved_duration_hours: b.approved_hours } : {}),
    ...(b.note ? { note: b.note } : {}),
  };
}

/** `ConnectorDebugIn`: an edited payload's own http_status overrides the stored log's status. */
function toDebugIn(b: ConnectorDebugBody) {
  const status = b.payload?.http_status;
  return {
    ...(b.log_id ? { log_id: b.log_id } : {}),
    ...(b.payload ? { payload: b.payload } : {}),
    ...(typeof status === 'number' && Number.isInteger(status) ? { http_status: status } : {}),
  };
}

/** `EvidenceExportIn`: profile_id only (approver is recorded by the backend collector). */
const toExportIn = (b: EvidenceExportBody) => ({ profile_id: b.profile_id });

/* ------------------------------------------------------------------ */
/* Transport                                                            */
/* ------------------------------------------------------------------ */

let modePromise: Promise<ApiMode> | null = null;
let resolvedMode: ApiMode | null = null;

/** Live mode is opt-in. The static browser build can never reach `/api`, so nothing 404s or leaks. */
export function liveBackendRequested(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.VITE_APP_MODE === 'browser') return false;
  if (import.meta.env.VITE_API_ENABLED === 'true') return true;
  return new URLSearchParams(window.location.search).get('backend') === 'live';
}

async function fetchJson(method: string, path: string, body: unknown, timeoutMs: number): Promise<{ status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      method,
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
    const type = res.headers.get('content-type') ?? '';
    const data: unknown = type.includes('json') ? await res.json() : null;
    return { status: res.status, data };
  } finally {
    window.clearTimeout(timer);
  }
}

async function probe(): Promise<ApiMode> {
  if (!liveBackendRequested()) return 'mock';
  try {
    const { status, data } = await fetchJson('GET', '/api/health', undefined, PROBE_TIMEOUT_MS);
    if (status !== 200) return 'mock';
    normHealth(data);
    return 'live';
  } catch {
    return 'mock';
  }
}

export function detectApiMode(): Promise<ApiMode> {
  if (!modePromise) {
    modePromise = probe().then((m) => {
      resolvedMode = m;
      return m;
    });
  }
  return modePromise;
}

export function currentApiMode(): ApiMode | null {
  return resolvedMode;
}

function detailOf(data: unknown, status: number): string {
  if (isObj(data)) {
    const d = data.detail;
    if (typeof d === 'string') return d;
    if (isObj(d) && typeof d.message === 'string') return d.message;
    if (Array.isArray(d)) return d.map((x) => (isObj(x) && typeof x.msg === 'string' ? x.msg : String(x))).join('; ');
  }
  return `Request failed with HTTP ${status}`;
}

interface LiveRoute<B, T> {
  /** Maps the contract body onto the FastAPI request model. */
  toLive?: (body: B) => unknown;
  /** Adapts the live JSON into the contract type; throws ContractError on an unknown shape. */
  fromLive: (data: unknown) => T | Promise<T>;
}

async function request<T, B = undefined>(method: 'GET' | 'POST', path: string, body: B, route: LiveRoute<B, T>): Promise<T> {
  const mode = await detectApiMode();
  if (mode === 'live') {
    const liveBody = body === undefined ? undefined : route.toLive ? route.toLive(body) : body;
    let res: { status: number; data: unknown } | null = null;
    try {
      res = await fetchJson(method, path, liveBody, CALL_TIMEOUT_MS);
    } catch {
      // Network failure or timeout: fall through to the deterministic mock silently.
    }
    if (res) {
      const { status, data } = res;
      if (status >= 200 && status < 300) {
        try {
          return await route.fromLive(data);
        } catch (err) {
          if (err instanceof ContractError) throw new ApiError(502, `Unexpected ${path.split('?')[0]} response: ${err.message}`);
          throw err;
        }
      }
      // Contract errors (404 unknown id, 409 policy block, 422 validation) are real answers: surface them.
      if (status >= 400 && status < 500 && isObj(data)) throw new ApiError(status, detailOf(data, status));
    }
  }
  const out = mockRequest(method, path, body) as T;
  if (method === 'POST') for (const fn of mutationListeners) fn();
  return out;
}

const mutationListeners = new Set<() => void>();

/** Called after every successful browser-engine mutation (evaluate, decide, export, reset). */
export function onEngineMutation(fn: () => void): () => void {
  mutationListeners.add(fn);
  return () => mutationListeners.delete(fn);
}

/* ------------------------------------------------------------------ */
/* Live identity directory (crosswalk failing rows show display names)  */
/* ------------------------------------------------------------------ */

let identityNames: Map<string, string> | null = null;

function rememberNames(r: IdentitiesResponse): IdentitiesResponse {
  identityNames = new Map(r.identities.map((i) => [i.id, i.display_name]));
  return r;
}

/** Identity data is profile independent, so one directory fetch serves every crosswalk load. */
async function liveIdentityNames(): Promise<Map<string, string>> {
  if (!identityNames) {
    try {
      const { status, data } = await fetchJson('GET', '/api/identities', undefined, CALL_TIMEOUT_MS);
      if (status === 200) rememberNames(normIdentities(data));
    } catch {
      // Names are cosmetic; failing rows still render their identity ids.
    }
  }
  return identityNames ?? new Map();
}

const q = (profile: string) => `?profile=${encodeURIComponent(profile)}`;

export const api = {
  health: () => request<HealthResponse>('GET', '/api/health', undefined, { fromLive: normHealth }),
  profiles: () => request<ProfilesResponse>('GET', '/api/profiles', undefined, { fromLive: normProfiles }),
  reset: () => request<ResetResponse, Record<string, never>>('POST', '/api/demo/reset', {}, { fromLive: normReset }),
  identities: (profile: string) =>
    request<IdentitiesResponse>('GET', `/api/identities${q(profile)}`, undefined, { fromLive: (d) => rememberNames(normIdentities(d)) }),
  evaluateJit: (body: JitEvaluateBody) =>
    request<JitEvaluateResponse, JitEvaluateBody>('POST', '/api/jit/evaluate', body, { toLive: toEvaluateIn, fromLive: normEvaluate }),
  decideJit: (body: JitDecideBody) =>
    request<JitDecideResponse, JitDecideBody>('POST', '/api/jit/decide', body, { toLive: toDecideIn, fromLive: normDecide }),
  connectors: (profile: string) => request<ConnectorsResponse>('GET', `/api/connectors${q(profile)}`, undefined, { fromLive: normConnectors }),
  debugConnector: (body: ConnectorDebugBody) =>
    request<ConnectorDebugResponse, ConnectorDebugBody>('POST', '/api/connectors/debug', body, { toLive: toDebugIn, fromLive: normDebug }),
  crosswalk: (profile: string) =>
    request<CrosswalkResponse>('GET', `/api/crosswalk${q(profile)}`, undefined, {
      fromLive: async (d) => normCrosswalk(d, await liveIdentityNames()),
    }),
  exportEvidence: (body: EvidenceExportBody) =>
    request<EvidenceExportResponse, EvidenceExportBody>('POST', '/api/evidence/export', body, { toLive: toExportIn, fromLive: normExport }),
  evals: () => request<EvalsResponse>('GET', '/api/evals/latest', undefined, { fromLive: normEvals }),
  verifyReceipts: () => request<ReceiptsVerifyResponse>('GET', '/api/receipts/verify', undefined, { fromLive: normVerify }),
};
