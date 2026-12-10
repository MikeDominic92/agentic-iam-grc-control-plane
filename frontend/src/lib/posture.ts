/**
 * Read-only posture derivations for the control plane telemetry. Every figure is computed from the
 * loaded workspace (identities, crosswalk, connectors); nothing here mutates engine state.
 */
import type { ConnectorsResponse, CrosswalkResponse, IdentitiesResponse, Identity } from '../api/types';
import type { RuleId } from './iamEvaluator';
import { THEOREMS, rulesForRequest } from './guardrails';

const RULE_FOR_DECISION: Record<string, RuleId> = {
  BLOCKED_WILDCARD: 'SOD-001',
  BLOCKED_DURATION: 'SOD-002',
  BLOCKED_SOD: 'SOD-003',
  BLOCKED_TERMINATED: 'SOD-004',
  BLOCKED_CROSS_TENANT: 'SOD-005',
  BLOCKED_EXPIRED_EVIDENCE: 'SOD-006',
};

export interface RuleTally {
  id: RuleId;
  title: string;
  blocked: number;
  drift: number;
}

/** Per-rule counts: JIT requests the rule refused, plus standing drift the same rule flags. */
export function ruleTallies(ids: IdentitiesResponse | null, cw: CrosswalkResponse | null): RuleTally[] {
  return THEOREMS.map((t) => {
    if (!ids) return { id: t.id, title: t.title, blocked: 0, drift: 0 };
    const blocked = ids.jit_requests.filter((r) => RULE_FOR_DECISION[r.policy_decision] === t.id || (r.blocked_rules.length > 1 && rulesForRequest(r.blocked_rules).includes(t.id))).length;
    let drift = 0;
    if (t.id === 'SOD-001') drift = ids.summary.wildcard_grants;
    if (t.id === 'SOD-004') drift = ids.summary.terminated_active;
    if (t.id === 'SOD-006') drift = cw?.summary.expired ?? 0;
    return { id: t.id, title: t.title, blocked, drift };
  });
}

export type Segment = 'all' | 'agents' | 'wildcard' | 'standing' | 'terminated';

export const SEGMENT_LABEL: Record<Segment, string> = {
  all: 'All',
  agents: 'AI Agents',
  wildcard: 'Wildcard *:*',
  standing: 'Standing Admin',
  terminated: 'Terminated Active',
};

export function inSegment(i: Identity, s: Segment): boolean {
  switch (s) {
    case 'all':
      return true;
    case 'agents':
      return i.principal_type === 'ai_agent';
    case 'wildcard':
      return i.wildcard_count > 0;
    case 'standing':
      return i.standing_admin_count > 0;
    case 'terminated':
      return i.flags.includes('terminated_active');
  }
}

export interface Posture {
  score: number;
  exposed: number;
  band: 'low' | 'elevated' | 'high';
  identities: number;
  humans: number;
  agents: number;
  grants: number;
  standingGrants: number;
  ephemeralGrants: number;
  wildcard: number;
  standingAdmin: number;
  terminatedActive: number;
  segments: Record<Segment, number>;
}

export const isExposed = (i: Identity) => i.wildcard_count > 0 || i.standing_admin_count > 0 || i.flags.includes('terminated_active');

/**
 * Fleet exposure is the mean risk score of every exposed identity (wildcard, standing admin, or
 * terminated but still active), so it moves with every grant the engine scores and drops to 0 once
 * nothing is exposed.
 */
export function posture(ids: IdentitiesResponse): Posture {
  const list = ids.identities;
  const exposedList = list.filter(isExposed);
  const score = exposedList.length ? Math.round(exposedList.reduce((s, i) => s + i.risk_score, 0) / exposedList.length) : 0;
  const grants = list.flatMap((i) => i.entitlements);
  const segs = (['all', 'agents', 'wildcard', 'standing', 'terminated'] as Segment[]).reduce(
    (acc, s) => ({ ...acc, [s]: list.filter((i) => inSegment(i, s)).length }),
    {} as Record<Segment, number>,
  );
  return {
    score,
    exposed: exposedList.length,
    band: riskBand(score),
    identities: ids.summary.identities,
    humans: ids.summary.humans,
    agents: ids.summary.ai_agents,
    grants: ids.summary.entitlements,
    standingGrants: grants.filter((g) => g.grant_type === 'standing').length,
    ephemeralGrants: grants.filter((g) => g.grant_type === 'ephemeral').length,
    wildcard: ids.summary.wildcard_grants,
    standingAdmin: ids.summary.standing_admins,
    terminatedActive: ids.summary.terminated_active,
    segments: segs,
  };
}

export interface NavCounts {
  entitlements: number | null;
  jit: number | null;
  evaluator: number | null;
  connectors: number | null;
  crosswalk: number | null;
}

export function navCounts(ids: IdentitiesResponse | null, sodViolations: number | null, connectors: ConnectorsResponse | null, cw: CrosswalkResponse | null): NavCounts {
  return {
    entitlements: ids ? ids.summary.identities : null,
    jit: ids ? ids.jit_requests.filter((r) => r.status === 'pending').length : null,
    evaluator: sodViolations,
    connectors: connectors ? connectors.connectors.filter((c) => c.http_status >= 400).length : null,
    crosswalk: cw ? cw.summary.controls : null,
  };
}

export function riskBand(score: number): 'low' | 'elevated' | 'high' {
  return score >= 60 ? 'high' : score >= 30 ? 'elevated' : 'low';
}

let probe: Promise<'Ed25519' | 'ECDSA P-256' | 'unavailable'> | null = null;

/** Detects which signature the evidence exporter will use, without creating or storing a key it keeps. */
export function probeSigningAlg(): Promise<'Ed25519' | 'ECDSA P-256' | 'unavailable'> {
  if (!probe) {
    probe = (async () => {
      if (typeof crypto === 'undefined' || !crypto.subtle) return 'unavailable';
      try {
        await crypto.subtle.generateKey({ name: 'Ed25519' } as AlgorithmIdentifier, false, ['sign', 'verify']);
        return 'Ed25519';
      } catch {
        return 'ECDSA P-256';
      }
    })();
  }
  return probe;
}
