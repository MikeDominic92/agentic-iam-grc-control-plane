import { useMemo, useState } from 'react';
import { useApp } from '../state';
import { LAYER_LABEL, LAYER_ORDER, statementSource, type LayerId, type PrincipalStatus, type TestTuple } from '../lib/iamEvaluator';
import { CedarPanel } from '../components/CedarPanel';
import { CodeBlock, Diff, PolicySplitDiff } from '../components/CodeBlock';
import { ProvenanceLine } from '../components/Inspector';
import { PageHeader } from './AccessRiskLedger';

const STATE_WORD: Record<string, { text: string; cls: string }> = {
  pass: { text: 'pass', cls: 'word-allow' },
  allow: { text: 'ALLOW', cls: 'word-allow' },
  deny: { text: 'deny', cls: 'word-deny' },
  skip: { text: 'skip', cls: 'word-muted' },
  indeterminate: { text: 'unknown', cls: 'word-warn' },
};

function IamWorkbenchPanel() {
  const { workbench, updateIam, evaluation: ev, inspect } = useApp();
  const [active, setActive] = useState<LayerId>('identity');
  const wb = workbench.iam;
  const layer = wb.layers[active];
  const broken = new Set(ev.diagnostics.map((d) => d.layer));
  const src = statementSource(wb, ev.winning);
  const statementLabel = ev.verdict === 'ALLOW' ? 'Winning statement' : 'Offending statement';
  const setTuple = (patch: Partial<TestTuple>) => updateIam((w) => ({ ...w, tuple: { ...w.tuple, ...patch } }));
  const editorId = `iam-editor-${active}`;

  return (
    <section className="card section" id="iam-workbench" aria-labelledby="iam-title" data-testid="iam-workbench">
      <div className="section-head">
        <h2 className="section-title" id="iam-title">
          AWS IAM policy evaluation
        </h2>
        <span className="section-note">Eight-step AWS order, then the SOD-001 to SOD-006 overlay. Actions match case-insensitively, resources case-sensitively; an unsupported condition operator returns INDETERMINATE.</span>
      </div>

      <div className="verdict" data-verdict={ev.verdict} aria-live="polite" data-testid="iam-verdict">
        <span className="verdict-word" data-testid="iam-verdict-word">
          {ev.verdict}
        </span>
        <p data-testid="iam-verdict-headline">{ev.headline}</p>
        {ev.guardrails.length > 0 && (
          <p className="mono" data-testid="iam-rules">
            {ev.guardrails.map((g) => g.rule).join(' ')}
          </p>
        )}
        {ev.verdict !== ev.awsVerdict && <p className="notice">AWS evaluation alone returns {ev.awsVerdict}; the guardrail overlay denies it.</p>}
        <ProvenanceLine label={statementLabel} p={ev.winning} testId="iam-provenance" />
        <div className="row">
          <button type="button" className="btn btn-sm" onClick={() => inspect({ kind: 'evaluation' })} data-testid="open-evaluation-inspector">
            Open in Inspector
          </button>
        </div>
      </div>

      {ev.diagnostics.length > 0 && (
        <div className="alert" role="alert" data-testid="iam-diagnostics">
          <strong>The engine could not read {ev.diagnostics.length === 1 ? 'one input' : `${ev.diagnostics.length} inputs`}.</strong>
          <ul>
            {ev.diagnostics.map((d, i) => (
              <li key={`${d.layer}-${i}`}>
                {d.layer === 'tuple' ? 'Test request' : LAYER_LABEL[d.layer]}: <code>{d.message.slice(0, 240)}</code>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="workbench">
        <div className="section" style={{ gap: 10 }}>
          <div className="layers" role="group" aria-label="Policy layers">
            {LAYER_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className="layer-tab"
                aria-pressed={active === id}
                data-enabled={wb.layers[id].enabled ? 'true' : 'false'}
                data-broken={broken.has(id) ? 'true' : 'false'}
                onClick={() => setActive(id)}
                data-testid={`layer-tab-${id}`}
              >
                <span className="layer-dot" aria-hidden="true" />
                {LAYER_LABEL[id].replace(/ \(.*\)$/, '')}
                <span className="sr-only">{wb.layers[id].enabled ? ', enabled' : ', disabled'}</span>
              </button>
            ))}
          </div>
          {active !== 'identity' && (
            <label className="check">
              <input
                type="checkbox"
                checked={layer.enabled}
                onChange={(e) => {
                  const enabled = e.currentTarget.checked;
                  updateIam((w) => ({ ...w, layers: { ...w.layers, [active]: { ...w.layers[active], enabled } } }));
                }}
                data-testid={`layer-toggle-${active}`}
              />
              Evaluate the {LAYER_LABEL[active].toLowerCase()}
            </label>
          )}
          <label className="field" htmlFor={editorId}>
            <span className="field-label">{LAYER_LABEL[active]} JSON</span>
          </label>
          <textarea
            id={editorId}
            className="textarea"
            rows={16}
            value={layer.text}
            onInput={(e) => {
              const text = e.currentTarget.value;
              updateIam((w) => ({ ...w, layers: { ...w.layers, [active]: { ...w.layers[active], text } } }));
            }}
            onChange={() => undefined}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            aria-invalid={broken.has(active)}
            data-testid="iam-editor"
          />
        </div>

        <div className="section" style={{ gap: 12 }}>
          <h3 className="sub-title">Test request</h3>
          <div className="tuple-grid">
            <label className="field wide">
              <span className="field-label">Principal ARN</span>
              <input className="input mono" value={wb.tuple.principalArn} onInput={(e) => setTuple({ principalArn: e.currentTarget.value })} onChange={() => undefined} spellCheck={false} autoComplete="off" data-testid="tuple-principal" />
            </label>
            <label className="field">
              <span className="field-label">Action</span>
              <input className="input mono" value={wb.tuple.action} onInput={(e) => setTuple({ action: e.currentTarget.value })} onChange={() => undefined} spellCheck={false} autoComplete="off" data-testid="tuple-action" />
            </label>
            <label className="field">
              <span className="field-label">Duration hours</span>
              <input className="input num" inputMode="decimal" value={wb.tuple.durationHours} onInput={(e) => setTuple({ durationHours: e.currentTarget.value })} onChange={() => undefined} autoComplete="off" data-testid="tuple-duration" />
            </label>
            <label className="field wide">
              <span className="field-label">Resource</span>
              <input className="input mono" value={wb.tuple.resource} onInput={(e) => setTuple({ resource: e.currentTarget.value })} onChange={() => undefined} spellCheck={false} autoComplete="off" data-testid="tuple-resource" />
            </label>
            <label className="field">
              <span className="field-label">Approver id</span>
              <input className="input mono" value={wb.tuple.approverId} onInput={(e) => setTuple({ approverId: e.currentTarget.value })} onChange={() => undefined} spellCheck={false} autoComplete="off" data-testid="tuple-approver" />
            </label>
            <label className="field">
              <span className="field-label">Principal status</span>
              <select className="select" value={wb.tuple.principalStatus} onChange={(e) => setTuple({ principalStatus: e.target.value as PrincipalStatus })} data-testid="tuple-status">
                <option value="active">active</option>
                <option value="suspended">suspended</option>
                <option value="terminated">terminated</option>
              </select>
            </label>
            <label className="field wide">
              <span className="field-label">Request context JSON (condition keys)</span>
              <textarea className="textarea" rows={7} value={wb.tuple.contextJson} onInput={(e) => setTuple({ contextJson: e.currentTarget.value })} onChange={() => undefined} spellCheck={false} autoComplete="off" data-testid="tuple-context" />
            </label>
          </div>

          <h3 className="sub-title">Evaluation trace</h3>
          <ol className="trace" data-testid="iam-trace">
            {ev.trace.map((t) => (
              <li key={`${t.step}-${t.label}`} data-state={t.state}>
                <span className="step">{t.step}</span>
                <span>
                  <span className="step-label">{t.label}</span>
                  <span className="note">{t.note}</span>
                </span>
                <span className={`word ${STATE_WORD[t.state].cls}`}>{STATE_WORD[t.state].text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {ev.guardrails.length > 0 && (
        <div className="section" style={{ gap: 8 }}>
          <h3 className="sub-title">Guardrails tripped</h3>
          <ul className="prose" style={{ margin: 0, paddingLeft: 18 }} data-testid="iam-guardrails">
            {ev.guardrails.map((g) => (
              <li key={g.rule}>
                <span className="mono word-deny">{g.rule}</span> {g.title}. {g.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      {ev.winning && src && (
        <div className="section" style={{ gap: 8 }}>
          <h3 className="sub-title">{statementLabel}</h3>
          <pre className="codeblock-pre" tabIndex={0} aria-label={`${statementLabel} source`} data-testid="iam-winning-source">
            <code>
              {src.before}
              <mark>{src.match}</mark>
              {src.after}
            </code>
          </pre>
        </div>
      )}

      {ev.synthesis && (
        <div className="section" data-testid="iam-synthesis">
          <h3 className="sub-title">Least-privilege replacement, 1 hour</h3>
          <PolicySplitDiff
            before={wb.layers[ev.winning?.layer ?? 'identity'].text}
            after={ev.synthesis.policyJson}
            beforeTitle={`Current ${LAYER_LABEL[ev.winning?.layer ?? 'identity'].toLowerCase()}`}
            afterTitle="Scoped 1h JIT policy"
            testId="iam-split-diff"
          />
          <h3 className="sub-title">Delta summary</h3>
          <Diff lines={ev.synthesis.diff} testId="iam-diff" />
          <CodeBlock title="IAM policy JSON" text={ev.synthesis.policyJson} testId="synth-policy" />
          <div className="two-col">
            <CodeBlock title="AWS CLI" text={ev.synthesis.cli} testId="synth-cli" />
            <CodeBlock title="Terraform" text={ev.synthesis.terraform} testId="synth-terraform" />
          </div>
        </div>
      )}
    </section>
  );
}

function SodPanel() {
  const { workbench, updateOkta, sod, filter } = useApp();
  const q = filter.trim().toLowerCase();
  const rows = useMemo(() => (q ? sod.rows.filter((r) => `${r.user.id} ${r.user.login}`.toLowerCase().includes(q)) : sod.rows), [sod.rows, q]);
  const cols = sod.pairs.length;
  return (
    <section className="card section" id="sod-workbench" aria-labelledby="sod-title" data-testid="sod-workbench">
      <div className="section-head">
        <h2 className="section-title" id="sod-title">
          Okta group rules and toxic-pair heatmap
        </h2>
        <span className="section-note num" aria-live="polite" data-testid="sod-summary">
          {sod.errors.length ? 'Waiting for valid JSON' : `${sod.violations} violation${sod.violations === 1 ? '' : 's'} across ${sod.users} users and ${cols} rules`}
        </span>
      </div>
      <p className="prose">
        Effective entitlements are direct groups, cloud actions, and groups assigned by active rules whose <code>conditions.people.groups.include</code> matches and{' '}
        <code>exclude</code> does not. Each user is resolved once, then every pair is two set lookups.
      </p>
      {sod.errors.length > 0 && (
        <div className="alert" role="alert" data-testid="sod-diagnostics">
          <ul>
            {sod.errors.map((e) => (
              <li key={e}>
                <code>{e.slice(0, 240)}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="two-col">
        <label className="field">
          <span className="field-label">Okta directory and group rules JSON</span>
          <textarea
            className="textarea"
            rows={14}
            value={workbench.okta.directory}
            onInput={(e) => updateOkta({ directory: e.currentTarget.value })}
            onChange={() => undefined}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={sod.errors.some((e) => /directory|users|rules/i.test(e))}
            data-testid="okta-editor"
          />
        </label>
        <label className="field">
          <span className="field-label">Toxic-pair rules JSON, [{'{'} id, a, b, severity {'}'}]</span>
          <textarea
            className="textarea"
            rows={14}
            value={workbench.okta.pairs}
            onInput={(e) => updateOkta({ pairs: e.currentTarget.value })}
            onChange={() => undefined}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={sod.errors.some((e) => /pair/i.test(e))}
            data-testid="pairs-editor"
          />
        </label>
      </div>
      {rows.length > 0 && cols > 0 && (
        <div className="heat-scroll" role="region" tabIndex={0} aria-label="Separation of duties heatmap, users by rule">
          <div
            className="heat"
            role="table"
            aria-label="Separation of duties heatmap"
            style={{ gridTemplateColumns: `var(--heat-user-column, minmax(220px, auto)) repeat(${cols}, minmax(112px, auto))` }}
            data-testid="sod-heatmap"
          >
            <div className="heat-row" role="row">
              <div className="heat-head heat-user heat-corner" role="columnheader">
                User
              </div>
              {sod.pairs.map((p) => (
                <div key={p.id} className="heat-head" role="columnheader" title={`${p.a} x ${p.b}`}>
                  {p.id}
                </div>
              ))}
            </div>
            {rows.map((r) => (
              <div key={r.user.id} className="heat-row" role="row" data-testid={`heat-row-${r.user.id}`}>
                <div className="heat-user" role="rowheader">
                  {r.user.login}
                </div>
                {r.cells.map((c) => (
                  <div
                    key={c.pair.id}
                    className="heat-cell"
                    role="cell"
                    data-state={c.state}
                    data-testid={`heat-${r.user.id}-${c.pair.id}`}
                    aria-label={`${r.user.login}, ${c.pair.id} ${c.pair.a} with ${c.pair.b}: ${c.state === 'violation' ? `violation, ${c.pair.severity}` : c.state === 'partial' ? 'holds one side' : 'clear'}`}
                    title={c.via.join(' + ') || 'neither side'}
                  >
                    {c.state === 'violation' ? c.pair.severity.toUpperCase() : c.state === 'partial' ? 'one side' : '·'}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function Evaluator() {
  return (
    <article className="folio" data-testid="view-evaluator">
      <PageHeader title="Policy & SoD Evaluator" fallback="Edit any policy and watch the verdict recompute in your browser." />
      <nav id="evaluator-nav" className="pills" aria-label="Policy workbenches">
        <a className="pill" href="#iam-workbench">AWS IAM</a>
        <a className="pill" href="#cedar-workbench">Cedar Policy</a>
        <a className="pill" href="#sod-workbench">Okta SoD</a>
      </nav>
      <IamWorkbenchPanel />
      <CedarPanel />
      <SodPanel />
    </article>
  );
}
