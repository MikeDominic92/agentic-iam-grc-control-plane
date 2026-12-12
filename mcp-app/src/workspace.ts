import { mockApi } from '../../frontend/src/api/mockEngine';
import { DEFAULT_PROFILE, MAX_JIT_HOURS, PROFILES, SEED } from '../../frontend/src/api/seedData';
import type { Identity, IdentityStatus, JitDecideBody, JitRequest } from '../../frontend/src/api/types';
import { buildBlastRadius } from '../../frontend/src/lib/blastRadius';
import { CEDAR_PRESETS, evaluateCedar, SEED_CEDAR_POLICIES } from '../../frontend/src/lib/cedarEvaluator';
import { rulesForRequest } from '../../frontend/src/lib/guardrails';
import {
  evaluateWorkbench, seedWorkbench, synthesize, WILDCARD_IDENTITY_POLICY,
} from '../../frontend/src/lib/iamEvaluator';

export { DEFAULT_PROFILE, MAX_JIT_HOURS, PROFILES };
export const views = ['policy', 'blast', 'jit', 'chain'] as const;
export type View = typeof views[number];
export const scenarios = CEDAR_PRESETS;
export const identities = mockApi.identities(DEFAULT_PROFILE).identities;
const readRequest = scenarios.find(p => p.id === 's3-read')!.request;

function principal(id: string) {
  const who = identities.find(i => i.id === id);
  if (!who) throw new Error(`Unknown principal ${id}`);
  return who;
}

export type PolicyInput = {
  mode?: 'iam' | 'cedar';
  principal_id?: string;
  scenario?: string;
  policy_text?: string;
  action?: string;
  resource?: string;
  duration_hours?: number;
  approver_id?: string;
  principal_status?: IdentityStatus;
};

export function evaluate(args: PolicyInput = {}) {
  const mode = args.mode ?? 'iam';
  const who = principal(args.principal_id ?? 'ag-02');
  const preset = scenarios.find(p => p.id === (args.scenario ?? 'agent-wildcard'));
  if (!preset) throw new Error('Unknown policy scenario.');
  const ctx = preset.request.context!;
  const wildcard = preset.id === 'agent-wildcard';
  const wb = seedWorkbench();
  const tuple = wb.tuple;
  const handle = who.email.split('@')[0];
  const cedar = mode === 'cedar';
  const input = {
    mode, principal_id: who.id, scenario: preset.id,
    policy_text: args.policy_text ?? (cedar ? SEED_CEDAR_POLICIES : wildcard ? WILDCARD_IDENTITY_POLICY : wb.layers.identity.text),
    action: args.action ?? (cedar ? preset.request.action : tuple.action),
    resource: args.resource ?? (cedar ? preset.request.resource : tuple.resource),
    duration_hours: args.duration_hours ?? ctx.durationHours ?? 1,
    approver_id: args.approver_id ?? (preset.id === 'self-approval' ? who.id : ctx.approverId!),
    principal_status: args.principal_status ?? (preset.id === 'terminated' ? 'terminated' : who.status),
  };
  const self = [who.id, who.email, handle, who.display_name].some(v => v.toLowerCase() === input.approver_id.trim().toLowerCase());
  tuple.principalArn = tuple.principalArn.replace(/role\/.+$/, `${who.principal_type === 'human' ? 'user' : 'role'}/${handle}`);
  if (cedar) {
    const result = evaluateCedar(input.policy_text, {
      principal: `${who.principal_type === 'human' ? 'User' : 'Agent'}::"${who.id}"`,
      action: input.action, resource: input.resource,
      context: {
        ...ctx, principalType: who.principal_type, principalStatus: input.principal_status,
        durationHours: input.duration_hours, approverId: self ? who.id : input.approver_id,
      },
    });
    const rule = result.guardrails[0]?.rule ?? null;
    const matched = result.matchedForbids.at(0) ?? result.matchedPermits.at(0);
    // Cedar scopes the request. The corresponding AWS exports use the shared
    // billing workbench, while the editor diff uses the actual Cedar entity IDs.
    const synthesis = rule === 'SOD-001' ? synthesize(tuple, input.action) : null;
    if (synthesis) {
      synthesis.diff = [
        { sign: '-', text: `action = ${input.action}` },
        { sign: '+', text: `action = ${readRequest.action}` },
        { sign: '-', text: `resource = ${input.resource}` },
        { sign: '+', text: `resource = ${readRequest.resource}` },
        { sign: '-', text: `context.durationHours = ${input.duration_hours}` },
        { sign: '+', text: 'context.durationHours = 1' },
      ];
    }
    return {
      ...result, mode, input, rule, synthesis, headline: result.plainSummary,
      provenance: matched ?? result.guardrails[0] ?? null, errors: result.errors,
    };
  }

  wb.layers.identity.text = input.policy_text;
  tuple.action = input.action;
  tuple.resource = input.resource;
  tuple.durationHours = String(input.duration_hours);
  tuple.approverId = self ? handle : input.approver_id;
  tuple.principalStatus = input.principal_status;
  tuple.contextJson = JSON.stringify({
    ...JSON.parse(tuple.contextJson),
    'aegis:DurationHours': input.duration_hours,
    'aegis:TokenTenant': ctx.tenant, 'aegis:TargetTenant': ctx.targetTenant,
    ...(ctx.evidenceExpired && { 'aegis:EvidenceCollectedAt': '2026-01-01T00:00:00Z' }),
  });
  const result = evaluateWorkbench(wb);
  return {
    ...result, mode, input, rule: result.guardrails[0]?.rule ?? null, provenance: result.winning,
    errors: result.diagnostics.map(d => d.message),
  };
}

export type Evaluation = ReturnType<typeof evaluate>;

/** Evaluate a one-hour session in the workbench. The IAM interpreter supports
 * numeric conditions, not DateGreaterThan. Keep the real time window in exports. */
export function scopedInput({ input, synthesis }: Evaluation): PolicyInput {
  if (!synthesis) throw new Error('No scope proposal is available.');
  if (input.mode === 'cedar') {
    return { ...input, action: readRequest.action, resource: readRequest.resource, duration_hours: 1 };
  }
  const doc = JSON.parse(synthesis.policyJson);
  doc.Statement[0].Condition = { NumericLessThanEquals: { 'aegis:DurationHours': 1 } };
  return {
    ...input, duration_hours: 1, action: synthesis.actions.at(-1),
    resource: synthesis.resource, policy_text: JSON.stringify(doc, null, 2),
  };
}

type RadiusInput = { principal_id?: string; simulate_1h?: boolean; hop_depth?: 1 | 2; profile?: string };

export function inspect({ principal_id = 'ag-02', simulate_1h = true, hop_depth = 2, profile = DEFAULT_PROFILE }: RadiusInput = {}) {
  const graph = buildBlastRadius(mockApi.identities(profile), principal(principal_id).id, {
    simulate1h: simulate_1h, hopDepth: hop_depth,
  });
  return { ...graph, principal_id, profile };
}

export const verify = () => mockApi.verifyReceipts();

// The selected profile's focus control supplies the evidence for approvals.
function evidenceBlock(profile: string) {
  const id = PROFILES.find(p => p.id === profile)!.focus.control_id;
  const control = mockApi.crosswalk(profile).controls.find(c => c.control_id === id);
  return control?.evidence.freshness === 'expired' ? id : null;
}

export function refusal(request: JitRequest, expired: string | null) {
  if (request.status === 'blocked') return `${rulesForRequest(request.blocked_rules).join(', ')} · ${request.reasons.join(' ')}`;
  if (request.status === 'pending' && expired) return `SOD-006 · Evidence for ${expired} has expired.`;
  return null;
}

export function peers(request: JitRequest): Identity[] {
  return identities.filter(i => i.principal_type === 'human' && i.status === 'active' && i.id !== request.identity_id);
}

export function decide(args: JitDecideBody) {
  const profile = args.profile_id ?? DEFAULT_PROFILE;
  const { jit_requests } = mockApi.identities(profile);
  const request = jit_requests.find(r => r.id === args.request_id);
  if (!request) throw new Error('Unknown JIT request.');
  const reason = refusal(request, evidenceBlock(profile));
  if (request.status === 'blocked' || (args.decision === 'approve' && reason)) throw new Error(reason!);
  const approver = peers(request).find(i =>
    [i.id, i.display_name, i.email, i.email.split('@')[0]].some(v => v.toLowerCase() === args.approver.trim().toLowerCase()));
  if (!approver) throw new Error('SOD-003 · Select an active human peer. Self approval is forbidden.');
  const hours = args.approved_hours ?? request.requested_hours;
  if (!Number.isInteger(hours) || hours < 1 || hours > Math.min(request.requested_hours, MAX_JIT_HOURS)) {
    throw new Error('SOD-002 · Approve whole hours within the request and the four-hour limit.');
  }
  const result = mockApi.decide({ ...args, approver: approver.display_name, profile_id: profile, approved_hours: hours });
  return { ...result, chain: verify(), jit_requests: mockApi.identities(profile).jit_requests };
}

export function openWorkspace({ profile = DEFAULT_PROFILE, view = 'policy', principal_id }: {
  profile?: string; view?: View; principal_id?: string;
} = {}) {
  const data = mockApi.identities(profile);
  const id = principal_id ?? data.profile.focus.identity_id;
  return {
    seed: SEED, view, profile, principal_id: id,
    evaluation: evaluate({ principal_id: id }),
    blast_radius: inspect({ principal_id: id, profile }),
    jit_requests: data.jit_requests, expired_control: evidenceBlock(profile), chain: verify(),
  };
}
export type Workspace = ReturnType<typeof openWorkspace>;
