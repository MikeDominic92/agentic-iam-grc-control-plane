/**
 * Browser AWS IAM policy evaluator plus the AegisJIT guardrail overlay (SOD-001..SOD-006).
 *
 * The AWS half follows the published evaluation order:
 *   1. any explicit Deny in any enabled layer           -> EXPLICIT_DENY
 *   2. resource control policy (RCP) must allow          -> else IMPLICIT_DENY
 *   3. service control policy (SCP) must allow           -> else IMPLICIT_DENY
 *   4. same-account resource policy Allow (union)
 *   5. identity policy Allow (or step 4)                 -> else IMPLICIT_DENY
 *   6. permissions boundary must also allow              -> else IMPLICIT_DENY
 *   7. session policy must also allow                    -> else IMPLICIT_DENY
 *   8. ALLOW
 *
 * Matching rules: Action / NotAction globs are case-insensitive, Resource / NotResource globs are
 * case-sensitive, string-or-array values are normalized, `${aws:username}` style variables expand only
 * when Version is "2012-10-17". A supported Condition subset is evaluated; any other operator makes
 * the affected statement INDETERMINATE and the evaluator says so instead of guessing.
 *
 * The guardrail overlay runs after the AWS half. Any tripped SOD rule turns the final verdict into
 * EXPLICIT_DENY with provenance (policy -> Sid -> matched pattern), and a 1 hour least-privilege
 * replacement policy, AWS CLI, and Terraform block are synthesized.
 */

export type LayerId = 'identity' | 'boundary' | 'scp' | 'rcp' | 'resource' | 'session';
export type Verdict = 'ALLOW' | 'EXPLICIT_DENY' | 'IMPLICIT_DENY' | 'INDETERMINATE';
export type PrincipalStatus = 'active' | 'suspended' | 'terminated';

export interface PolicyLayer {
  id: LayerId;
  enabled: boolean;
  text: string;
}

export interface TestTuple {
  principalArn: string;
  action: string;
  resource: string;
  contextJson: string;
  durationHours: string;
  approverId: string;
  principalStatus: PrincipalStatus;
}

export interface IamWorkbench {
  layers: Record<LayerId, PolicyLayer>;
  tuple: TestTuple;
}

export const LAYER_ORDER: LayerId[] = ['identity', 'boundary', 'scp', 'rcp', 'resource', 'session'];

export const LAYER_LABEL: Record<LayerId, string> = {
  identity: 'Identity policy',
  boundary: 'Permissions boundary',
  scp: 'Service control policy (SCP)',
  rcp: 'Resource control policy (RCP)',
  resource: 'Resource policy',
  session: 'Session policy',
};

export const LAYER_FILE: Record<LayerId, string> = {
  identity: 'identity-policy',
  boundary: 'permissions-boundary',
  scp: 'scp',
  rcp: 'rcp',
  resource: 'resource-policy',
  session: 'session-policy',
};

/* ------------------------------------------------------------------ */
/* Seed workbench                                                       */
/* ------------------------------------------------------------------ */

export const SEED_PRINCIPAL = 'arn:aws:iam::210000000001:role/provisioning-agent';
export const SEED_AS_OF = '2026-12-07T09:00:00Z';

const pretty = (v: unknown) => JSON.stringify(v, null, 2);

export const SEED_IDENTITY_POLICY = pretty({
  Version: '2012-10-17',
  Statement: [
    {
      Sid: 'ReadBillingExports',
      Effect: 'Allow',
      Action: ['s3:GetObject', 's3:ListBucket'],
      Resource: ['arn:aws:s3:::billing-exports-prod', 'arn:aws:s3:::billing-exports-prod/*'],
      Condition: { Bool: { 'aws:MultiFactorAuthPresent': 'true' } },
    },
    {
      Sid: 'DescribeCallerOnly',
      Effect: 'Allow',
      Action: 'sts:GetCallerIdentity',
      Resource: '*',
    },
  ],
});

/** The golden-path scenario: the same agent policy widened to a full wildcard. */
export const WILDCARD_IDENTITY_POLICY = pretty({
  Version: '2012-10-17',
  Statement: [
    {
      Sid: 'BootstrapEverything',
      Effect: 'Allow',
      Action: '*:*',
      Resource: '*',
    },
  ],
});

const SEED_BOUNDARY = pretty({
  Version: '2012-10-17',
  Statement: [
    { Sid: 'AgentCeiling', Effect: 'Allow', Action: ['s3:Get*', 's3:List*', 'sts:GetCallerIdentity', 'logs:FilterLogEvents'], Resource: '*' },
  ],
});

const SEED_SCP = pretty({
  Version: '2012-10-17',
  Statement: [
    { Sid: 'FullAWSAccess', Effect: 'Allow', Action: '*', Resource: '*' },
    {
      Sid: 'DenyOutsideApprovedRegions',
      Effect: 'Deny',
      Action: 'ec2:*',
      Resource: '*',
      Condition: { StringNotEquals: { 'aws:RequestedRegion': ['us-east-1', 'us-west-2'] } },
    },
  ],
});

const SEED_RCP = pretty({
  Version: '2012-10-17',
  Statement: [
    { Sid: 'RCPFullAccess', Effect: 'Allow', Principal: '*', Action: '*', Resource: '*' },
    {
      Sid: 'EnforceTLS',
      Effect: 'Deny',
      Principal: '*',
      Action: 's3:*',
      Resource: '*',
      Condition: { Bool: { 'aws:SecureTransport': 'false' } },
    },
  ],
});

const SEED_RESOURCE = pretty({
  Version: '2012-10-17',
  Statement: [
    {
      Sid: 'BillingReadersSameAccount',
      Effect: 'Allow',
      Principal: { AWS: 'arn:aws:iam::210000000001:role/billing-*' },
      Action: 's3:GetObject',
      Resource: 'arn:aws:s3:::billing-exports-prod/*',
    },
  ],
});

const SEED_SESSION = pretty({
  Version: '2012-10-17',
  Statement: [{ Sid: 'SessionScope', Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::billing-exports-prod/invoices/*' }],
});

export const SEED_CONTEXT = pretty({
  'aws:MultiFactorAuthPresent': 'true',
  'aws:SecureTransport': 'true',
  'aws:SourceIp': '10.20.4.17',
  'aws:RequestedRegion': 'us-east-1',
  'aegis:EvidenceCollectedAt': '2026-11-30T00:00:00Z',
});

export function seedWorkbench(): IamWorkbench {
  return {
    layers: {
      identity: { id: 'identity', enabled: true, text: SEED_IDENTITY_POLICY },
      boundary: { id: 'boundary', enabled: true, text: SEED_BOUNDARY },
      scp: { id: 'scp', enabled: true, text: SEED_SCP },
      rcp: { id: 'rcp', enabled: false, text: SEED_RCP },
      resource: { id: 'resource', enabled: false, text: SEED_RESOURCE },
      session: { id: 'session', enabled: false, text: SEED_SESSION },
    },
    tuple: {
      principalArn: SEED_PRINCIPAL,
      action: 's3:GetObject',
      resource: 'arn:aws:s3:::billing-exports-prod/invoices/2026-11.csv',
      contextJson: SEED_CONTEXT,
      durationHours: '1',
      approverId: 'avery.lin',
      principalStatus: 'active',
    },
  };
}

/* ------------------------------------------------------------------ */
/* Parsing                                                              */
/* ------------------------------------------------------------------ */

export interface Statement {
  index: number;
  sid: string;
  effect: 'Allow' | 'Deny';
  action?: string[];
  notAction?: string[];
  resource?: string[];
  notResource?: string[];
  principal?: string[] | '*';
  condition?: Record<string, Record<string, unknown>>;
}

export interface ParsedPolicy {
  layer: LayerId;
  version: string | null;
  statements: Statement[];
}

export interface Diagnostic {
  layer: LayerId | 'tuple';
  message: string;
}

const MAX_POLICY_CHARS = 20_000;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function strList(v: unknown, field: string, where: string): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v as string[];
  throw new Error(`${where}: "${field}" must be a string or an array of strings.`);
}

function principalList(v: unknown, where: string): string[] | '*' {
  if (v === '*') return '*';
  if (isObj(v)) {
    const out: string[] = [];
    for (const [k, val] of Object.entries(v)) {
      if (val === '*') return '*';
      out.push(...strList(val, `Principal.${k}`, where));
    }
    return out;
  }
  throw new Error(`${where}: "Principal" must be "*" or an object such as {"AWS": "arn:..."}.`);
}

export function parsePolicy(layer: LayerId, text: string): ParsedPolicy {
  if (text.length > MAX_POLICY_CHARS) throw new Error(`Policy is ${text.length.toLocaleString('en-US')} characters; the evaluator accepts up to ${MAX_POLICY_CHARS.toLocaleString('en-US')}.`);
  if (!text.trim()) throw new Error('Policy document is empty.');
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new Error(`Not valid JSON: ${(e as Error).message}`);
  }
  if (!isObj(doc)) throw new Error('A policy document must be a JSON object with a "Statement" member.');
  const version = typeof doc.Version === 'string' ? doc.Version : null;
  const raw = doc.Statement;
  if (raw === undefined) throw new Error('Missing "Statement".');
  const list = Array.isArray(raw) ? raw : [raw];
  if (!list.length) throw new Error('"Statement" is empty.');
  const statements: Statement[] = list.map((s, index) => {
    const where = `Statement[${index}]`;
    if (!isObj(s)) throw new Error(`${where} must be an object.`);
    const effect = s.Effect;
    if (effect !== 'Allow' && effect !== 'Deny') throw new Error(`${where}: "Effect" must be "Allow" or "Deny".`);
    if ((s.Action === undefined) === (s.NotAction === undefined)) throw new Error(`${where}: exactly one of "Action" or "NotAction" is required.`);
    if ((s.Resource === undefined) === (s.NotResource === undefined)) {
      throw new Error(`${where}: exactly one of "Resource" or "NotResource" is required.`);
    }
    if (s.Condition !== undefined && !isObj(s.Condition)) throw new Error(`${where}: "Condition" must be an object.`);
    const condition = s.Condition as Record<string, unknown> | undefined;
    if (condition) {
      for (const [op, block] of Object.entries(condition)) {
        if (!isObj(block)) throw new Error(`${where}: Condition operator "${op}" must map to an object of keys.`);
      }
    }
    return {
      index,
      sid: typeof s.Sid === 'string' && s.Sid ? s.Sid : `Statement[${index}]`,
      effect,
      action: s.Action !== undefined ? strList(s.Action, 'Action', where) : undefined,
      notAction: s.NotAction !== undefined ? strList(s.NotAction, 'NotAction', where) : undefined,
      resource: s.Resource !== undefined ? strList(s.Resource, 'Resource', where) : undefined,
      notResource: s.NotResource !== undefined ? strList(s.NotResource, 'NotResource', where) : undefined,
      principal: s.Principal !== undefined ? principalList(s.Principal, where) : undefined,
      condition: condition as Record<string, Record<string, unknown>> | undefined,
    };
  });
  return { layer, version, statements };
}

/* ------------------------------------------------------------------ */
/* Matching                                                             */
/* ------------------------------------------------------------------ */

const reCache = new Map<string, RegExp>();

export function globToRegExp(pattern: string, caseInsensitive: boolean): RegExp {
  const key = `${caseInsensitive ? 'i' : 's'}|${pattern}`;
  const hit = reCache.get(key);
  if (hit) return hit;
  let src = '';
  for (const ch of pattern) {
    if (ch === '*') src += '.*';
    else if (ch === '?') src += '.';
    else src += ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&');
  }
  const re = new RegExp(`^${src}$`, caseInsensitive ? 'is' : 's');
  if (reCache.size > 2000) reCache.clear();
  reCache.set(key, re);
  return re;
}

export const actionMatches = (pattern: string, action: string) => globToRegExp(pattern, true).test(action);
export const resourceMatches = (pattern: string, resource: string) => globToRegExp(pattern, false).test(resource);

export interface RequestContext {
  values: Record<string, string[]>;
}

function usernameFrom(arn: string, ctx: RequestContext): string | undefined {
  const fromCtx = ctx.values['aws:username']?.[0];
  if (fromCtx) return fromCtx;
  const m = /:(?:user|role)\/(?:.*\/)?([^/]+)$/.exec(arn);
  return m?.[1];
}

/** Expand `${aws:...}` variables only for Version 2012-10-17 (older versions treat them literally). */
function expandVars(value: string, version: string | null, principalArn: string, ctx: RequestContext): string {
  if (version !== '2012-10-17' || !value.includes('${')) return value;
  return value.replace(/\$\{([^}]+)\}/g, (whole, name: string) => {
    const key = name.trim();
    if (key === '*' || key === '?' || key === '$') return key;
    if (key.toLowerCase() === 'aws:username') return usernameFrom(principalArn, ctx) ?? whole;
    if (key.toLowerCase() === 'aws:principalarn') return principalArn;
    const v = Object.entries(ctx.values).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1]?.[0];
    return v ?? whole;
  });
}

export const SUPPORTED_CONDITION_OPERATORS = [
  'StringEquals',
  'StringNotEquals',
  'StringLike',
  'ArnLike',
  'Bool',
  'NumericLessThan',
  'NumericLessThanEquals',
  'IpAddress',
] as const;

type CondOutcome = { kind: 'match' } | { kind: 'nomatch' } | { kind: 'indeterminate'; operator: string };

function ipv4ToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function cidrContains(cidr: string, ip: string): boolean {
  const [base, bitsRaw] = cidr.trim().split('/');
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
  const b = ipv4ToInt(base);
  const i = ipv4ToInt(ip);
  if (b === null || i === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return ((b & mask) >>> 0) === ((i & mask) >>> 0);
}

function evalOperator(op: string, key: string, policyValues: string[], ctxValues: string[] | undefined): boolean {
  const present = ctxValues !== undefined && ctxValues.length > 0;
  switch (op) {
    case 'StringEquals':
      return present && ctxValues!.some((c) => policyValues.includes(c));
    case 'StringNotEquals':
      // AWS: a negated operator matches when the key is absent from the request context.
      return !present || ctxValues!.every((c) => !policyValues.includes(c));
    case 'StringLike':
      return present && ctxValues!.some((c) => policyValues.some((p) => globToRegExp(p, false).test(c)));
    case 'ArnLike':
      return present && ctxValues!.some((c) => policyValues.some((p) => resourceMatches(p, c)));
    case 'Bool':
      return present && ctxValues!.some((c) => policyValues.some((p) => p.toLowerCase() === c.toLowerCase()));
    case 'NumericLessThan':
    case 'NumericLessThanEquals': {
      if (!present) return false;
      return ctxValues!.some((c) => {
        const n = Number(c);
        if (!Number.isFinite(n)) return false;
        return policyValues.some((p) => {
          const lim = Number(p);
          if (!Number.isFinite(lim)) return false;
          return op === 'NumericLessThan' ? n < lim : n <= lim;
        });
      });
    }
    case 'IpAddress':
      return present && ctxValues!.some((c) => policyValues.some((p) => cidrContains(p, c)));
    default:
      void key;
      return false;
  }
}

function conditionOutcome(st: Statement, version: string | null, principalArn: string, ctx: RequestContext): CondOutcome {
  if (!st.condition) return { kind: 'match' };
  for (const op of Object.keys(st.condition)) {
    if (!(SUPPORTED_CONDITION_OPERATORS as readonly string[]).includes(op)) return { kind: 'indeterminate', operator: op };
  }
  for (const [op, block] of Object.entries(st.condition)) {
    for (const [key, raw] of Object.entries(block)) {
      const values = (Array.isArray(raw) ? raw : [raw]).map((v) => expandVars(String(v), version, principalArn, ctx));
      const ctxValues = Object.entries(ctx.values).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1];
      if (!evalOperator(op, key, values, ctxValues)) return { kind: 'nomatch' };
    }
  }
  return { kind: 'match' };
}

export type StatementOutcome = 'match' | 'nomatch' | 'indeterminate';

export interface StatementHit {
  layer: LayerId;
  statement: Statement;
  /** The exact pattern that matched the action (or the NotAction exclusion that did not). */
  pattern: string;
  field: 'Action' | 'NotAction';
  outcome: StatementOutcome;
  operator?: string;
}

function principalMatches(st: Statement, principalArn: string): boolean {
  if (st.principal === undefined) return true;
  if (st.principal === '*') return true;
  return st.principal.some((p) => resourceMatches(p, principalArn) || p === accountOf(principalArn));
}

function matchStatement(layer: LayerId, policy: ParsedPolicy, st: Statement, action: string, resource: string, principalArn: string, ctx: RequestContext): StatementHit | null {
  let pattern = '';
  let field: 'Action' | 'NotAction' = 'Action';
  if (st.action) {
    const p = st.action.find((a) => actionMatches(a, action));
    if (p === undefined) return null;
    pattern = p;
  } else if (st.notAction) {
    if (st.notAction.some((a) => actionMatches(a, action))) return null;
    pattern = `NotAction [${st.notAction.join(', ')}]`;
    field = 'NotAction';
  }
  const expand = (r: string) => expandVars(r, policy.version, principalArn, ctx);
  if (st.resource) {
    if (!st.resource.some((r) => resourceMatches(expand(r), resource))) return null;
  } else if (st.notResource) {
    if (st.notResource.some((r) => resourceMatches(expand(r), resource))) return null;
  }
  if ((layer === 'resource' || layer === 'rcp') && !principalMatches(st, principalArn)) return null;
  const cond = conditionOutcome(st, policy.version, principalArn, ctx);
  if (cond.kind === 'nomatch') return null;
  return { layer, statement: st, pattern, field, outcome: cond.kind === 'match' ? 'match' : 'indeterminate', operator: cond.kind === 'indeterminate' ? cond.operator : undefined };
}

function hitsFor(layer: LayerId, policy: ParsedPolicy, effect: 'Allow' | 'Deny', action: string, resource: string, principalArn: string, ctx: RequestContext): StatementHit[] {
  const out: StatementHit[] = [];
  for (const st of policy.statements) {
    if (st.effect !== effect) continue;
    const h = matchStatement(layer, policy, st, action, resource, principalArn, ctx);
    if (h) out.push(h);
  }
  return out;
}

export function accountOf(arn: string): string | null {
  const parts = arn.split(':');
  if (parts.length < 6 || parts[0] !== 'arn') return null;
  return /^\d{12}$/.test(parts[4]) ? parts[4] : null;
}

/* ------------------------------------------------------------------ */
/* Guardrails                                                           */
/* ------------------------------------------------------------------ */

export type RuleId = 'SOD-001' | 'SOD-002' | 'SOD-003' | 'SOD-004' | 'SOD-005' | 'SOD-006';

export interface GuardrailHit {
  rule: RuleId;
  title: string;
  detail: string;
  provenance: Provenance | null;
}

export interface Provenance {
  layer: LayerId;
  policy: string;
  sid: string;
  index: number;
  field: string;
  pattern: string;
  /** True when the statement could not be parsed and the pattern was found by a raw text scan. */
  raw?: boolean;
}

export const RULE_TITLE: Record<RuleId, string> = {
  'SOD-001': 'No wildcard or escalation grants',
  'SOD-002': 'Just-in-time grants last more than 0 and at most 4 hours',
  'SOD-003': 'No self approval and no toxic pair',
  'SOD-004': 'Terminated or suspended principals receive nothing',
  'SOD-005': 'No cross-tenant token reuse',
  'SOD-006': 'Evidence older than 90 days cannot back a grant',
};

const WILDCARD_ACTION = /^(\*|\*:\*|action:\*|[a-z0-9-]+:\*)$/i;
const RAW_WILDCARD = /(\bAction\s*:\s*\*)|("(?:Not)?Action"\s*:\s*\[?\s*"(?:\*|\*:\*|Action:\*|iam:\*|s3:\*|admin:\*)")|(\*:\*)/i;
const ESCALATION_PAIR: [string, string] = ['iam:PassRole', 'lambda:CreateFunction'];
export const TOXIC_ACTION_PAIRS: Array<[string, string]> = [
  ['iam:CreateUser', 'iam:AttachUserPolicy'],
  ['iam:CreatePolicy', 'iam:AttachRolePolicy'],
  ['cloudtrail:StopLogging', 'cloudtrail:DeleteTrail'],
];
export const EVIDENCE_TTL_DAYS = 90;

/** Layers whose Allow statements grant permissions to the principal (ceilings like SCPs are excluded). */
const GRANTING_LAYERS: LayerId[] = ['identity', 'session', 'resource'];

function grantsAction(policy: ParsedPolicy, action: string): Statement | undefined {
  return policy.statements.find((s) => s.effect === 'Allow' && (s.action?.some((a) => actionMatches(a, action)) ?? false));
}

function wildcardProvenance(policies: ParsedPolicy[]): Provenance | null {
  for (const p of policies) {
    if (!GRANTING_LAYERS.includes(p.layer)) continue;
    for (const st of p.statements) {
      if (st.effect !== 'Allow') continue;
      const w = st.action?.find((a) => WILDCARD_ACTION.test(a.trim()));
      if (w) return { layer: p.layer, policy: LAYER_FILE[p.layer], sid: st.sid, index: st.index, field: 'Action', pattern: w };
      if (st.notAction) return { layer: p.layer, policy: LAYER_FILE[p.layer], sid: st.sid, index: st.index, field: 'NotAction', pattern: `NotAction [${st.notAction.join(', ')}]` };
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Evaluation                                                           */
/* ------------------------------------------------------------------ */

export interface StepTrace {
  step: number;
  label: string;
  state: 'pass' | 'deny' | 'skip' | 'indeterminate' | 'allow';
  note: string;
}

export interface Synthesis {
  actions: string[];
  resource: string;
  policyJson: string;
  diff: Array<{ sign: '-' | '+' | ' '; text: string }>;
  cli: string;
  terraform: string;
  notBefore: string;
  notAfter: string;
}

export interface EvaluationResult {
  verdict: Verdict;
  /** The pure AWS result before the AegisJIT guardrail overlay. */
  awsVerdict: Verdict;
  decidedAtStep: number;
  headline: string;
  trace: StepTrace[];
  winning: Provenance | null;
  guardrails: GuardrailHit[];
  diagnostics: Diagnostic[];
  synthesis: Synthesis | null;
  indeterminateOperator?: string;
}

export const STEP_LABELS = [
  'Explicit Deny in any layer',
  'Resource control policy allows',
  'Service control policy allows',
  'Same-account resource policy Allow',
  'Identity policy Allow',
  'Permissions boundary intersection',
  'Session policy intersection',
  'Allow',
];

export function parseContext(text: string): { ctx: RequestContext; error?: string } {
  const values: Record<string, string[]> = {};
  if (!text.trim()) return { ctx: { values } };
  if (text.length > MAX_POLICY_CHARS) return { ctx: { values }, error: 'Context JSON is too large.' };
  try {
    const obj: unknown = JSON.parse(text);
    if (!isObj(obj)) return { ctx: { values }, error: 'Context must be a JSON object of condition keys, for example {"aws:SourceIp": "10.0.0.5"}.' };
    for (const [k, v] of Object.entries(obj)) {
      if (Array.isArray(v)) values[k] = v.map((x) => String(x));
      else if (v !== null && v !== undefined) values[k] = [String(v)];
    }
    return { ctx: { values } };
  } catch (e) {
    return { ctx: { values }, error: `Context is not valid JSON: ${(e as Error).message}` };
  }
}

function provenanceOf(h: StatementHit): Provenance {
  return { layer: h.layer, policy: LAYER_FILE[h.layer], sid: h.statement.sid, index: h.statement.index, field: h.field, pattern: h.pattern };
}

const LEAST_PRIVILEGE_FLOOR: Record<string, string[]> = {
  s3: ['s3:GetObject'],
  iam: ['iam:GetRole'],
  ec2: ['ec2:DescribeInstances'],
  lambda: ['lambda:GetFunction'],
  logs: ['logs:FilterLogEvents'],
  kms: ['kms:DescribeKey'],
  dynamodb: ['dynamodb:GetItem'],
};

function isWildcardResourceValue(r: string): boolean {
  const t = r.trim();
  return !t || t === '*' || t.endsWith(':*') || /^arn:aws:[^:]*:[^:]*:[^:]*:\*$/.test(t);
}

function addHours(iso: string, h: number): string {
  return new Date(new Date(iso).getTime() + h * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function synthesize(tuple: TestTuple, removed: string): Synthesis {
  const act = tuple.action.trim();
  const specific = act && !act.includes('*') && /^[a-z0-9-]+:[A-Za-z0-9]+$/i.test(act);
  const actions: string[] = ['sts:GetCallerIdentity'];
  if (specific) actions.push(act);
  else {
    const svc = /^([a-z0-9-]+):/i.exec(removed)?.[1]?.toLowerCase();
    for (const a of (svc && LEAST_PRIVILEGE_FLOOR[svc]) || []) actions.push(a);
  }
  const uniq = Array.from(new Set(actions));
  const resource = isWildcardResourceValue(tuple.resource) ? 'arn:aws:s3:::REPLACE_WITH_NAMED_RESOURCE' : tuple.resource.trim();
  const notBefore = SEED_AS_OF;
  const notAfter = addHours(SEED_AS_OF, 1);
  const policy = {
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'AegisJitScoped1h',
        Effect: 'Allow',
        Action: uniq.length === 1 ? uniq[0] : uniq,
        Resource: resource,
        Condition: {
          DateGreaterThan: { 'aws:CurrentTime': notBefore },
          DateLessThan: { 'aws:CurrentTime': notAfter },
        },
      },
    ],
  };
  const policyJson = JSON.stringify(policy, null, 2);
  const diff: Synthesis['diff'] = [
    { sign: '-', text: `"Action": ${JSON.stringify(removed)}` },
    ...uniq.map((a) => ({ sign: '+' as const, text: `"Action": ${JSON.stringify(a)}` })),
    { sign: '-', text: '"Resource": "*"' },
    { sign: '+', text: `"Resource": ${JSON.stringify(resource)}` },
    { sign: '+', text: `"Condition": aws:CurrentTime ${notBefore} to ${notAfter} (1h)` },
  ];
  const roleName = /:role\/(?:.*\/)?([^/]+)$/.exec(tuple.principalArn)?.[1] ?? 'REPLACE_WITH_ROLE';
  const compact = JSON.stringify(policy);
  const cli = [
    `aws iam put-role-policy \\`,
    `  --role-name ${roleName} \\`,
    `  --policy-name aegisjit-scoped-1h \\`,
    `  --policy-document '${compact}'`,
    `aws iam delete-role-policy --role-name ${roleName} --policy-name aegisjit-wildcard   # remove the wildcard grant`,
  ].join('\n');
  const tfActions = uniq.map((a) => `"${a}"`).join(', ');
  const terraform = [
    `resource "aws_iam_role_policy" "aegisjit_scoped_1h" {`,
    `  name = "aegisjit-scoped-1h"`,
    `  role = "${roleName}"`,
    `  policy = jsonencode({`,
    `    Version = "2012-10-17"`,
    `    Statement = [{`,
    `      Sid      = "AegisJitScoped1h"`,
    `      Effect   = "Allow"`,
    `      Action   = [${tfActions}]`,
    `      Resource = "${resource}"`,
    `      Condition = {`,
    `        DateGreaterThan = { "aws:CurrentTime" = "${notBefore}" }`,
    `        DateLessThan    = { "aws:CurrentTime" = "${notAfter}" }`,
    `      }`,
    `    }]`,
    `  })`,
    `}`,
  ].join('\n');
  return { actions: uniq, resource, policyJson, diff, cli, terraform, notBefore, notAfter };
}

export function evaluateWorkbench(wb: IamWorkbench): EvaluationResult {
  const diagnostics: Diagnostic[] = [];
  const policies: ParsedPolicy[] = [];
  const rawWildcards: Provenance[] = [];
  const { tuple } = wb;

  for (const id of LAYER_ORDER) {
    const layer = wb.layers[id];
    if (!layer?.enabled) continue;
    try {
      policies.push(parsePolicy(id, layer.text));
    } catch (e) {
      diagnostics.push({ layer: id, message: (e as Error).message });
      if (GRANTING_LAYERS.includes(id)) {
        const m = RAW_WILDCARD.exec(layer.text.slice(0, MAX_POLICY_CHARS));
        if (m) rawWildcards.push({ layer: id, policy: LAYER_FILE[id], sid: '(unparsed statement)', index: -1, field: 'raw text', pattern: m[0].trim(), raw: true });
      }
    }
  }

  const { ctx, error: ctxError } = parseContext(tuple.contextJson);
  if (ctxError) diagnostics.push({ layer: 'tuple', message: ctxError });
  const action = tuple.action.trim();
  const resource = tuple.resource.trim();
  const principalArn = tuple.principalArn.trim();
  if (!action) diagnostics.push({ layer: 'tuple', message: 'Action is required, for example s3:GetObject.' });
  if (!resource) diagnostics.push({ layer: 'tuple', message: 'Resource is required, for example an S3 object ARN.' });
  if (principalArn && !/^arn:aws:(iam|sts)::\d{12}:/.test(principalArn)) {
    diagnostics.push({ layer: 'tuple', message: 'Principal ARN should look like arn:aws:iam::123456789012:role/name.' });
  }

  /* ---------------- AWS evaluation ---------------- */
  const trace: StepTrace[] = [];
  const byLayer = (id: LayerId) => policies.find((p) => p.layer === id);
  const layerBroken = (id: LayerId) => wb.layers[id]?.enabled && !byLayer(id);
  let awsVerdict: Verdict = 'ALLOW';
  let decidedAtStep = 8;
  let winning: Provenance | null = null;
  let indeterminateOperator: string | undefined;
  const push = (step: number, state: StepTrace['state'], note: string) => trace.push({ step, label: STEP_LABELS[step - 1], state, note });

  const anyBroken = LAYER_ORDER.some(layerBroken);
  if (anyBroken || !action || !resource || ctxError) {
    awsVerdict = 'INDETERMINATE';
    decidedAtStep = 0;
    push(1, 'indeterminate', 'Evaluation halted: fix the diagnostics above. The engine never guesses around a document it cannot read.');
  } else {
    const done = () => awsVerdict !== 'ALLOW' || decidedAtStep !== 8;
    // Step 1: explicit deny
    const denies = policies.flatMap((p) => hitsFor(p.layer, p, 'Deny', action, resource, principalArn, ctx));
    const hardDeny = denies.find((h) => h.outcome === 'match');
    const softDeny = denies.find((h) => h.outcome === 'indeterminate');
    if (hardDeny) {
      awsVerdict = 'EXPLICIT_DENY';
      decidedAtStep = 1;
      winning = provenanceOf(hardDeny);
      push(1, 'deny', `${LAYER_LABEL[hardDeny.layer]} statement ${hardDeny.statement.sid} denies ${action}.`);
    } else if (softDeny) {
      awsVerdict = 'INDETERMINATE';
      decidedAtStep = 1;
      winning = provenanceOf(softDeny);
      indeterminateOperator = softDeny.operator;
      push(1, 'indeterminate', `Deny statement ${softDeny.statement.sid} uses unsupported condition operator ${softDeny.operator}; whether it applies cannot be decided in the browser.`);
    } else {
      push(1, 'pass', `No Deny statement matches across ${policies.length} enabled layer${policies.length === 1 ? '' : 's'}.`);
    }

    const ceiling = (step: number, id: LayerId) => {
      if (done()) return;
      const p = byLayer(id);
      if (!p) return push(step, 'skip', `${LAYER_LABEL[id]} not enabled.`);
      const allows = hitsFor(id, p, 'Allow', action, resource, principalArn, ctx);
      const ok = allows.find((h) => h.outcome === 'match');
      const maybe = allows.find((h) => h.outcome === 'indeterminate');
      if (ok) return push(step, 'pass', `${ok.statement.sid} allows (${ok.pattern}).`);
      if (maybe) {
        awsVerdict = 'INDETERMINATE';
        decidedAtStep = step;
        indeterminateOperator = maybe.operator;
        winning = provenanceOf(maybe);
        return push(step, 'indeterminate', `${maybe.statement.sid} depends on unsupported operator ${maybe.operator}.`);
      }
      awsVerdict = 'IMPLICIT_DENY';
      decidedAtStep = step;
      push(step, 'deny', `No ${LAYER_LABEL[id]} statement allows ${action}.`);
    };
    ceiling(2, 'rcp');
    ceiling(3, 'scp');

    let resourceAllow: StatementHit | undefined;
    if (!done()) {
      const p = byLayer('resource');
      if (!p) push(4, 'skip', 'Resource policy not enabled.');
      else {
        const sameAccount = !accountOf(resource) || accountOf(resource) === accountOf(principalArn);
        const allows = hitsFor('resource', p, 'Allow', action, resource, principalArn, ctx);
        resourceAllow = sameAccount ? allows.find((h) => h.outcome === 'match') : undefined;
        push(4, resourceAllow ? 'pass' : 'skip', resourceAllow ? `${resourceAllow.statement.sid} grants this principal in the same account.` : 'No same-account resource policy grant for this principal.');
      }
    }

    let identityAllow: StatementHit | undefined;
    if (!done()) {
      const p = byLayer('identity');
      const allows = p ? hitsFor('identity', p, 'Allow', action, resource, principalArn, ctx) : [];
      identityAllow = allows.find((h) => h.outcome === 'match');
      const maybe = allows.find((h) => h.outcome === 'indeterminate');
      if (identityAllow) push(5, 'pass', `${identityAllow.statement.sid} allows via ${identityAllow.pattern}.`);
      else if (resourceAllow) push(5, 'pass', 'No identity Allow, but the same-account resource policy grant is a union.');
      else if (maybe) {
        awsVerdict = 'INDETERMINATE';
        decidedAtStep = 5;
        indeterminateOperator = maybe.operator;
        winning = provenanceOf(maybe);
        push(5, 'indeterminate', `${maybe.statement.sid} depends on unsupported operator ${maybe.operator}.`);
      } else {
        awsVerdict = 'IMPLICIT_DENY';
        decidedAtStep = 5;
        push(5, 'deny', `No identity or resource policy statement allows ${action} on ${resource}.`);
      }
      if (!done()) winning = provenanceOf(identityAllow ?? resourceAllow!);
    }

    const intersect = (step: number, id: LayerId) => {
      if (done()) return;
      const p = byLayer(id);
      if (!p) return push(step, 'skip', `${LAYER_LABEL[id]} not enabled.`);
      const allows = hitsFor(id, p, 'Allow', action, resource, principalArn, ctx);
      const ok = allows.find((h) => h.outcome === 'match');
      const maybe = allows.find((h) => h.outcome === 'indeterminate');
      if (ok) return push(step, 'pass', `${ok.statement.sid} also allows (${ok.pattern}).`);
      if (maybe) {
        awsVerdict = 'INDETERMINATE';
        decidedAtStep = step;
        indeterminateOperator = maybe.operator;
        winning = provenanceOf(maybe);
        return push(step, 'indeterminate', `${maybe.statement.sid} depends on unsupported operator ${maybe.operator}.`);
      }
      awsVerdict = 'IMPLICIT_DENY';
      decidedAtStep = step;
      winning = null;
      push(step, 'deny', `${LAYER_LABEL[id]} does not allow ${action}; the effective permission is the intersection.`);
    };
    intersect(6, 'boundary');
    intersect(7, 'session');
    if (!done()) push(8, 'allow', 'Every applicable layer allows the request.');
  }

  /* ---------------- Guardrail overlay ---------------- */
  const guardrails: GuardrailHit[] = [];
  const wildcard = rawWildcards[0] ?? wildcardProvenance(policies);
  if (wildcard) {
    guardrails.push({
      rule: 'SOD-001',
      title: RULE_TITLE['SOD-001'],
      detail: wildcard.raw
        ? `Unparseable ${LAYER_LABEL[wildcard.layer].toLowerCase()} contains the raw token ${wildcard.pattern}; the engine fails closed.`
        : `${LAYER_LABEL[wildcard.layer]} statement ${wildcard.sid} grants ${wildcard.pattern}, a wildcard that is never eligible for standing or JIT access.`,
      provenance: wildcard,
    });
  } else if (action && WILDCARD_ACTION.test(action)) {
    guardrails.push({ rule: 'SOD-001', title: RULE_TITLE['SOD-001'], detail: `The requested action ${action} is itself a wildcard.`, provenance: null });
  } else {
    const identity = byLayer('identity');
    if (identity) {
      const pass = grantsAction(identity, ESCALATION_PAIR[0]);
      const create = grantsAction(identity, ESCALATION_PAIR[1]);
      if (pass && create) {
        guardrails.push({
          rule: 'SOD-001',
          title: RULE_TITLE['SOD-001'],
          detail: `Identity policy grants both iam:PassRole (${pass.sid}) and lambda:CreateFunction (${create.sid}); together they let the principal run code as any passable role.`,
          provenance: { layer: 'identity', policy: LAYER_FILE.identity, sid: pass.sid, index: pass.index, field: 'Action', pattern: 'iam:PassRole + lambda:CreateFunction' },
        });
      }
    }
  }

  const hoursRaw = tuple.durationHours.trim();
  const hours = hoursRaw === '' ? NaN : Number(hoursRaw);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 4) {
    guardrails.push({
      rule: 'SOD-002',
      title: RULE_TITLE['SOD-002'],
      detail: Number.isFinite(hours) ? `Requested ${hours}h is outside the (0, 4] hour window.` : `Duration "${hoursRaw.slice(0, 40)}" is not a finite number of hours.`,
      provenance: null,
    });
  }

  const approver = tuple.approverId.trim().toLowerCase();
  const principalName = (usernameFrom(principalArn, ctx) ?? '').toLowerCase();
  if (approver && (approver === principalName || approver === principalArn.toLowerCase())) {
    guardrails.push({ rule: 'SOD-003', title: RULE_TITLE['SOD-003'], detail: `Approver ${tuple.approverId.trim()} is the requesting principal; self approval is refused.`, provenance: null });
  } else {
    const identity = byLayer('identity');
    if (identity) {
      for (const [a, b] of TOXIC_ACTION_PAIRS) {
        const sa = grantsAction(identity, a);
        const sb = grantsAction(identity, b);
        if (sa && sb && !wildcard) {
          guardrails.push({
            rule: 'SOD-003',
            title: RULE_TITLE['SOD-003'],
            detail: `Identity policy grants the toxic pair ${a} (${sa.sid}) and ${b} (${sb.sid}).`,
            provenance: { layer: 'identity', policy: LAYER_FILE.identity, sid: sa.sid, index: sa.index, field: 'Action', pattern: `${a} x ${b}` },
          });
          break;
        }
      }
    }
  }

  if (tuple.principalStatus !== 'active') {
    guardrails.push({ rule: 'SOD-004', title: RULE_TITLE['SOD-004'], detail: `Principal status is ${tuple.principalStatus}; no access is granted.`, provenance: null });
  }

  const pAcct = accountOf(principalArn);
  const rAcct = accountOf(resource);
  const tokenTenant = ctx.values['aegis:TokenTenant']?.[0];
  const targetTenant = ctx.values['aegis:TargetTenant']?.[0];
  if ((pAcct && rAcct && pAcct !== rAcct) || (tokenTenant && targetTenant && tokenTenant !== targetTenant)) {
    guardrails.push({
      rule: 'SOD-005',
      title: RULE_TITLE['SOD-005'],
      detail: tokenTenant && targetTenant && tokenTenant !== targetTenant ? `Token tenant ${tokenTenant} does not match target tenant ${targetTenant}.` : `Principal account ${pAcct} does not own resource account ${rAcct}.`,
      provenance: null,
    });
  }

  const collected = ctx.values['aegis:EvidenceCollectedAt']?.[0];
  if (collected) {
    const t = Date.parse(collected);
    const age = Number.isFinite(t) ? (Date.parse(SEED_AS_OF) - t) / 86_400_000 : NaN;
    if (!Number.isFinite(age) || age > EVIDENCE_TTL_DAYS) {
      guardrails.push({
        rule: 'SOD-006',
        title: RULE_TITLE['SOD-006'],
        detail: Number.isFinite(age) ? `Evidence collected ${Math.floor(age)} days before ${SEED_AS_OF.slice(0, 10)} exceeds the ${EVIDENCE_TTL_DAYS} day window.` : `Evidence timestamp "${collected.slice(0, 40)}" is not a valid date.`,
        provenance: null,
      });
    }
  }

  let verdict: Verdict = awsVerdict;
  let finalWinning = winning;
  if (guardrails.length) {
    verdict = 'EXPLICIT_DENY';
    finalWinning = guardrails.find((g) => g.provenance)?.provenance ?? winning;
  }

  const sod1 = guardrails.find((g) => g.rule === 'SOD-001');
  const synthesis = sod1 ? synthesize(tuple, sod1.provenance?.pattern.replace(/^NotAction \[(.*)\]$/, '$1') ?? action) : null;

  const headline = guardrails.length
    ? `Refused by ${guardrails.map((g) => g.rule).join(', ')}. ${guardrails[0].detail}`
    : verdict === 'ALLOW'
      ? `${action} on ${resource} is permitted by every enabled layer.`
      : verdict === 'EXPLICIT_DENY'
        ? `Denied at step 1. ${trace[0]?.note ?? ''}`
        : verdict === 'IMPLICIT_DENY'
          ? `Denied by default at step ${decidedAtStep}. ${trace.find((t) => t.state === 'deny')?.note ?? 'No statement allows the request.'}`
          : indeterminateOperator
            ? `Condition operator ${indeterminateOperator} is outside the supported subset, so the engine refuses to guess.`
            : 'The inputs could not be evaluated. See the diagnostics.';

  return { verdict, awsVerdict, decidedAtStep, headline, trace, winning: finalWinning, guardrails, diagnostics, synthesis, indeterminateOperator };
}

/** Locate the statement block of a provenance inside the pretty-printed source for <mark> rendering. */
export function statementSource(wb: IamWorkbench, p: Provenance | null): { before: string; match: string; after: string; statement: string } | null {
  if (!p) return null;
  const text = wb.layers[p.layer]?.text ?? '';
  if (p.raw || p.index < 0) {
    const i = text.indexOf(p.pattern);
    if (i < 0) return null;
    const start = Math.max(0, text.lastIndexOf('\n', i - 1) + 1);
    const endNl = text.indexOf('\n', i + p.pattern.length);
    const end = endNl < 0 ? text.length : endNl;
    const line = text.slice(start, end);
    const off = i - start;
    return { before: line.slice(0, off), match: line.slice(off, off + p.pattern.length), after: line.slice(off + p.pattern.length), statement: line };
  }
  try {
    const doc = JSON.parse(text) as { Statement: unknown };
    const list = Array.isArray(doc.Statement) ? doc.Statement : [doc.Statement];
    const st = JSON.stringify(list[p.index], null, 2);
    const needle = p.field === 'NotAction' ? '"NotAction"' : JSON.stringify(p.pattern.split(' + ')[0].split(' x ')[0]);
    const i = st.indexOf(needle);
    if (i < 0) return { before: st, match: '', after: '', statement: st };
    return { before: st.slice(0, i), match: st.slice(i, i + needle.length), after: st.slice(i + needle.length), statement: st };
  } catch {
    return null;
  }
}
