/**
 * SOD-001..SOD-006 stated as monograph theorems, plus the proof line each one earns from the
 * current workspace: either a counterexample the engine refused, or the statement that it holds.
 */
import type { CrosswalkResponse, IdentitiesResponse } from '../api/types';
import type { RuleId } from './iamEvaluator';
import type { DetailLevel } from './storage';

export const ruleLabels: Record<RuleId, string> = {
  'SOD-001': 'No wildcards',
  'SOD-002': '4h max limit',
  'SOD-003': 'Peer approval',
  'SOD-004': 'No departed',
  'SOD-005': 'Tenant bound',
  'SOD-006': 'Fresh proof',
};

export interface Theorem {
  id: RuleId;
  title: string;
  summary: string;
  statement: string;
  refs: string[];
}

export const THEOREMS: Theorem[] = [
  {
    id: 'SOD-001',
    title: 'No wildcard or escalation grant',
    summary: 'Name each action the requester needs. Block full access and combinations that let someone take on extra permissions.',
    statement: 'For every grant g, Action(g) names concrete actions: no *, *:*, service:*, NotAction allow, or iam:PassRole paired with lambda:CreateFunction.',
    refs: ['OWASP ASI02', 'NIST AC-6', 'SOC 2 CC6.1'],
  },
  {
    id: 'SOD-002',
    title: 'Every elevation expires within four hours',
    summary: 'Temporary access must end automatically within four hours.',
    statement: 'For every just-in-time grant g, 0 < duration(g) <= 4h, and revocation is scheduled when the grant is written.',
    refs: ['NIST AC-2(2)', 'SOC 2 CC6.2'],
  },
  {
    id: 'SOD-003',
    title: 'No self approval and no toxic pair',
    summary: 'A teammate must approve the request. Keep conflicting permissions with different people.',
    statement: 'The approver of g is a named human other than the requester, and no principal holds both halves of a toxic pair.',
    refs: ['NIST AC-5', 'SOC 2 CC5.1', 'ISO 27001 A.5.3'],
  },
  {
    id: 'SOD-004',
    title: 'Departed principals receive nothing',
    summary: 'Block new access for anyone who has left or whose account is suspended.',
    statement: 'If status(p) is terminated or suspended in the HR source of truth, every request from p is refused.',
    refs: ['NIST AC-2(3)', 'SOC 2 CC6.2', 'OWASP ASI10'],
  },
  {
    id: 'SOD-005',
    title: 'Tokens never cross tenants',
    summary: 'Use a sign-in only for resources that belong to the same organization.',
    statement: 'A token issued in tenant t is only honored for resources owned by tenant t.',
    refs: ['OWASP ASI03', 'NIST IA-5', 'ISO 27001 A.5.17'],
  },
  {
    id: 'SOD-006',
    title: 'Stale evidence cannot back a claim',
    summary: 'Replace expired records before using them to support an access request or an audit answer.',
    statement: 'Evidence older than its freshness window blocks every questionnaire answer and grant that cites it.',
    refs: ['SOC 2 CC4.1', 'ISO 42001 A.6.2.6', 'EU AI Act Art. 72'],
  },
];

const RULE_FOR_DECISION: Record<string, RuleId> = {
  BLOCKED_WILDCARD: 'SOD-001',
  BLOCKED_DURATION: 'SOD-002',
  BLOCKED_SOD: 'SOD-003',
  BLOCKED_TERMINATED: 'SOD-004',
  BLOCKED_CROSS_TENANT: 'SOD-005',
  BLOCKED_EXPIRED_EVIDENCE: 'SOD-006',
};

export interface ProofLine {
  tripped: boolean;
  text: string;
  subjects: string[];
}

export function proofFor(rule: RuleId, ids: IdentitiesResponse | null, cw: CrosswalkResponse | null, detailLevel: DetailLevel): ProofLine {
  if (!ids) return { tripped: false, text: 'Loading the workspace.', subjects: [] };
  const blocked = ids.jit_requests.filter((r) => RULE_FOR_DECISION[r.policy_decision] === rule || (r.blocked_rules.length > 1 && r.blocked_rules.some((b) => ruleOf(b) === rule)));
  const s = ids.summary;
  const plain = detailLevel === 'less';
  const parts: string[] = [];
  if (blocked.length) {
    const r = blocked[0];
    parts.push(plain
      ? `AegisJIT blocked a ${r.requested_hours}-hour request from ${r.requester_name} before human review`
      : `${r.id}: ${r.requester_name} asked for ${r.scope} for ${r.requested_hours}h and was refused before any human saw it`);
  }
  if (rule === 'SOD-001' && s.wildcard_grants > 0) parts.push(plain
    ? `Existing grants with wildcard access need review (${s.wildcard_grants})`
    : `${s.wildcard_grants} standing wildcard grants are flagged as drift`);
  if (rule === 'SOD-004' && s.terminated_active > 0) parts.push(plain
    ? `Former employees still have access (${s.terminated_active})`
    : `${s.terminated_active} terminated identities still hold access and are flagged`);
  if (rule === 'SOD-006' && cw && cw.summary.expired > 0) parts.push(plain
    ? `Expired records block audit answers for ${cw.summary.expired} checks`
    : `${cw.summary.blocked_control_ids.join(', ')} evidence expired, so questionnaire claims are blocked`);
  if (!parts.length) {
    return { tripped: false, text: `Holds across ${ids.jit_requests.length} requests and ${s.entitlements} grants in this workspace.`, subjects: [] };
  }
  return { tripped: true, text: `${parts.join(plain ? '. ' : '; ')}.`, subjects: blocked.map((b) => b.id) };
}

function ruleOf(blockedRule: string): RuleId | null {
  const r = blockedRule.toUpperCase();
  if (r === 'POL-WILDCARD' || r === 'SOD-001') return 'SOD-001';
  if (r === 'POL-DURATION' || r === 'SOD-002') return 'SOD-002';
  if (/^SOD-0\d$/.test(r) || r === 'SOD-003') return 'SOD-003';
  if (r === 'POL-TERMINATED' || r === 'SOD-004') return 'SOD-004';
  if (r === 'POL-CROSS-TENANT' || r === 'SOD-005') return 'SOD-005';
  if (r === 'POL-EXPIRED-EVIDENCE' || r === 'SOD-006') return 'SOD-006';
  return null;
}

export function rulesForRequest(blockedRules: string[]): RuleId[] {
  const out: RuleId[] = [];
  for (const b of blockedRules) {
    const r = ruleOf(b);
    if (r && !out.includes(r)) out.push(r);
  }
  return out;
}
