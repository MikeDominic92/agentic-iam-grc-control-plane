import { PRIMARY_TENANT } from '../api/seedData';
import type { Entitlement, IdentitiesResponse, IdentityStatus, PrincipalType, SodRule, SourceSystem } from '../api/types';
import { leastPrivilegeActions, scopeTokens } from './policy';

export type GraphNodeKind = 'owner' | 'principal' | 'grant' | 'target';
export type GraphEdgeKind = 'owns' | 'holds' | 'reaches' | 'sod_pair';

type Pair = { ruleId: string; conflict: 'violation' | 'partial' };
type Grant = Pick<Entitlement, 'id' | 'system' | 'permission' | 'resource' | 'privilege' | 'grant_type' | 'is_wildcard'>;

export type BlastNode = {
  id: string;
  kind: GraphNodeKind;
  x: number;
  y: number;
  label: string;
  subtitle: string;
  detail: string;
} & (
  | { kind: 'owner'; identityId: string | null }
  | { kind: 'principal'; identityId: string; principalType: PrincipalType; status: IdentityStatus; riskScore: number }
  | { kind: 'grant'; grant: Grant; wildcard: boolean; simulated: boolean; durationHours?: number }
  | { kind: 'target'; pair?: Pair }
);

export type BlastEdge = {
  id: string;
  kind: GraphEdgeKind;
  from: string;
  to: string;
  label: string;
  pair?: Pair;
};

export type BlastSimulation = {
  /** Distinct reachable zones. Conflict markers do not count as destinations. */
  beforeTargets: number;
  afterTargets: number;
  wildcardRemoved: number;
  riskBefore: number;
  riskAfter: number;
  /** Relative change in the risk score. */
  reductionPct: number;
  plainSummary: string;
};

export type BlastGraphModel = {
  viewBox: '0 0 760 360';
  identityId: string | null;
  hopDepth: 1 | 2;
  simulated: boolean;
  nodes: BlastNode[];
  edges: BlastEdge[];
  simulation: BlastSimulation;
};

const PROD = '210000000001';
const BUCKET_PREFIX = 'arn:aws:s3:::';
const ALL_ACCOUNTS = 'AWS All Accounts (*)';
const PROVIDER_ZONE: Record<Exclude<SourceSystem, 'AWS IAM'>, string> = {
  Okta: 'Okta Corp',
  'Entra ID': 'Entra Tenant',
  Drata: 'Drata Workspace',
};

function accountId(resource: string): string | undefined {
  return /(?:^|[:-])(\d{12})(?=:|$)/.exec(resource)?.[1];
}

function zone({ system, resource }: Grant): string {
  if (system !== 'AWS IAM') return PROVIDER_ZONE[system];
  if (/^(?:aws-account:)?\*$/.test(resource.trim()) || /^arn:[^:]+:[^:]*:[^:]*:\*:/.test(resource)) return ALL_ACCOUNTS;
  const account = accountId(resource);
  if (account) return account === PROD || resource.includes('prod-') ? `AWS Prod ${account}` : `AWS Account ${account}`;
  if (resource.startsWith(BUCKET_PREFIX)) return `AWS S3 ${resource.slice(BUCKET_PREFIX.length).split('/')[0]}`;
  return `AWS ${resource.replace(/^aws-account:/, '')}`;
}

function wildcard(g: Grant): boolean {
  return g.is_wildcard || /[*?]/.test(g.permission) || /[*?]/.test(g.resource);
}

function standingAdmin(g: Grant): boolean {
  return g.privilege === 'admin' && g.grant_type === 'standing';
}

function concreteResource(g: Grant, service: string): string {
  const resource = g.resource.trim();
  if (resource && !/[*?]/.test(resource)) return resource;
  switch (g.system) {
    case 'Okta': return 'okta-org:corp';
    case 'Entra ID': return `tenant:${PRIMARY_TENANT}`;
    case 'Drata': return 'drata-workspace:corp';
    case 'AWS IAM': {
      if (resource.startsWith(BUCKET_PREFIX) || service === 's3') {
        const bucket = /^arn:aws:s3:::([^/*?]+)(?:\/|$)/.exec(resource)?.[1];
        return BUCKET_PREFIX + (bucket ?? 'billing-exports-prod');
      }
      return `arn:aws:iam::${accountId(resource) ?? PROD}:role/ReadOnly`;
    }
  }
}

function scopedGrant(g: Grant): Grant {
  // An IAM role can carry permissions for another service. Prefer the action prefix,
  // and never pass explicit writes from a mixed grant into the read recommendation.
  const tokens = scopeTokens(g.permission);
  const action = tokens.find((t) => /[*?]/.test(t)) ?? tokens[0] ?? '';
  const prefix = /^([a-z0-9-]+)[:.]/i.exec(action)?.[1]?.toLowerCase() ?? '';
  const resource = concreteResource(g, prefix);
  const service = prefix || /^arn:[^:]+:([a-z0-9-]+):/i.exec(resource)?.[1]?.toLowerCase();
  const scope = service && !Object.hasOwn(Object.prototype, service) ? `${service}:*` : '*';
  const reads = leastPrivilegeActions(g.system, g.system === 'AWS IAM' ? resource : '', scope);
  const actions = g.system === 'AWS IAM' ? [...new Set(['sts:GetCallerIdentity', ...reads])] : reads;
  return {
    id: `1h:${g.id}`, system: g.system, resource, permission: actions.join(', '),
    privilege: 'read', grant_type: 'ephemeral', is_wildcard: false,
  };
}

type Destination = { label: string; grants: Grant[]; pair?: Pair; detail: string };

function destinations(grants: Grant[], accounts: Set<string>, rules: SodRule[]) {
  const zones = new Map<string, Destination>();
  const scopes = new Map<string, Set<Grant>>();
  for (const g of grants) {
    const name = zone(g);
    // An unrestricted account grant reaches each known account as well as the open-ended zone.
    for (const label of name === ALL_ACCOUNTS ? [name, ...accounts] : [name]) {
      const target = zones.get(label) ?? { label, grants: [], detail: g.system };
      target.grants.push(g);
      zones.set(label, target);
    }
    for (const token of scopeTokens(g.permission.toLowerCase())) {
      const held = scopes.get(token) ?? new Set<Grant>();
      held.add(g);
      scopes.set(token, held);
    }
  }

  const targets = [...zones.values()];
  let violations = 0;
  for (const rule of rules) {
    if (rule.conflicting_scopes.length !== 2) continue;
    const [a, b] = rule.conflicting_scopes.map((s) => scopes.get(s.trim().toLowerCase()));
    if (!a && !b) continue;
    if (a && b) violations++;
    targets.push({
      label: rule.name,
      detail: rule.conflicting_scopes.join(' + '),
      grants: [...new Set([...(a ?? []), ...(b ?? [])])],
      pair: { ruleId: rule.id, conflict: a && b ? 'violation' : 'partial' },
    });
  }
  return { targets, zoneCount: zones.size, violations };
}

function row(index: number, count: number): number {
  const gap = Math.min(88, 280 / Math.max(1, count - 1));
  return 180 + (index - (count - 1) / 2) * gap;
}

/** The comparison always covers both paths. The options only change which nodes are visible. */
export function buildBlastRadius(
  identities: IdentitiesResponse,
  identityId: string,
  options: { simulate1h?: boolean; hopDepth?: 1 | 2 } = {},
): BlastGraphModel {
  const { simulate1h = false, hopDepth = 2 } = options;
  const who = identities.identities.find((i) => i.id === identityId) ?? identities.identities[0];
  const nodes: BlastNode[] = [];
  const edges: BlastEdge[] = [];
  const model = { viewBox: '0 0 760 360' as const, identityId: who?.id ?? null, hopDepth, simulated: simulate1h, nodes, edges };
  if (!who) {
    return {
      ...model,
      simulation: {
        beforeTargets: 0, afterTargets: 0, wildcardRemoved: 0, riskBefore: 0, riskAfter: 0, reductionPct: 0,
        plainSummary: 'There are no accounts to review.',
      },
    };
  }

  const current = who.entitlements;
  const removed: Entitlement[] = [];
  const kept: Entitlement[] = [];
  for (const grant of current) {
    if (wildcard(grant) || standingAdmin(grant)) removed.push(grant);
    else kept.push(grant);
  }
  // Prefer an AWS grant when consolidating broad access across several providers.
  const source = removed.find((g) => g.system === 'AWS IAM') ?? removed[0];
  const replacement = source && scopedGrant(source);
  const proposed = replacement ? [replacement, ...kept] : current;
  const accounts = new Set<string>();
  if (current.some((g) => zone(g) === ALL_ACCOUNTS)) {
    for (const i of identities.identities) {
      for (const g of i.entitlements) {
        if (g.system === 'AWS IAM' && accountId(g.resource)) accounts.add(zone(g));
      }
    }
    // The concrete destination was also reachable before scoping, even in a single-account view.
    if (replacement) accounts.add(zone(replacement));
  }
  const before = destinations(current, accounts, identities.sod_rules);
  const after = replacement ? destinations(proposed, accounts, identities.sod_rules) : before;

  // Subtract only the changed factors from the supplied score, using the seed engine's weights.
  const wildcardRemoved = removed.filter(wildcard).length;
  const points = 30 * wildcardRemoved + 14 * removed.filter(standingAdmin).length
    + 4 * removed.filter((g) => g.drift_reason).length + 3 * removed.filter((g) => g.privilege === 'write').length
    + 22 * (before.violations - after.violations);
  const riskBefore = who.risk_score;
  const riskAfter = Math.max(0, Math.min(100, riskBefore - points));
  const reach = before.zoneCount === after.zoneCount
    ? ''
    : ` Reachable destinations change from ${before.zoneCount} to ${after.zoneCount}.`;
  const simulation: BlastSimulation = {
    beforeTargets: before.zoneCount, afterTargets: after.zoneCount, wildcardRemoved, riskBefore, riskAfter,
    reductionPct: riskBefore ? Math.round(100 * (riskBefore - riskAfter) / riskBefore) : 0,
    plainSummary: replacement
      ? `Replacing broad access with one hour of read-only access changes the estimated risk score from ${riskBefore} to ${riskAfter}.${reach}`
      : 'There is no broad or permanent admin access to replace. The risk score stays the same.',
  };

  const owner = identities.identities.find((i) =>
    i.principal_type === 'human' && (i.id === who.owner_id || i.email === who.owner_id));
  const ownerId = `owner:${owner?.id ?? who.id}`;
  const principalId = `principal:${who.id}`;
  const riskScore = simulate1h ? riskAfter : riskBefore;
  nodes.push({
    id: ownerId, kind: 'owner', x: 95, y: 180, identityId: owner?.id ?? null,
    label: owner?.display_name ?? (who.owner_id ? 'Owner not found' : 'Self-governed principal'),
    subtitle: owner?.title ?? '', detail: owner?.email ?? who.owner_id ?? who.display_name,
  }, {
    id: principalId, kind: 'principal', x: 280, y: 180, identityId: who.id,
    principalType: who.principal_type, status: who.status, riskScore,
    label: who.display_name, subtitle: `${who.status} · Risk ${riskScore}`, detail: who.email,
  });
  function connect(kind: GraphEdgeKind, from: string, to: string, label: string, pair?: Pair) {
    edges.push({ id: `${kind}:${from}:${to}`, kind, from, to, label, pair });
  }
  connect('owns', ownerId, principalId, 'Responsible for');
  const grants = simulate1h ? proposed : current;
  grants.forEach((g, index) => {
    const id = `grant:${g.id}`;
    const simulated = g === replacement;
    nodes.push({
      id, kind: 'grant', x: 475, y: row(index, grants.length), grant: { ...g }, wildcard: wildcard(g), simulated,
      durationHours: simulated ? 1 : undefined, label: g.permission, detail: g.resource,
      subtitle: `${g.system} · ${simulated ? '1h read only' : g.grant_type}`,
    });
    connect('holds', principalId, id, g.privilege);
  });

  if (hopDepth === 2) {
    const { targets } = simulate1h ? after : before;
    targets.forEach(({ label, detail, grants, pair }, index) => {
      const id = pair ? `pair:${pair.ruleId}` : `target:${label}`;
      const subtitle = pair
        ? `${pair.ruleId} · ${pair.conflict === 'violation' ? 'Both permissions held' : 'One permission held'}`
        : `${grants.length} ${grants.length === 1 ? 'grant' : 'grants'}`;
      nodes.push({ id, kind: 'target', x: 660, y: row(index, targets.length), label, subtitle, detail, pair });
      for (const g of grants) {
        connect(pair ? 'sod_pair' : 'reaches', `grant:${g.id}`, id, pair ? subtitle : g.resource, pair);
      }
    });
  }
  return { ...model, simulation };
}
