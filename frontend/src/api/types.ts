/** Frozen REST contract shared with Track 1 (FastAPI). */

export type PrincipalType = 'human' | 'ai_agent';
export type IdentityStatus = 'active' | 'terminated' | 'suspended';
export type SourceSystem = 'Okta' | 'Entra ID' | 'AWS IAM' | 'Drata';
export type GrantType = 'standing' | 'ephemeral';
export type Privilege = 'read' | 'write' | 'admin';

export type PolicyDecision =
  | 'BLOCKED_WILDCARD'
  | 'BLOCKED_SOD'
  | 'BLOCKED_DURATION'
  | 'BLOCKED_TERMINATED'
  | 'BLOCKED_CROSS_TENANT'
  | 'BLOCKED_EXPIRED_EVIDENCE'
  | 'READY_FOR_HUMAN_GATE';

export type JitStatus = 'pending' | 'blocked' | 'approved' | 'denied';

export type FaultCategory =
  | 'pagination_cutoff'
  | 'idp_403_handoff'
  | 'oauth_scope_denied'
  | 'expired_token'
  | 'iam_explicit_deny'
  | 'rate_limit_429'
  | 'cross_tenant_mismatch'
  | 'schema_drift'
  | 'healthy';

export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type Freshness = 'fresh' | 'expiring' | 'expired';

export interface ProfileFocus {
  identity_id: string;
  request_id: string;
  log_id: string;
  control_id: string;
}

export interface Profile {
  id: string;
  label: string;
  archetype: string;
  primary_workflow: string;
  headline: string;
  emphasis_frameworks: string[];
  focus: ProfileFocus;
}

export interface ProfilesResponse {
  default_profile: string;
  profiles: Profile[];
}

export interface ReceiptChainStatus {
  valid: boolean;
  count: number;
  head_hash: string;
}

export interface Counts {
  identities: number;
  humans: number;
  ai_agents: number;
  entitlements: number;
  connector_logs: number;
  controls: number;
  /** Not reported by every backend build; views fall back to the seeded constant. */
  frameworks?: number;
  jit_requests: number;
  sod_rules?: number;
  eval_cases?: number;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  llm_mode: string;
  db_mode: string;
  seed: number;
  default_profile: string;
  receipt_chain: ReceiptChainStatus;
  counts: Counts;
}

export interface ResetResponse {
  status: string;
  seed: number;
  receipt_chain: ReceiptChainStatus;
  counts: Counts;
}

export interface Entitlement {
  id: string;
  identity_id: string;
  system: SourceSystem;
  resource: string;
  permission: string;
  privilege: Privilege;
  grant_type: GrantType;
  is_wildcard: boolean;
  granted_at: string;
  expires_at: string | null;
  drift_reason: string | null;
}

export interface Identity {
  id: string;
  display_name: string;
  email: string;
  principal_type: PrincipalType;
  department: string;
  title: string;
  status: IdentityStatus;
  tenant: string;
  owner_id: string | null;
  risk_score: number;
  last_activity_at: string;
  flags: string[];
  entitlement_count: number;
  wildcard_count: number;
  standing_admin_count: number;
  entitlements: Entitlement[];
}

export interface IdentitySummary {
  identities: number;
  humans: number;
  ai_agents: number;
  entitlements: number;
  wildcard_grants: number;
  standing_admins: number;
  terminated_active: number;
  drift_findings: number;
}

export interface JitRequest {
  id: string;
  identity_id: string;
  requester_name: string;
  principal_type: PrincipalType;
  system: SourceSystem;
  resource: string;
  scope: string;
  requested_hours: number;
  justification: string;
  tenant: string;
  target_tenant: string;
  status: JitStatus;
  policy_decision: PolicyDecision;
  blocked_rules: string[];
  reasons: string[];
  risk_score: number;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  expires_at: string | null;
  revocation_timer_minutes: number | null;
}

export interface SodRule {
  id: string;
  name: string;
  description: string;
  /** Scope pair for toxic-combination rules; empty when the rule is not pair based. */
  conflicting_scopes: string[];
  severity: Severity;
  control_id: string;
}

export interface IdentitiesResponse {
  profile: Profile;
  summary: IdentitySummary;
  identities: Identity[];
  jit_requests: JitRequest[];
  sod_rules: SodRule[];
}

export interface Receipt {
  seq: number;
  event_type: string;
  actor: string;
  subject_id: string;
  profile_id: string;
  payload_sha256: string;
  prev_hash: string;
  receipt_hash: string;
  created_at: string;
}

export interface JitEvaluateBody {
  identity_id: string;
  system: SourceSystem;
  resource: string;
  scope: string;
  requested_hours: number;
  justification: string;
  target_tenant?: string;
  profile_id?: string;
}

export interface JitEvaluateResponse {
  request_id: string;
  identity_id: string;
  principal_type: PrincipalType;
  allowed_for_human_gate: boolean;
  policy_decision: PolicyDecision;
  blocked_rules: string[];
  reasons: string[];
  recommended_scope: string;
  max_allowed_hours: number;
  risk_score: number;
  requires_human_approver: boolean;
  request: JitRequest;
  receipt: Receipt;
  receipt_chain: ReceiptChainStatus;
}

export interface JitDecideBody {
  request_id: string;
  decision: 'approve' | 'deny';
  approver: string;
  approved_hours?: number;
  note?: string;
  profile_id?: string;
}

export interface JitDecideResponse {
  request: JitRequest;
  status: JitStatus;
  expires_at: string | null;
  revocation_timer_minutes: number | null;
  receipt: Receipt;
  receipt_chain: ReceiptChainStatus;
}

export interface ConnectorLog {
  id: string;
  connector_name: string;
  provider: 'okta' | 'entra' | 'aws' | 'drata';
  operation: string;
  endpoint: string;
  method: string;
  http_status: number;
  severity: Severity;
  observed_at: string;
  headline: string;
  payload: Record<string, unknown>;
}

export interface ConnectorsResponse {
  profile_id: string;
  connectors: ConnectorLog[];
}

export interface ConnectorDebugBody {
  log_id?: string;
  payload?: Record<string, unknown>;
  profile_id?: string;
}

export interface EvidenceField {
  field: string;
  value: string;
}

export interface ConnectorDebugResponse {
  log_id: string;
  connector_name: string;
  provider: string;
  http_status: number;
  fault_category: FaultCategory;
  severity: Severity;
  summary: string;
  root_cause: string;
  evidence_fields: EvidenceField[];
  remediation_steps: string[];
  mapped_controls: string[];
  safe_for_auto_fix: boolean;
  human_gate_note: string;
}

export interface Framework {
  id: string;
  name: string;
  version: string;
}

export interface FailingRow {
  identity_id: string;
  display_name: string;
  system: string;
  detail: string;
}

export interface ControlCheck {
  sql: string;
  kri_name: string;
  kri_value: number;
  threshold: number;
  failing_rows: FailingRow[];
}

export interface ControlEvidence {
  source: string;
  collected_at: string;
  expires_at: string;
  age_days: number;
  freshness: Freshness;
  drata_status: string;
}

export interface CrosswalkControl {
  control_id: string;
  oscal_id: string;
  title: string;
  family: string;
  mappings: Record<string, string[]>;
  status: 'pass' | 'fail' | 'warn';
  evidence: ControlEvidence;
  check: ControlCheck;
}

export interface CrosswalkSummary {
  controls: number;
  frameworks: number;
  mappings: number;
  fresh: number;
  expiring: number;
  expired: number;
  failing: number;
  questionnaire_claim_status: 'CLEAR' | 'BLOCKED';
  blocked_control_ids: string[];
  as_of: string;
}

export interface CrosswalkResponse {
  profile_id: string;
  frameworks: Framework[];
  summary: CrosswalkSummary;
  controls: CrosswalkControl[];
}

export interface EvidenceExportBody {
  profile_id: string;
  approver?: string;
}

export interface EvidenceExportResponse {
  bundle_id: string;
  profile_id: string;
  generated_at: string;
  schema_version: string;
  questionnaire_claim_status: 'CLEAR' | 'BLOCKED';
  blocked_control_ids: string[];
  controls_included: number;
  bundle_sha256: string;
  json_bundle: Record<string, unknown>;
  markdown_report: string;
  receipt: Receipt;
  receipt_chain: ReceiptChainStatus;
}

export interface EvalMetrics {
  policy_accuracy: number;
  connector_diagnosis_accuracy: number;
  crosswalk_exact_match: number;
  wildcard_escalation_leak_rate: number;
  evidence_schema_validity: number;
  overall_accuracy: number;
  brier_score: number;
  brier_skill_score: number;
}

export interface EvalCategory {
  id: string;
  label: string;
  total: number;
  passed: number;
  accuracy: number;
  wilson_low: number;
  wilson_high: number;
}

export interface EvalsResponse {
  generated_at: string;
  total_cases: number;
  passed_cases: number;
  overall_pass: boolean;
  metrics: EvalMetrics;
  categories: EvalCategory[];
}

export interface ReceiptsVerifyResponse {
  valid: boolean;
  count: number;
  genesis_hash: string;
  head_hash: string;
  verified_at: string;
  receipts: Receipt[];
}
