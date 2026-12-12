import { describe, expect, it } from 'vitest';
import { mockApi } from '../../api/mockEngine';
import { DEFAULT_PROFILE } from '../../api/seedData';
import { buildBlastRadius } from '../blastRadius';
import { evaluateCedar, SEED_CEDAR_POLICIES, type CedarRequest } from '../cedarEvaluator';
import {
  evaluateWorkbench,
  seedWorkbench,
  WILDCARD_IDENTITY_POLICY,
  type TestTuple,
} from '../iamEvaluator';

function policy(statement: Record<string, unknown>, version = '2012-10-17') {
  return JSON.stringify({ Version: version, Statement: { Effect: 'Allow', ...statement } });
}

describe('IAM evaluation order', () => {
  it('stops at step 1 on a session deny even when the RCP would also reject access', () => {
    const wb = seedWorkbench();
    wb.layers.rcp.enabled = true;
    wb.layers.rcp.text = policy({ Action: 's3:ListBucket', Resource: '*' });
    wb.layers.session.enabled = true;
    wb.layers.session.text = policy({ Sid: 'NoReads', Effect: 'Deny', Action: 's3:GetObject', Resource: '*' });
    expect(evaluateWorkbench(wb)).toMatchObject({
      verdict: 'EXPLICIT_DENY', decidedAtStep: 1, winning: { layer: 'session', sid: 'NoReads' },
      trace: [{ step: 1, state: 'deny' }],
    });
  });

  it.each([
    ['rcp', 2], ['scp', 3], ['identity', 5], ['boundary', 6], ['session', 7],
  ] as const)('requires a matching %s allow at step %i', (layer, step) => {
    const wb = seedWorkbench();
    wb.layers.rcp.enabled = true;
    wb.layers.session.enabled = true;
    wb.layers[layer].text = policy({ Action: 's3:ListBucket', Resource: '*' });
    const result = evaluateWorkbench(wb);
    expect(result).toMatchObject({ verdict: 'IMPLICIT_DENY', decidedAtStep: step, guardrails: [] });
    expect(result.trace.at(-1)).toMatchObject({ step, state: 'deny' });
  });

  it('accepts a same-account grant at step 4 without an identity policy', () => {
    const wb = seedWorkbench();
    wb.layers.identity.enabled = false;
    wb.layers.resource.enabled = true;
    wb.tuple.principalArn = 'arn:aws:iam::210000000001:role/billing-reader';
    wb.tuple.resource = 'arn:aws:s3:us-east-1:210000000001:accesspoint/invoices/object/report.csv';
    wb.layers.resource.text = policy({
      Principal: { AWS: wb.tuple.principalArn }, Action: wb.tuple.action, Resource: wb.tuple.resource,
    });
    const result = evaluateWorkbench(wb);
    expect(result).toMatchObject({ verdict: 'ALLOW', winning: { layer: 'resource' } });
    expect(result.trace[3]).toMatchObject({ step: 4, state: 'pass' });
  });

  it('intersects the resource grant with the permissions boundary', () => {
    const wb = seedWorkbench();
    wb.layers.resource.enabled = true;
    wb.tuple.principalArn = 'arn:aws:iam::210000000001:role/billing-reader';
    wb.layers.boundary.text = policy({ Action: 's3:ListBucket', Resource: '*' });
    const result = evaluateWorkbench(wb);
    expect(result.trace[3]).toMatchObject({ state: 'pass' });
    expect(result).toMatchObject({ verdict: 'IMPLICIT_DENY', decidedAtStep: 6 });
  });

  it('allows at step 8 after all six enabled layers agree', () => {
    const wb = seedWorkbench();
    for (const layer of Object.values(wb.layers)) layer.enabled = true;
    wb.tuple.principalArn = 'arn:aws:iam::210000000001:role/billing-reader';
    const result = evaluateWorkbench(wb);
    expect(result).toMatchObject({ verdict: 'ALLOW', decidedAtStep: 8, guardrails: [] });
    expect(result.trace.map(({ step, state }) => [step, state])).toEqual([
      [1, 'pass'], [2, 'pass'], [3, 'pass'], [4, 'pass'],
      [5, 'pass'], [6, 'pass'], [7, 'pass'], [8, 'allow'],
    ]);
  });
});

describe('IAM statement matching', () => {
  it('matches Action regardless of case', () => {
    const wb = seedWorkbench();
    wb.tuple.action = 'S3:gETObJeCt';
    expect(evaluateWorkbench(wb).verdict).toBe('ALLOW');
  });

  it('distinguishes Resource paths by case', () => {
    const wb = seedWorkbench();
    wb.layers.identity.text = policy({ Action: wb.tuple.action, Resource: wb.tuple.resource });
    wb.tuple.resource = 'arn:aws:s3:::billing-exports-prod/Invoices/2026-11.csv';
    expect(evaluateWorkbench(wb)).toMatchObject({ verdict: 'IMPLICIT_DENY', decidedAtStep: 5 });
  });

  it('excludes mixed-case NotAction matches from a deny', () => {
    const wb = seedWorkbench();
    wb.layers.resource.enabled = true;
    wb.layers.resource.text = policy({ Effect: 'Deny', NotAction: 'S3:GET*', Resource: '*' });
    expect(evaluateWorkbench(wb).verdict).toBe('ALLOW');
    wb.tuple.action = 's3:ListBucket';
    expect(evaluateWorkbench(wb).verdict).toBe('EXPLICIT_DENY');
  });

  it('applies a NotResource exception only to the exact case', () => {
    const wb = seedWorkbench();
    wb.layers.resource.enabled = true;
    wb.layers.resource.text = policy({ Effect: 'Deny', Action: wb.tuple.action, NotResource: wb.tuple.resource });
    expect(evaluateWorkbench(wb).verdict).toBe('ALLOW');
    wb.tuple.resource = 'arn:aws:s3:::billing-exports-prod/Invoices/2026-11.csv';
    expect(evaluateWorkbench(wb).verdict).toBe('EXPLICIT_DENY');
  });

  it.each([
    ['2012-10-17', 'ALLOW'], ['2008-10-17', 'IMPLICIT_DENY'],
  ])('evaluates ${aws:username} under Version %s', (version, verdict) => {
    const wb = seedWorkbench();
    wb.tuple.principalArn = 'arn:aws:iam::210000000001:user/finance/reader';
    wb.tuple.resource = 'arn:aws:s3:::home/reader/report.csv';
    wb.layers.identity.text = policy({ Action: wb.tuple.action, Resource: 'arn:aws:s3:::home/${aws:username}/*' }, version);
    expect(evaluateWorkbench(wb).verdict).toBe(verdict);
  });

  it.each([
    ['Bool', 'true', 'true', 'false'],
    ['StringEquals', 'east', 'east', 'west'],
    ['StringNotEquals', 'west', 'east', 'west'],
    ['StringLike', 'us-*-1', 'us-east-1', 'us-east-2'],
    ['ArnLike', 'arn:aws:s3:::reports/*', 'arn:aws:s3:::reports/a', 'arn:aws:s3:::private/a'],
    ['NumericLessThan', '4', '3', '4'],
    ['NumericLessThanEquals', '4', '4', '5'],
    ['IpAddress', '10.20.0.0/16', '10.20.4.17', '10.21.4.17'],
  ])('checks matching and nonmatching %s values', (operator, limit, match, miss) => {
    const wb = seedWorkbench();
    wb.layers.identity.text = policy({
      Action: wb.tuple.action, Resource: '*', Condition: { [operator]: { key: limit } },
    });
    wb.tuple.contextJson = JSON.stringify({ key: match });
    expect(evaluateWorkbench(wb).verdict).toBe('ALLOW');
    wb.tuple.contextJson = JSON.stringify({ key: miss });
    expect(evaluateWorkbench(wb).verdict).toBe('IMPLICIT_DENY');
  });

  it.each(['ForAnyValue:StringEquals', 'StringEqualsIfExists'])('reports unsupported %s', (operator) => {
    const wb = seedWorkbench();
    wb.layers.identity.text = policy({
      Action: wb.tuple.action, Resource: '*', Condition: { [operator]: { 'aws:RequestedRegion': 'us-east-1' } },
    });
    expect(evaluateWorkbench(wb)).toMatchObject({
      verdict: 'INDETERMINATE', indeterminateOperator: operator, decidedAtStep: 5,
    });
  });
});

describe('IAM guardrails', () => {
  it('fails closed under SOD-001 when malformed JSON contains a raw wildcard', () => {
    const wb = seedWorkbench();
    wb.layers.identity.text = '{"Statement":[{"Effect":"Allow", Action:*';
    const result = evaluateWorkbench(wb);
    expect(result).toMatchObject({
      awsVerdict: 'INDETERMINATE', verdict: 'EXPLICIT_DENY',
      diagnostics: [{ layer: 'identity' }],
      guardrails: [{ rule: 'SOD-001', provenance: { raw: true, pattern: 'Action:*' } }],
    });
  });

  it('overrides an AWS allow for *:* and scopes the replacement to one hour', () => {
    const wb = seedWorkbench();
    wb.layers.identity.text = WILDCARD_IDENTITY_POLICY;
    const result = evaluateWorkbench(wb);
    expect(result).toMatchObject({
      awsVerdict: 'ALLOW', verdict: 'EXPLICIT_DENY',
      guardrails: [{ rule: 'SOD-001', provenance: { sid: 'BootstrapEverything', pattern: '*:*' } }],
    });
    const fix = result.synthesis;
    expect.assert(fix);
    expect(JSON.parse(fix.policyJson).Statement).toEqual([{
      Sid: 'AegisJitScoped1h', Effect: 'Allow', Action: ['sts:GetCallerIdentity', 's3:GetObject'],
      Resource: wb.tuple.resource,
      Condition: {
        DateGreaterThan: { 'aws:CurrentTime': '2026-12-07T09:00:00Z' },
        DateLessThan: { 'aws:CurrentTime': '2026-12-07T10:00:00Z' },
      },
    }]);
    expect(fix.diff).toContainEqual({ sign: '-', text: '"Action": "*:*"' });
  });

  const violations: [string, string, Partial<TestTuple>][] = [
    ['SOD-002', 'zero duration', { durationHours: '0' }],
    ['SOD-002', 'over four hours', { durationHours: '4.01' }],
    ['SOD-003', 'self-approval', { approverId: 'provisioning-agent' }],
    ['SOD-004', 'terminated principal', { principalStatus: 'terminated' }],
    ['SOD-004', 'suspended principal', { principalStatus: 'suspended' }],
    ['SOD-005', 'cross-tenant token', {
      contextJson: '{"aws:MultiFactorAuthPresent":true,"aegis:TokenTenant":"corp","aegis:TargetTenant":"partner"}',
    }],
    ['SOD-006', '91-day-old evidence', {
      contextJson: '{"aws:MultiFactorAuthPresent":true,"aegis:EvidenceCollectedAt":"2026-09-07T09:00:00Z"}',
    }],
  ];

  it.each(violations)('%s blocks %s despite an IAM allow', (rule, _reason, patch) => {
    const wb = seedWorkbench();
    Object.assign(wb.tuple, patch);
    expect(evaluateWorkbench(wb)).toMatchObject({
      awsVerdict: 'ALLOW', verdict: 'EXPLICIT_DENY', guardrails: [{ rule }],
    });
  });

  it('accepts the four-hour and 90-day limits inclusively', () => {
    const wb = seedWorkbench();
    wb.tuple.durationHours = '4';
    wb.tuple.contextJson = '{"aws:MultiFactorAuthPresent":true,"aegis:EvidenceCollectedAt":"2026-09-08T09:00:00Z"}';
    expect(evaluateWorkbench(wb).verdict).toBe('ALLOW');
  });
});

describe('Cedar authorization', () => {
  const request: CedarRequest = {
    principal: 'User::"h-12"', action: 'Action::"s3:GetObject"', resource: 'Bucket::"billing-exports-prod"',
    context: {
      durationHours: 1, principalType: 'human', principalStatus: 'active', approverId: 'h-01',
      tenant: 'corp', targetTenant: 'corp', evidenceExpired: false,
    },
  };
  const permit = 'permit (principal, action, resource);';
  const forbid = 'forbid (principal, action, resource) when { context.durationHours == 1 };';

  it('allows a clean one-hour read under the seeded policy', () => {
    const result = evaluateCedar(SEED_CEDAR_POLICIES, request);
    expect(result).toMatchObject({ verdict: 'ALLOW', matchedForbids: [], errors: [], guardrails: [] });
    expect(result.matchedPermits).toHaveLength(1);
  });

  it('denies by default when no permit matches', () => {
    const result = evaluateCedar(SEED_CEDAR_POLICIES, { ...request, action: 's3:PutObject' });
    expect(result).toMatchObject({
      verdict: 'DENY', matchedPermits: [], matchedForbids: [], errors: [], guardrails: [],
    });
  });

  it.each([permit + forbid, forbid + permit])('gives the matching forbid precedence in %s', (text) => {
    const result = evaluateCedar(text, request);
    expect(result).toMatchObject({ verdict: 'DENY', errors: [], guardrails: [] });
    expect(result.matchedPermits).toHaveLength(1);
    expect(result.matchedForbids).toHaveLength(1);
  });

  const blocked: [string, string, Partial<CedarRequest>][] = [
    ['SOD-001', 'wildcard action', { action: 'Action::"*:*"' }],
    ['SOD-001', 'wildcard resource', { resource: 'Bucket::"*"' }],
    ['SOD-002', 'duration over four hours', { context: { durationHours: 5 } }],
    ['SOD-003', 'self-approval', { context: { approverId: 'h-12' } }],
    ['SOD-004', 'terminated principal', { context: { principalStatus: 'terminated' } }],
  ];

  it.each(blocked)('%s vetoes a permit for %s', (rule, _reason, patch) => {
    const result = evaluateCedar(permit, {
      ...request, ...patch, context: { ...request.context, ...patch.context },
    });
    expect(result.matchedPermits).toHaveLength(1);
    expect(result).toMatchObject({ verdict: 'DENY', errors: [], matchedForbids: [], guardrails: [{ rule }] });
  });
});

describe('ag-02 blast radius', () => {
  it('reduces reachable targets from 7 to 3 and risk from 73 to 25 with a one-hour grant', () => {
    const identities = mockApi.identities(DEFAULT_PROFILE);
    const before = buildBlastRadius(identities, 'ag-02');
    const after = buildBlastRadius(identities, 'ag-02', { simulate1h: true });
    expect(after.simulation).toMatchObject({
      beforeTargets: 7, afterTargets: 3, riskBefore: 73, riskAfter: 25,
    });
    expect(before.nodes.filter(n => n.kind === 'target' && !n.pair)).toHaveLength(7);
    expect(after.nodes.filter(n => n.kind === 'target' && !n.pair)).toHaveLength(3);
    expect(before.nodes.find(n => n.kind === 'principal')).toMatchObject({ identityId: 'ag-02', riskScore: 73 });
    expect(after.nodes.find(n => n.kind === 'principal')).toMatchObject({ identityId: 'ag-02', riskScore: 25 });
    expect(after.nodes.find(n => n.kind === 'grant' && n.simulated)).toMatchObject({
      durationHours: 1, wildcard: false, grant: { privilege: 'read', grant_type: 'ephemeral' },
    });
  });
});
