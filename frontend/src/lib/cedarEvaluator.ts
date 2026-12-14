import { MAX_JIT_HOURS, PARTNER_TENANT, PRIMARY_TENANT, SOD_RULES } from '../api/seedData';
import type { IdentityStatus, PrincipalType } from '../api/types';
import { EVIDENCE_TTL_DAYS, RULE_TITLE, TOXIC_ACTION_PAIRS, type GuardrailHit, type RuleId } from './iamEvaluator';
import { isWildcardToken, scopeTokens } from './policy';

export type CedarEffect = 'permit' | 'forbid';

type Scalar = boolean | number | string;
type Context = {
  principalType?: PrincipalType;
  principalStatus?: IdentityStatus;
  durationHours?: number;
  approverId?: string;
  heldScopes?: string[];
  tenant?: string;
  tokenTenant?: string;
  targetTenant?: string;
  evidenceExpired?: boolean;
  evidenceAgeDays?: number;
  [field: string]: Scalar | string[] | undefined;
};

/** Each entity may be an ID or a Cedar entity literal, such as User::"h-12". */
export type CedarRequest = {
  principal: string;
  action: string;
  resource: string;
  context?: Context;
};

export type CedarStatementEval = {
  index: number;
  effect: CedarEffect;
  source: string;
  matched: boolean;
  reason: string;
};

export type CedarEvalResult = {
  verdict: 'ALLOW' | 'DENY';
  matchedForbids: CedarStatementEval[];
  matchedPermits: CedarStatementEval[];
  guardrails: Pick<GuardrailHit, 'rule' | 'title' | 'detail'>[];
  trace: CedarStatementEval[];
  errors: string[];
  plainSummary: string;
};

export type CedarPreset = {
  id: string;
  label: string;
  request: CedarRequest;
};

export const SEED_CEDAR_POLICIES = `permit (
  principal,
  action in [Action::"s3:GetObject", Action::"s3:ListBucket"],
  resource == Bucket::"billing-exports-prod"
) when { context.durationHours > 0 && context.durationHours <= ${MAX_JIT_HOURS} };

forbid (principal, action, resource)
  when { context.principalType == "ai_agent" }
  unless { action in [Action::"s3:GetObject", Action::"s3:ListBucket", Action::"sts:GetCallerIdentity"] };

forbid (principal, action, resource)
  when { context.durationHours <= 0 || context.durationHours > ${MAX_JIT_HOURS} };

forbid (principal, action, resource)
  when { principal == context.approverId };

forbid (principal, action, resource)
  when { context.principalStatus in ["terminated", "suspended"] };

forbid (principal, action, resource)
  when { context.tenant != context.targetTenant };

forbid (principal, action, resource)
  when { context.evidenceExpired };`;

const reader = 'User::"h-12"';
const read = 's3:GetObject';
function billingRequest(context: Context, principal = reader, action = read): CedarRequest {
  return {
    principal, action, resource: 'Bucket::"billing-exports-prod"',
    context: {
      principalType: 'human', principalStatus: 'active', durationHours: 2, approverId: 'h-01',
      tenant: PRIMARY_TENANT, targetTenant: PRIMARY_TENANT, evidenceExpired: false, ...context,
    },
  };
}

export const CEDAR_PRESETS: CedarPreset[] = [
  { id: 's3-read', label: 'Read S3 billing exports for 2h', request: billingRequest({}) },
  {
    id: 'agent-wildcard', label: 'Provisioning agent requests *:*',
    request: billingRequest({ principalType: 'ai_agent' }, 'Agent::"ag-02"', '*:*'),
  },
  { id: 'duration', label: 'Keep access for 8h', request: billingRequest({ durationHours: 8 }) },
  { id: 'terminated', label: 'Former employee requests access', request: billingRequest({ principalStatus: 'terminated' }, 'User::"h-06"') },
  { id: 'cross-tenant', label: 'Use company access in a partner account', request: billingRequest({ targetTenant: PARTNER_TENANT }) },
  { id: 'self-approval', label: 'Approve your own request', request: billingRequest({ approverId: 'h-12' }) },
  { id: 'expired', label: 'Rely on expired evidence', request: billingRequest({ evidenceExpired: true }) },
];

const MAX_CHARS = 50_000;
const MAX_DEPTH = 64;
// Also catch escaped Cedar strings and encoded IDs before parsing can fail.
const WILDCARD = /[*?＊？]|(?:\\u00|%(?:25)?)(?:2a|3f)/i;
const CONFLICTS = [...TOXIC_ACTION_PAIRS, ...SOD_RULES.map((r) => r.conflicting_scopes)]
  .filter((pair) => pair.length === 2)
  .map(([a, b]) => [a.toLowerCase(), b.toLowerCase()]);

type Entity = { type: string; id: string };
type Field = 'principal' | 'action' | 'resource';
type Entities = Record<Field, Entity>;
type Value = Scalar | Entity;
type Expression = () => Value;

function entity(raw: string): Entity {
  const text = raw.trim();
  const literal = /^([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)::("(?:[^"\\]|\\.)*")$/.exec(text);
  if (!literal) {
    if (/^[A-Za-z_]\w*::/.test(text)) throw new Error('A typed request ID must be in double quotes.');
    return { type: '', id: text };
  }
  try {
    return { type: literal[1], id: JSON.parse(literal[2]) };
  } catch {
    throw new Error('Invalid escape sequence in a request ID.');
  }
}

function equal(left: Value, right: Value): boolean {
  if (typeof left === 'object' && typeof right === 'object') {
    if (left.type && right.type && left.type !== right.type) return false;
    return left.id === right.id;
  }
  if (typeof left === 'object') return left.id === right;
  if (typeof right === 'object') return left === right.id;
  return left === right;
}

function truth(value: Value): boolean {
  if (typeof value !== 'boolean') throw new Error('Expected a true or false condition.');
  return value;
}

function compare(left: Value, op: string, right: Value): boolean {
  if (op === '==') return equal(left, right);
  if (op === '!=') return !equal(left, right);
  if (typeof left !== 'number' || typeof right !== 'number') throw new Error(`Both sides of ${op} must be numbers.`);
  switch (op) {
    case '<': return left < right;
    case '<=': return left <= right;
    case '>': return left > right;
    case '>=': return left >= right;
    default: throw new Error('Unknown comparison.');
  }
}

// Keep offsets for diagnostics and exact statement text. The final alternative consumes any
// unsupported character so malformed input cannot disappear between two valid tokens.
function tokenize(text: string) {
  const pattern = /\s+|\/\/[^\n\r]*|"(?:[^"\\\r\n]|\\.)*"|[a-zA-Z_]\w*|-?\d+(?:\.\d+)?|::|==|!=|<=|>=|&&|\|\||./gs;
  return Array.from(text.matchAll(pattern), (m) => ({ text: m[0], offset: m.index }))
    .filter((t) => !/^\s/.test(t.text) && !t.text.startsWith('//'));
}

/** Parse the complete syntax, then read values only on branches reached by the request. */
function evaluateStatements(text: string, entities: Entities, context: Context, trace: CedarStatementEval[]) {
  const tokens = tokenize(text);
  let pos = 0;
  const peek = () => tokens[pos]?.text;
  const offset = () => tokens[pos]?.offset ?? text.length;
  function accept(token: string): boolean {
    if (peek() !== token) return false;
    pos++;
    return true;
  }
  function fail(message: string, at = offset()): never {
    throw new Error(`Statement ${trace.length + 1} at character ${at + 1}. ${message}`);
  }
  function expect(token: string) {
    if (!accept(token)) fail(`Expected "${token}".`);
  }
  function name(): string {
    if (!/^[a-zA-Z_]\w*$/.test(peek() ?? '')) fail('Expected a name.');
    return tokens[pos++].text;
  }
  function quoted(): string {
    const token = peek();
    if (!token?.startsWith('"')) fail('Expected a quoted ID.');
    try {
      const value = JSON.parse(token);
      pos++;
      return value;
    } catch {
      fail('Invalid quoted string or escape sequence.');
    }
  }

  // Policy heads can only bind a field to a literal ID or a list of IDs.
  // Conditions also allow fields, booleans, numbers and nested expressions.
  function literal(): Expression {
    if (peek()?.startsWith('"')) {
      const value = quoted();
      return () => value;
    }
    if (tokens[pos + 1]?.text !== '::') fail('Expected a quoted ID or an entity such as User::"h-12".');
    let type = name();
    expect('::');
    while (!peek()?.startsWith('"')) {
      type += '::' + name();
      expect('::');
    }
    const value = { type, id: quoted() };
    return () => value;
  }

  function atom(depth: number): Expression {
    if (depth > MAX_DEPTH) fail('Too many nested conditions.');
    if (accept('!')) {
      const operand = atom(depth + 1);
      return () => !truth(operand());
    }
    if (accept('(')) {
      const inside = expression(depth + 1);
      expect(')');
      return inside;
    }
    if (peek()?.startsWith('"') || tokens[pos + 1]?.text === '::') return literal();
    if (/^-?\d/.test(peek() ?? '')) {
      const value = Number(tokens[pos++].text);
      if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) fail('Number is out of range.');
      return () => value;
    }
    if (accept('true')) return () => true;
    if (accept('false')) return () => false;

    const at = offset();
    const key = name();
    let field: string;
    if (key === 'principal' || key === 'action' || key === 'resource') {
      const value = entities[key];
      if (!accept('.')) return () => value;
      const attr = name();
      if (attr === 'id') return () => value.id;
      if (key === 'principal' && attr === 'status') field = 'principalStatus';
      else if (key === 'principal' && attr === 'type') field = 'principalType';
      else if (key === 'principal' && attr === 'tenant') field = 'tenant';
      else if (key === 'resource' && attr === 'tenant') field = 'targetTenant';
      else fail(`Unknown attribute ${key}.${attr}.`, at);
    } else if (key === 'context') {
      expect('.');
      field = name();
    } else {
      fail('Expected a value, entity or context field.', at);
    }
    return () => {
      const value = Object.hasOwn(context, field) ? context[field] : undefined;
      if (value === undefined) fail(`Missing context.${field}.`, at);
      if (Array.isArray(value)) fail(`Expected a single value for context.${field}.`, at);
      return value;
    };
  }

  function comparison(left: Expression, operand: () => Expression): Expression {
    if (accept('in')) {
      expect('[');
      const choices: Expression[] = [];
      if (!accept(']')) {
        do {
          choices.push(operand());
        } while (accept(','));
        expect(']');
      }
      return () => {
        const value = left();
        return choices.some((item) => equal(value, item()));
      };
    }
    const op = peek();
    if (!['==', '!=', '>=', '>', '<=', '<'].includes(op)) return left;
    pos++;
    const right = operand();
    return () => compare(left(), op, right());
  }

  function conjunction(depth: number): Expression {
    const operand = () => atom(depth);
    const parts = [comparison(operand(), operand)];
    while (accept('&&')) parts.push(comparison(operand(), operand));
    return parts.length === 1 ? parts[0] : () => parts.every((part) => truth(part()));
  }

  function expression(depth: number): Expression {
    const parts = [conjunction(depth)];
    while (accept('||')) parts.push(conjunction(depth));
    return parts.length === 1 ? parts[0] : () => parts.some((part) => truth(part()));
  }

  function head(field: Field): Expression {
    expect(field);
    if (peek() === ',' || peek() === ')') return () => true;
    if (!['==', '!=', 'in'].includes(peek())) fail(`Invalid restriction on ${field}.`);
    return comparison(() => entities[field], literal);
  }

  if (!tokens.length) fail('Add at least one permit or forbid statement.');
  while (pos < tokens.length) {
    const start = offset();
    const effect = peek();
    if (effect !== 'permit' && effect !== 'forbid') fail('Expected permit or forbid.');
    pos++;
    expect('(');
    const principal = head('principal');
    expect(',');
    const action = head('action');
    expect(',');
    const resource = head('resource');
    expect(')');
    const conditions: { kind: string; test: Expression }[] = [];
    while (peek() === 'when' || peek() === 'unless') {
      const kind = tokens[pos++].text;
      expect('{');
      conditions.push({ kind, test: expression(0) });
      expect('}');
    }
    expect(';');

    let reason = '';
    if (!principal()) reason = 'The requester did not match.';
    else if (!action()) reason = 'The action did not match.';
    else if (!resource()) reason = 'The resource did not match.';
    else {
      for (const { kind, test } of conditions) {
        if (truth(test()) !== (kind === 'when')) {
          reason = kind === 'when' ? 'The required condition was false.' : 'An exception applied.';
          break;
        }
      }
    }
    trace.push({
      index: trace.length, effect, source: text.slice(start, tokens[pos - 1].offset + 1),
      matched: !reason, reason: reason || 'The request and all conditions matched.',
    });
  }
}

function checkRules(entities: Entities, context: Context, deny: (rule: RuleId, detail: string) => void) {
  const held = (context.heldScopes ?? []).flatMap((s) => scopeTokens(entity(s).id));
  const actions = [...scopeTokens(entities.action.id), ...held];
  const scopes = new Set(actions.map((s) => s.toLowerCase()));
  if (actions.some((s) => isWildcardToken(s) || WILDCARD.test(s))) {
    deny('SOD-001', 'Name each action instead of requesting full access.');
  } else if (scopes.has('iam:passrole') && scopes.has('lambda:createfunction')) {
    deny('SOD-001', 'This combination lets the requester run code with another role’s permissions.');
  }

  const hours = context.durationHours;
  if (hours !== undefined && (!Number.isFinite(hours) || hours <= 0 || hours > MAX_JIT_HOURS)) {
    deny('SOD-002', `Access must last more than zero and at most ${MAX_JIT_HOURS} hours.`);
  }

  const approver = context.approverId && entity(context.approverId);
  if (approver && approver.id.toLowerCase() === entities.principal.id.toLowerCase()) {
    deny('SOD-003', 'Someone else must approve this request.');
  } else if (CONFLICTS.some(([a, b]) => scopes.has(a) && scopes.has(b))) {
    deny('SOD-003', 'These two permissions must be held by different people.');
  }

  if (context.principalStatus !== undefined && context.principalStatus !== 'active') {
    deny('SOD-004', 'This account is no longer active.');
  }
  const tenants = [context.tenant, context.tokenTenant, context.targetTenant].filter((t) => t !== undefined);
  if (new Set(tenants).size > 1) {
    deny('SOD-005', 'This access belongs to a different organization.');
  }
  const age = context.evidenceAgeDays;
  if (context.evidenceExpired || (age !== undefined && (!Number.isFinite(age) || age > EVIDENCE_TTL_DAYS))) {
    deny('SOD-006', 'The supporting evidence has expired.');
  }
}

/** A matching permit is necessary. Any forbid, guardrail or error vetoes the request. */
export function evaluateCedar(policyText: string, req: CedarRequest): CedarEvalResult {
  const trace: CedarStatementEval[] = [];
  const errors: string[] = [];
  const context = req.context ?? {};
  const guardrails: CedarEvalResult['guardrails'] = [];
  function deny(rule: RuleId, detail: string) {
    if (!guardrails.some((hit) => hit.rule === rule)) guardrails.push({ rule, title: RULE_TITLE[rule], detail });
  }

  // A malformed request or policy must never hide a wildcard, even beyond the parsing limit.
  const wildcardAt = policyText.search(WILDCARD);
  if (wildcardAt >= 0) {
    deny('SOD-001', 'The policy uses a wildcard. Name each action and resource.');
    errors.push(`SOD-001 blocks the wildcard at character ${wildcardAt + 1}. Use a specific ID.`);
  } else if ([req.principal, req.action, req.resource].some((s) => WILDCARD.test(s))) {
    deny('SOD-001', 'The request uses a wildcard. Name each action and resource.');
  }
  if (policyText.length > MAX_CHARS) errors.push('The policy exceeds the 50,000 character limit.');
  try {
    const entities = { principal: entity(req.principal), action: entity(req.action), resource: entity(req.resource) };
    checkRules(entities, context, deny);
    if (Object.values(entities).some((e) => !e.id.trim())) {
      errors.push('The request needs a principal, action and resource.');
    } else if (policyText.length <= MAX_CHARS) {
      evaluateStatements(policyText, entities, context, trace);
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'Could not read the policy or request.');
  }

  const matchedForbids = trace.filter((s) => s.matched && s.effect === 'forbid');
  const matchedPermits = trace.filter((s) => s.matched && s.effect === 'permit');
  const allow = !errors.length && !guardrails.length && !matchedForbids.length && matchedPermits.length > 0;
  let plainSummary: string;
  if (guardrails.length) plainSummary = `Access denied. ${guardrails[0].detail}`;
  else if (errors.length) plainSummary = 'Access denied. Fix the policy or request and try again.';
  else if (matchedForbids.length) plainSummary = 'Access denied. A rule blocks this request.';
  else if (!matchedPermits.length) plainSummary = 'Cedar found no matching permit for this request.';
  else plainSummary = 'The policy allows this request. A person still needs to approve it.';
  return {
    verdict: allow ? 'ALLOW' : 'DENY',
    matchedForbids, matchedPermits, guardrails, trace, errors, plainSummary,
  };
}
