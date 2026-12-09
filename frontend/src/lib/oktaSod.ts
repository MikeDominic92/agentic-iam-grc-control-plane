/**
 * Okta group-rule and toxic-pair separation-of-duties evaluator.
 *
 * Input 1 is an Okta-shaped directory document: users with direct group memberships (and optional
 * cloud actions), plus group rules whose `conditions.people.groups.include/exclude` decide which
 * users the rule's `actions.assignUserToGroups.groupIds` apply to. Rules run in one pass, the way
 * Okta group rules do not chain off groups another rule assigned.
 *
 * Input 2 is a toxic-pair table `[{ id, a, b, severity }]`. Effective entitlements are computed per
 * user once, then every pair is tested with two set lookups, so the matrix costs O(users * pairs).
 */

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export interface ToxicPair {
  id: string;
  a: string;
  b: string;
  severity: Severity;
}

export interface OktaUser {
  id: string;
  login: string;
  groups: string[];
  actions: string[];
}

export interface OktaRule {
  id: string;
  name: string;
  include: string[];
  exclude: string[];
  assign: string[];
  status: 'ACTIVE' | 'INACTIVE';
}

export interface EffectiveUser {
  user: OktaUser;
  entitlements: Set<string>;
  /** entitlement (lowercased) -> where it came from */
  sources: Map<string, string>;
}

export type CellState = 'violation' | 'partial' | 'clear';

export interface HeatCell {
  pair: ToxicPair;
  state: CellState;
  via: string[];
}

export interface HeatRow {
  user: OktaUser;
  cells: HeatCell[];
  violations: number;
}

export interface SodResult {
  rows: HeatRow[];
  pairs: ToxicPair[];
  violations: number;
  users: number;
  errors: string[];
}

export const SEED_OKTA = JSON.stringify(
  {
    users: [
      { id: '00u-ortiz', login: 'dana.ortiz@northstar-iam.example', groups: ['grp:Finance-All', 'grp:Finance-Leads', 'grp:AP-Create'] },
      { id: '00u-okafor', login: 'jordan.okafor@northstar-iam.example', groups: ['grp:Finance-All', 'grp:Finance-Leads'] },
      { id: '00u-lin', login: 'avery.lin@northstar-iam.example', groups: ['grp:Security'] },
      { id: '00u-mendes', login: 'rui.mendes@northstar-iam.example', groups: ['grp:Engineering', 'grp:Prod-Deploy'] },
      { id: '00u-haddad', login: 'leila.haddad@northstar-iam.example', groups: ['grp:Engineering', 'grp:Release-Captains'] },
      { id: '00u-novak', login: 'petra.novak@northstar-iam.example', groups: ['grp:People-Ops', 'grp:Payroll-Write'] },
      { id: '00u-brennan', login: 'cass.brennan@northstar-iam.example', groups: ['grp:People-Ops', 'grp:HR-Approve', 'grp:Contractors'] },
      { id: '00u-iyer', login: 'nikhil.iyer@northstar-iam.example', groups: ['grp:Platform'], actions: ['iam:CreateUser', 'iam:AttachUserPolicy'] },
      { id: '00u-sato', login: 'mika.sato@northstar-iam.example', groups: ['grp:Platform'], actions: ['iam:CreateUser'] },
      { id: '00u-prov-agent', login: 'provisioning-agent@aegis-agent.invalid', groups: ['grp:Agents', 'grp:Prod-Deploy'] },
    ],
    rules: [
      {
        id: '0pr-ap-approvers',
        name: 'Finance leads approve AP',
        status: 'ACTIVE',
        conditions: { people: { groups: { include: ['grp:Finance-Leads'], exclude: ['grp:Contractors'] } } },
        actions: { assignUserToGroups: { groupIds: ['grp:AP-Approve'] } },
      },
      {
        id: '0pr-release-signoff',
        name: 'Release captains sign audit',
        status: 'ACTIVE',
        conditions: { people: { groups: { include: ['grp:Release-Captains', 'grp:Prod-Deploy'], exclude: ['grp:Agents'] } } },
        actions: { assignUserToGroups: { groupIds: ['grp:Audit-Signoff'] } },
      },
      {
        id: '0pr-payroll-review',
        name: 'People Ops payroll review',
        status: 'ACTIVE',
        conditions: { people: { groups: { include: ['grp:People-Ops'], exclude: ['grp:Contractors'] } } },
        actions: { assignUserToGroups: { groupIds: ['grp:HR-Approve'] } },
      },
    ],
  },
  null,
  2,
);

export const SEED_PAIRS = JSON.stringify(
  [
    { id: 'SOD-AP', a: 'grp:AP-Create', b: 'grp:AP-Approve', severity: 'critical' },
    { id: 'SOD-IAM', a: 'iam:CreateUser', b: 'iam:AttachUserPolicy', severity: 'high' },
    { id: 'SOD-REL', a: 'grp:Prod-Deploy', b: 'grp:Audit-Signoff', severity: 'high' },
    { id: 'SOD-PAY', a: 'grp:Payroll-Write', b: 'grp:HR-Approve', severity: 'critical' },
  ],
  null,
  2,
);

const MAX_CHARS = 50_000;
const MAX_USERS = 500;
const MAX_PAIRS = 100;
const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low'];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function strArray(v: unknown, where: string): string[] {
  if (v === undefined) return [];
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v as string[];
  throw new Error(`${where} must be an array of strings.`);
}

function parseJson(text: string, what: string): unknown {
  if (text.length > MAX_CHARS) throw new Error(`${what} is ${text.length.toLocaleString('en-US')} characters; the limit is ${MAX_CHARS.toLocaleString('en-US')}.`);
  if (!text.trim()) throw new Error(`${what} is empty.`);
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${what} is not valid JSON: ${(e as Error).message}`);
  }
}

export function parseDirectory(text: string): { users: OktaUser[]; rules: OktaRule[] } {
  const doc = parseJson(text, 'Okta directory');
  if (!isObj(doc)) throw new Error('Okta directory must be an object with "users" and "rules".');
  if (!Array.isArray(doc.users)) throw new Error('"users" must be an array.');
  if (doc.users.length > MAX_USERS) throw new Error(`At most ${MAX_USERS} users are evaluated in the browser.`);
  const seen = new Set<string>();
  const users = doc.users.map((u, i) => {
    const where = `users[${i}]`;
    if (!isObj(u)) throw new Error(`${where} must be an object.`);
    if (typeof u.id !== 'string' || !u.id) throw new Error(`${where}.id must be a non-empty string.`);
    if (seen.has(u.id)) throw new Error(`${where}.id "${u.id}" is duplicated.`);
    seen.add(u.id);
    return {
      id: u.id,
      login: typeof u.login === 'string' ? u.login : u.id,
      groups: strArray(u.groups, `${where}.groups`),
      actions: strArray(u.actions, `${where}.actions`),
    };
  });
  const rulesRaw = doc.rules === undefined ? [] : doc.rules;
  if (!Array.isArray(rulesRaw)) throw new Error('"rules" must be an array.');
  const rules = rulesRaw.map((r, i): OktaRule => {
    const where = `rules[${i}]`;
    if (!isObj(r)) throw new Error(`${where} must be an object.`);
    const people = isObj(r.conditions) && isObj(r.conditions.people) ? r.conditions.people : {};
    const groups = isObj(people.groups) ? people.groups : {};
    const assign = isObj(r.actions) && isObj(r.actions.assignUserToGroups) ? r.actions.assignUserToGroups.groupIds : undefined;
    return {
      id: typeof r.id === 'string' ? r.id : `rule-${i + 1}`,
      name: typeof r.name === 'string' ? r.name : `Rule ${i + 1}`,
      include: strArray(groups.include, `${where}.conditions.people.groups.include`),
      exclude: strArray(groups.exclude, `${where}.conditions.people.groups.exclude`),
      assign: strArray(assign, `${where}.actions.assignUserToGroups.groupIds`),
      status: r.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    };
  });
  return { users, rules };
}

export function parsePairs(text: string): ToxicPair[] {
  const doc = parseJson(text, 'Toxic-pair table');
  if (!Array.isArray(doc)) throw new Error('Toxic-pair table must be an array of { id, a, b, severity }.');
  if (doc.length > MAX_PAIRS) throw new Error(`At most ${MAX_PAIRS} pairs are evaluated in the browser.`);
  const ids = new Set<string>();
  return doc.map((p, i) => {
    const where = `pairs[${i}]`;
    if (!isObj(p)) throw new Error(`${where} must be an object.`);
    for (const k of ['id', 'a', 'b'] as const) {
      if (typeof p[k] !== 'string' || !(p[k] as string).trim()) throw new Error(`${where}.${k} must be a non-empty string.`);
    }
    const sev = typeof p.severity === 'string' ? (p.severity.toLowerCase() as Severity) : 'high';
    if (!SEVERITIES.includes(sev)) throw new Error(`${where}.severity must be one of ${SEVERITIES.join(', ')}.`);
    if (ids.has(p.id as string)) throw new Error(`${where}.id "${p.id as string}" is duplicated.`);
    ids.add(p.id as string);
    return { id: p.id as string, a: (p.a as string).trim(), b: (p.b as string).trim(), severity: sev };
  });
}

export function effectiveEntitlements(users: OktaUser[], rules: OktaRule[]): EffectiveUser[] {
  const active = rules.filter((r) => r.status === 'ACTIVE');
  return users.map((user) => {
    const sources = new Map<string, string>();
    const direct = new Set(user.groups.map((g) => g.toLowerCase()));
    for (const g of user.groups) sources.set(g.toLowerCase(), 'direct');
    for (const a of user.actions) sources.set(a.toLowerCase(), 'cloud action');
    for (const rule of active) {
      const included = rule.include.length === 0 || rule.include.some((g) => direct.has(g.toLowerCase()));
      const excluded = rule.exclude.some((g) => direct.has(g.toLowerCase()));
      if (!included || excluded) continue;
      for (const g of rule.assign) if (!sources.has(g.toLowerCase())) sources.set(g.toLowerCase(), `rule ${rule.id}`);
    }
    return { user, entitlements: new Set(sources.keys()), sources };
  });
}

export function evaluateSod(directoryText: string, pairsText: string): SodResult {
  const errors: string[] = [];
  let users: OktaUser[] = [];
  let rules: OktaRule[] = [];
  let pairs: ToxicPair[] = [];
  try {
    ({ users, rules } = parseDirectory(directoryText));
  } catch (e) {
    errors.push((e as Error).message);
  }
  try {
    pairs = parsePairs(pairsText);
  } catch (e) {
    errors.push((e as Error).message);
  }
  if (errors.length) return { rows: [], pairs, violations: 0, users: 0, errors };
  const eff = effectiveEntitlements(users, rules);
  let violations = 0;
  const rows: HeatRow[] = eff.map(({ user, entitlements, sources }) => {
    let rowViolations = 0;
    const cells = pairs.map((pair): HeatCell => {
      const ka = pair.a.toLowerCase();
      const kb = pair.b.toLowerCase();
      const hasA = entitlements.has(ka);
      const hasB = entitlements.has(kb);
      const via = [hasA ? `${pair.a} (${sources.get(ka)})` : '', hasB ? `${pair.b} (${sources.get(kb)})` : ''].filter(Boolean);
      if (hasA && hasB) {
        rowViolations++;
        return { pair, state: 'violation', via };
      }
      return { pair, state: hasA || hasB ? 'partial' : 'clear', via };
    });
    violations += rowViolations;
    return { user, cells, violations: rowViolations };
  });
  return { rows, pairs, violations, users: users.length, errors };
}
