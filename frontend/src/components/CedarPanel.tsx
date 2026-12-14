import { useMemo, useState } from 'react';
import type { IdentityStatus } from '../api/types';
import { CEDAR_PRESETS, SEED_CEDAR_POLICIES, evaluateCedar, type CedarRequest } from '../lib/cedarEvaluator';
import { useApp } from '../state';

// Keep the duration as entered while the user types a decimal or clears the field.
function requestForm(request: CedarRequest) {
  return { ...request, context: { ...request.context, durationHours: String(request.context?.durationHours ?? '') } };
}

export function CedarPanel() {
  const { evaluation, workbench } = useApp();
  const [policy, setPolicy] = useState(SEED_CEDAR_POLICIES);
  const [request, setRequest] = useState(() => requestForm(CEDAR_PRESETS[0].request));
  const [activePreset, setActivePreset] = useState<string | null>(CEDAR_PRESETS[0].id);
  const { context } = request;
  const setContext = (patch: Partial<typeof context>) => updateRequest({ ...request, context: { ...context, ...patch } });
  const res = useMemo(() => evaluateCedar(policy, {
    ...request,
    context: { ...request.context, durationHours: Number(request.context.durationHours) },
  }), [policy, request]);

  const iam = evaluation.verdict;
  const iamDecision = iam === 'EXPLICIT_DENY' || iam === 'IMPLICIT_DENY' ? 'DENY' : iam;
  const matches = iamDecision === res.verdict;

  function updatePolicy(next: string) {
    setPolicy(next);
    setActivePreset(null);
  }

  function updateRequest(next: typeof request, presetId: string | null = null) {
    setRequest(next);
    setActivePreset(presetId);
  }

  function syncFromIam() {
    const { principalArn, action, resource, durationHours, approverId, principalStatus } = workbench.iam.tuple;
    updateRequest({
      principal: principalArn,
      action,
      resource,
      context: { ...CEDAR_PRESETS[0].request.context, durationHours, approverId, principalStatus },
    });
  }

  return (
    <section className="card section" id="cedar-workbench" aria-labelledby="cedar-title" data-testid="cedar-workbench">
      <div className="section-head">
        <h2 className="section-title" id="cedar-title">Cedar policy evaluation</h2>
        <p className="section-note">
          Access requires a matching <code>permit</code>. Any matching <code>forbid</code> overrides it.
          Cedar applies the same SOD-001 to SOD-006 guardrails as the AWS IAM workbench.
        </p>
      </div>

      <div className="row" role="group" aria-label="Cedar test requests">
        {CEDAR_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="pill"
            aria-pressed={activePreset === preset.id}
            onClick={() => updateRequest(requestForm(preset.request), preset.id)}
            data-testid={`cedar-preset-${preset.id}`}
          >
            {preset.label}
          </button>
        ))}
        <button type="button" className="btn btn-sm" onClick={syncFromIam} data-testid="cedar-sync-iam">
          Sync from AWS Test Request
        </button>
      </div>

      <div className="verdict" data-verdict={res.verdict === 'ALLOW' ? 'ALLOW' : 'EXPLICIT_DENY'} aria-live="polite" data-testid="cedar-verdict">
        <span className="verdict-word" data-testid="cedar-verdict-word">{res.verdict}</span>
        <p data-testid="cedar-summary">{res.plainSummary}</p>
        <div className="row">
          <span className={`vpill ${matches ? 'word-allow' : 'word-warn'}`} data-testid="cedar-parity">
            {iam === 'INDETERMINATE' ? 'Cannot compare with' : matches ? 'Matches' : 'Differs from'} AegisJIT guardrail ({iam})
          </span>
          <span className="notice">AWS IAM baseline: {evaluation.awsVerdict}</span>
          {res.guardrails.map((g) => (
            <span key={g.rule} className="chip" data-tone="crimson" title={g.detail} style={{ height: 'auto', minHeight: 22, whiteSpace: 'normal' }}>
              <code style={{ whiteSpace: 'nowrap' }}>{g.rule}</code> {g.title}
            </span>
          ))}
        </div>
      </div>

      {res.errors.length > 0 && (
        <div className="alert" id="cedar-errors" role="alert" data-testid="cedar-diagnostics">
          <strong>Check the Cedar policy and request.</strong>
          <ul>
            {res.errors.map((error) => <li key={error}><code>{error}</code></li>)}
          </ul>
        </div>
      )}

      <div className="workbench">
        <div className="section" style={{ gap: 10, alignSelf: 'stretch', gridTemplateRows: 'auto 1fr' }}>
          <div className="section-head">
            <label className="field-label" htmlFor="cedar-editor">Cedar policy editor</label>
            <button type="button" className="btn btn-sm" disabled={policy === SEED_CEDAR_POLICIES} onClick={() => updatePolicy(SEED_CEDAR_POLICIES)}>
              Reset policy
            </button>
          </div>
          <textarea
            id="cedar-editor"
            className="textarea"
            rows={14}
            value={policy}
            onInput={(e) => updatePolicy(e.currentTarget.value)}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            aria-describedby={res.errors.length ? 'cedar-errors' : undefined}
            data-testid="cedar-editor"
          />
        </div>

        <div className="section" style={{ gap: 12 }}>
          <h3 className="sub-title">Test request</h3>
          <div className="tuple-grid">
            <label className="field wide">
              <span className="field-label">Principal</span>
              <input className="input mono" value={request.principal} onInput={(e) => updateRequest({ ...request, principal: e.currentTarget.value })} spellCheck={false} autoComplete="off" data-testid="cedar-principal" />
            </label>
            <label className="field wide">
              <span className="field-label">Action</span>
              <input className="input mono" value={request.action} onInput={(e) => updateRequest({ ...request, action: e.currentTarget.value })} spellCheck={false} autoComplete="off" data-testid="cedar-action" />
            </label>
            <label className="field wide">
              <span className="field-label">Resource</span>
              <input className="input mono" value={request.resource} onInput={(e) => updateRequest({ ...request, resource: e.currentTarget.value })} spellCheck={false} autoComplete="off" data-testid="cedar-resource" />
            </label>
            <label className="field">
              <span className="field-label">Duration hours</span>
              <input className="input num" inputMode="decimal" value={context.durationHours} onInput={(e) => setContext({ durationHours: e.currentTarget.value })} autoComplete="off" data-testid="cedar-duration" />
            </label>
            <label className="field">
              <span className="field-label">Principal status</span>
              <select className="select" value={context.principalStatus} onChange={(e) => setContext({ principalStatus: e.currentTarget.value as IdentityStatus })} data-testid="cedar-status">
                <option value="active">active</option>
                <option value="suspended">suspended</option>
                <option value="terminated">terminated</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Approver ID</span>
              <input className="input mono" value={context.approverId ?? ''} onInput={(e) => setContext({ approverId: e.currentTarget.value })} spellCheck={false} autoComplete="off" data-testid="cedar-approver" />
            </label>
            <label className="check">
              <input type="checkbox" checked={context.evidenceExpired ?? false} onChange={(e) => setContext({ evidenceExpired: e.currentTarget.checked })} data-testid="cedar-evidence-expired" />
              Evidence expired
            </label>
            <label className="field">
              <span className="field-label">Tenant</span>
              <input className="input mono" value={context.tenant ?? ''} onInput={(e) => setContext({ tenant: e.currentTarget.value })} spellCheck={false} autoComplete="off" data-testid="cedar-tenant" />
            </label>
            <label className="field">
              <span className="field-label">Target tenant</span>
              <input className="input mono" value={context.targetTenant ?? ''} onInput={(e) => setContext({ targetTenant: e.currentTarget.value })} spellCheck={false} autoComplete="off" data-testid="cedar-target-tenant" />
            </label>
          </div>
        </div>
      </div>

      <div className="section" style={{ gap: 8 }}>
        <h3 className="sub-title">Statement evaluation trace</h3>
        <ol className="trace" data-testid="cedar-trace">
          {res.trace.map((statement) => {
            const state = !statement.matched ? 'skip' : statement.effect === 'permit' ? 'allow' : 'deny';
            return (
              <li key={statement.index} data-state={state}>
                <span className="step">{statement.index + 1}</span>
                <div>
                  <details>
                    <summary style={{ cursor: 'pointer' }}>
                      <span className="mono">{statement.effect}</span>
                      <span className="sr-only"> statement {statement.index + 1}</span>
                    </summary>
                    <code style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{statement.source}</code>
                  </details>
                  <span className="note">{statement.reason}</span>
                </div>
                <span className={`word word-${state === 'skip' ? 'muted' : state}`}>{statement.matched ? 'Matched' : 'No match'}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
