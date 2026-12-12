import React, { Suspense, useMemo, useState, type KeyboardEvent } from 'react';
import { mockApi } from '../api/mockEngine';
import { DEFAULT_PROFILE } from '../api/seedData';
import { buildBlastRadius, type BlastGraphModel, type BlastNode } from '../lib/blastRadius';
import { CEDAR_PRESETS, SEED_CEDAR_POLICIES, evaluateCedar, type CedarEvalResult } from '../lib/cedarEvaluator';
import { WILDCARD_IDENTITY_POLICY, evaluateWorkbench, seedWorkbench, type EvaluationResult, type Synthesis, type TestTuple } from '../lib/iamEvaluator';
import { followRoute } from '../lib/router';
import type { Theme } from '../lib/url';
import type { VaultStage3DProps } from './VaultStage3D';

const VaultStage3D = React.lazy(() => import('./VaultStage3D'));

const scenarios = [
  { id: 'wildcard', label: 'Provisioning agent requests *:* wildcard', cedar: 1 },
  { id: 'scoped', label: 'Scoped 1h billing bucket read', cedar: 0 },
  { id: 'duration', label: 'Standing 8h access request', cedar: 2 },
  { id: 'terminated', label: 'Departed employee requests S3 read', cedar: 3 },
  { id: 'self-approval', label: 'Requester approves own grant', cedar: 5 },
];
const principals = ['ag-02', 'ag-05', 'ag-06', 'h-01', 'h-06', 'h-17'];

function loadScenario(id: string) {
  const scenario = scenarios.find((s) => s.id === id)!;
  const iam = seedWorkbench();
  if (id === 'wildcard') iam.layers.identity.text = WILDCARD_IDENTITY_POLICY;
  if (id === 'duration') iam.tuple.durationHours = '8';
  if (id === 'terminated') iam.tuple.principalStatus = 'terminated';
  if (id === 'self-approval') iam.tuple.approverId = 'provisioning-agent';

  const preset = CEDAR_PRESETS[scenario.cedar].request;
  const request = { ...preset, context: { ...preset.context, durationHours: Number(iam.tuple.durationHours) } };
  return { id, iam, request, cedarText: SEED_CEDAR_POLICIES };
}

function applyScope(scenario: ReturnType<typeof loadScenario>, fix: Synthesis) {
  // The local IAM evaluator supports numeric comparisons but not date operators.
  // Evaluate the same open interval one second after its lower bound.
  const start = Date.parse(fix.notBefore) / 1000;
  const end = Date.parse(fix.notAfter) / 1000;
  const scope = { Action: fix.actions, Resource: fix.resource };
  const text = JSON.stringify({
    Version: '2012-10-17',
    Statement: [
      { Sid: 'AegisJitScoped1h', Effect: 'Allow', ...scope, Condition: { NumericLessThan: { 'aws:EpochTime': end } } },
      { Sid: 'BeforeWindow', Effect: 'Deny', ...scope, Condition: { NumericLessThanEquals: { 'aws:EpochTime': start } } },
    ],
  }, null, 2);
  // Scoping must preserve the requester, approver, employment status and any Cedar edits.
  const { iam, request } = scenario;
  const contextJson = JSON.stringify({ ...JSON.parse(iam.tuple.contextJson), 'aws:EpochTime': start + 1 });
  return {
    ...scenario,
    id: ['terminated', 'self-approval'].includes(scenario.id) ? scenario.id : 'scoped',
    iam: {
      layers: { ...iam.layers, identity: { ...iam.layers.identity, text } },
      tuple: { ...iam.tuple, durationHours: '1', contextJson },
    },
    request: { ...request, action: iam.tuple.action, context: { ...request.context, durationHours: 1 } },
  };
}

export function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  const vertical = event.currentTarget.ariaOrientation === 'vertical';
  const rowSize = vertical && tabs[0].offsetTop === tabs[1].offsetTop ? 3 : 1;
  let next: number;
  if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = tabs.length - 1;
  else if (vertical && event.key === 'ArrowDown') next = (index + rowSize) % tabs.length;
  else if (vertical && event.key === 'ArrowUp') next = (index + tabs.length - rowSize) % tabs.length;
  else if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
  else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
  else return;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}

function VaultBay(props: VaultStage3DProps) {
  const { theme, state, stateLabel, ruleCode } = props;
  return (
    <div className="lp-vault-bay" data-state={state}>
      <div className="lp-vault-viewport">
        <img src={theme === 'dark' ? '/art/vault-hero-dark.webp' : '/art/vault-hero-light.webp'}
          alt="Machined titanium vault aperture with cobalt sapphire optical core and crimson-to-emerald mechanical lock"
          className="lp-vault-poster" width={1600} height={900} decoding="async" />
        <Suspense fallback={null}><VaultStage3D {...props} /></Suspense>
      </div>
      <div className="lp-vault-readout" aria-live="polite">
        <strong data-tone={state}>{stateLabel}</strong>
        <code>{ruleCode ?? (state === 'scoped' ? '1h JIT' : state === 'locked' ? 'Denied' : 'Review')}</code>
      </div>
    </div>
  );
}

interface VerdictProps {
  iam: EvaluationResult;
  cedar: CedarEvalResult;
  tuple: TestTuple;
  apply: (fix: Synthesis) => void;
}

function Verdict({ iam, cedar, tuple, apply }: VerdictProps) {
  const rule = iam.guardrails[0] ?? cedar.guardrails[0];
  const source = iam.guardrails[0]?.provenance;
  const errors = [...iam.diagnostics.map((item) => item.message), ...cedar.errors];
  const fix = iam.synthesis;
  return (
    <div className="lp-eval-verdict">
      <div className="lp-dual" aria-live="polite">
        <div>AWS IAM engine<strong data-testid="lp-iam-verdict" data-tone={iam.verdict === 'ALLOW' ? 'scoped' : 'locked'}>{iam.verdict}</strong></div>
        <div>Cedar policy engine<strong data-testid="lp-cedar-verdict" data-tone={cedar.verdict === 'ALLOW' ? 'scoped' : 'locked'}>{cedar.verdict}</strong></div>
      </div>
      <div className="lp-provenance">
        {errors.length > 0 && <div role="alert" data-tone="locked">{errors.join(' ')}</div>}
        {rule ? <>
          <strong><code data-tone="locked">{rule.rule}</code> {rule.title}</strong>
          {source ? <code>{source.policy} -&gt; {source.sid} -&gt; <span>{source.field} {source.pattern}</span></code> : <span>{rule.detail}</span>}
        </> : iam.verdict !== 'ALLOW' ? iam.headline : cedar.verdict !== 'ALLOW' ? cedar.plainSummary :
          <strong data-tone="scoped">All six guardrails pass. Ready for human approval.</strong>}
      </div>
      <div className="lp-remedy">
        {fix && (
          <div className="lp-diff" tabIndex={0} role="region" aria-label="Synthesized one-hour policy changes">
            {fix.diff.map(({ sign, text }, index) => (
              <code key={index} data-sign={sign}>{sign} {text}</code>
            ))}
          </div>
        )}
        {!fix && (
          <dl className="lp-scope">
            <dt>IAM resource</dt><dd><code>{tuple.resource}</code></dd>
            <dt>Duration</dt><dd>{tuple.durationHours}h</dd>
            <dt>Principal</dt><dd>{tuple.principalStatus}</dd>
            <dt>Approver</dt><dd>{tuple.approverId}</dd>
            {iam.winning && <><dt>Statement</dt><dd><code>{iam.winning.sid}</code></dd></>}
          </dl>
        )}
        <div className="lp-actions">
          {fix && <button type="button" className="lp-btn" data-testid="lp-apply-fix" onClick={() => apply(fix)}>Apply 1h scoped policy</button>}
          <a href="/console?tab=evaluator" onClick={followRoute}>Inspect Terraform and CLI</a>
        </div>
      </div>
    </div>
  );
}

const columns = ['owner', 'principal', 'grant', 'target'];
function shorten(text: string) {
  const account = /^AWS (Account|Prod) (\d{12})$/.exec(text);
  if (account) return (account[1] === 'Prod' ? 'Prod ' : 'AWS ') + account[2];
  return text.length > 18 ? text.slice(0, 17) + '…' : text;
}

function nodeTone(node: BlastNode) {
  if (node.kind === 'target' && node.pair) return 'drifting';
  if (node.kind === 'grant') return node.wildcard ? 'locked' : node.simulated ? 'scoped' : undefined;
}

function BlastDiagram({ graph }: { graph: BlastGraphModel }) {
  const [selected, setSelected] = useState('');
  const groups = columns.map((kind) => graph.nodes.filter((node) => node.kind === kind));
  // Let the drawing grow vertically for high fan-out grants. Keep every node
  // at 176 x 46 and align the shorter columns on the same center line.
  const height = Math.max(340, ...groups.map((group) => 34 + group.length * 54));
  const nodes = groups.flatMap((group, column) => {
    const gap = Math.min(80, (height - 88) / Math.max(1, group.length - 1));
    const start = (height - 20 - (group.length - 1) * gap) / 2;
    return group.map((node, i) => ({ node, x: 4 + column * 232, y: start + i * gap }));
  });
  const byId = new Map(nodes.map((n) => [n.node.id, n]));
  const active = byId.get(selected)?.node ?? nodes.find(({ node }) => node.kind === 'principal')!.node;
  return (
    <div className="lp-blast-graph">
      <div className="lp-blast-canvas" role="region" aria-label="Access paths" tabIndex={0}>
        <svg viewBox="0 0 880 340" preserveAspectRatio="xMinYMin meet" width={880} height={height}
          role="group" aria-label="Select a node to inspect its access">
          {['Owner', 'Principal', 'Grants', 'Targets and SoD'].map((label, i) =>
            <text key={label} x={92 + i * 232} y={19} textAnchor="middle">{label}</text>)}
          {graph.edges.map((edge) => {
            const from = byId.get(edge.from)!;
            const to = byId.get(edge.to)!;
            const x = from.x + 176;
            const y = from.y + 23;
            const end = to.y + 23;
            const mid = (x + to.x) / 2;
            return (
              <path key={edge.id} d={`M${x},${y} C${mid},${y} ${mid},${end} ${to.x},${end}`}
                data-kind={edge.kind} data-tone={nodeTone(to.node) ?? nodeTone(from.node)}
                fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray={edge.pair ? '5 4' : undefined} />
            );
          })}
          {nodes.map(({ node, x, y }) => (
            <g role="button" key={node.id} tabIndex={0} aria-label={`${shorten(node.label)} ${shorten(node.subtitle)}`}
              aria-description={`${node.label} · ${node.subtitle} · ${node.detail}`} aria-pressed={active.id === node.id}
              data-tone={nodeTone(node)} onClick={() => setSelected(node.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelected(node.id);
                }
              }}>
              <title>{node.label} · {node.detail}</title>
              <rect x={x} y={y} width={176} height={46} rx={8} />
              <text x={x + 88} y={y + 19} textAnchor="middle">{shorten(node.label)}</text>{' '}
              <text x={x + 88} y={y + 36} textAnchor="middle">{shorten(node.subtitle)}</text>
            </g>
          ))}
        </svg>
      </div>
      <div className="lp-blast-detail" aria-live="polite">
        <strong>{active.label}</strong> · <code>{active.detail}</code> {active.subtitle && ` · ${active.subtitle}`}
        <div>{graph.simulation.plainSummary}</div>
      </div>
    </div>
  );
}

function blastState(graph: BlastGraphModel): Omit<VaultStage3DProps, 'theme'> {
  const principal = graph.nodes.find((node) => node.kind === 'principal');
  if (principal?.status === 'terminated') return { state: 'locked', ruleCode: 'SOD-004', stateLabel: 'Departed principal' };
  const wildcard = graph.nodes.find((node) => node.kind === 'grant' && node.wildcard);
  if (wildcard) return { state: 'locked', ruleCode: 'SOD-001', stateLabel: 'Standing wildcard active' };
  for (const node of graph.nodes) {
    if (node.kind === 'target' && node.pair?.conflict === 'violation') {
      return { state: 'locked', ruleCode: node.pair.ruleId, stateLabel: 'Conflicting duties held' };
    }
  }
  if (graph.nodes.some((node) => node.kind === 'grant' && node.simulated)) return { state: 'scoped', stateLabel: 'Bounded 1h detent active' };
  const admin = graph.nodes.some((node) => node.kind === 'grant' && node.grant.privilege === 'admin' && node.grant.grant_type === 'standing');
  return { state: 'drifting', stateLabel: admin ? 'Standing admin access' : 'Check conflicting duties' };
}

export function LandingWorkbench({ theme }: { theme: Theme }) {
  const [blast, setBlast] = useState(false);
  const [editingCedar, setEditingCedar] = useState(false);
  const [scenario, setScenario] = useState(() => loadScenario('wildcard'));
  const [principal, setPrincipal] = useState('ag-02');
  const [simulate1h, setSimulation] = useState(false);
  const [hopDepth, setHops] = useState<1 | 2>(2);
  const identities = useMemo(() => mockApi.identities(DEFAULT_PROFILE), []);
  // Hop depth changes the drawing only. A conflict on a hidden target still locks the gate.
  const exposure = useMemo(() => buildBlastRadius(identities, principal, { simulate1h, hopDepth: 2 }), [identities, principal, simulate1h]);
  const graph = useMemo(() => hopDepth === 2 ? exposure : buildBlastRadius(identities, principal, { simulate1h, hopDepth }),
    [exposure, identities, principal, simulate1h, hopDepth]);
  const { beforeTargets, afterTargets, riskBefore, riskAfter, wildcardRemoved } = graph.simulation;
  const { iam, cedarText, request } = scenario;
  const evaluation = useMemo(() => evaluateWorkbench(iam), [iam]);
  const cedar = useMemo(() => evaluateCedar(cedarText, request), [cedarText, request]);
  const ruleCode = evaluation.guardrails[0]?.rule ?? cedar.guardrails[0]?.rule;
  const allowed = evaluation.verdict === 'ALLOW' && cedar.verdict === 'ALLOW';
  const vault: VaultStage3DProps = blast
    ? { theme, ...blastState(exposure), riskScore: simulate1h ? riskAfter : riskBefore }
    : { theme, ruleCode, state: allowed ? 'scoped' : 'locked',
        stateLabel: allowed ? 'Bounded 1h detent active' : ruleCode ? `Gate locked by ${ruleCode}` : 'Gate locked by policy' };

  function edit(text: string) {
    if (editingCedar) setScenario({ ...scenario, cedarText: text });
    else setScenario({ ...scenario, iam: { ...iam, layers: { ...iam.layers, identity: { ...iam.layers.identity, text } } } });
  }

  return (
    <div id="workbench" className="lp-stage" data-testid="lp-workbench">
      <div className="lp-stage-bar">
        <div role="tablist" aria-label="Workbench mode" className="lp-seg" onKeyDown={onTabKey}>
          <button role="tab" id="lp-guardrail" data-testid="lp-mode-guardrail" aria-controls="lp-result" aria-selected={!blast} tabIndex={blast ? -1 : 0} onClick={() => setBlast(false)}>Guardrail evaluator</button>
          <button role="tab" id="lp-blast" data-testid="lp-mode-blast" aria-controls="lp-result" aria-selected={blast} tabIndex={blast ? 0 : -1} onClick={() => setBlast(true)}>Blast radius scope</button>
        </div>
        {!blast ? (
          <label className="lp-inline-field">Scenario
            <select className="lp-select" data-testid="lp-scenario-select" value={scenario.id} onChange={(e) => setScenario(loadScenario(e.target.value))}>
              {scenarios.map((s) => <option value={s.id} key={s.id}>{s.label}</option>)}
            </select>
          </label>
        ) : <>
          <label className="lp-inline-field">Principal
            <select className="lp-select" data-testid="lp-blast-principal" value={principal} onChange={(e) => setPrincipal(e.target.value)}>
              {principals.map((id) => <option value={id} key={id}>{identities.identities.find((i) => i.id === id)?.display_name}</option>)}
            </select>
          </label>
          <div role="group" aria-label="Access simulation" className="lp-seg">
            <button aria-pressed={!simulate1h} onClick={() => setSimulation(false)}>Current standing</button>
            <button aria-pressed={simulate1h} data-testid="lp-blast-sim-toggle" onClick={() => setSimulation(true)}>Simulate 1h JIT</button>
          </div>
          <div role="group" aria-label="Path depth" className="lp-seg">
            <button aria-pressed={hopDepth === 1} data-testid="lp-blast-hop-1" onClick={() => setHops(1)}>1-Hop</button>
            <button aria-pressed={hopDepth === 2} data-testid="lp-blast-hop-2" onClick={() => setHops(2)}>2-Hop</button>
          </div>
        </>}
      </div>
      <div role="tabpanel" id="lp-result" aria-labelledby={blast ? 'lp-blast' : 'lp-guardrail'} className={blast ? 'lp-blast-pane' : 'lp-eval-grid'}>
        {blast && (
          <div className="lp-blast-metrics" aria-live="polite">
            <div>Reachable zones<strong>{simulate1h ? afterTargets : beforeTargets}</strong></div>
            <div>Estimated risk score<strong>{simulate1h ? riskAfter : riskBefore}</strong></div>
            <div>Wildcards removed<strong>{simulate1h ? wildcardRemoved : 0}</strong></div>
          </div>
        )}
        <VaultBay {...vault} />
        {blast ? <BlastDiagram graph={graph} /> : <>
          <div className="lp-eval-editor">
            <div className="lp-editor-bar">
              <div role="tablist" className="lp-seg" aria-label="Policy language" onKeyDown={onTabKey}>
                <button role="tab" id="lp-iam" aria-controls="lp-document" aria-selected={!editingCedar} tabIndex={editingCedar ? -1 : 0} onClick={() => setEditingCedar(false)}>AWS IAM JSON</button>
                <button role="tab" id="lp-cedar" aria-controls="lp-document" aria-selected={editingCedar} tabIndex={editingCedar ? 0 : -1} onClick={() => setEditingCedar(true)}>Cedar policy</button>
              </div>
              <code>{editingCedar ? request.action : iam.tuple.action}</code>
            </div>
            <div role="tabpanel" id="lp-document" aria-labelledby={editingCedar ? 'lp-cedar' : 'lp-iam'}>
              <textarea className="lp-code-input" spellCheck={false} aria-label="Live policy document" data-testid="lp-policy-editor"
                key={scenario.id + editingCedar} value={editingCedar ? cedarText : iam.layers.identity.text} onChange={(e) => edit(e.target.value)} />
            </div>
          </div>
          <Verdict iam={evaluation} cedar={cedar} tuple={iam.tuple} apply={(fix) => setScenario(applyScope(scenario, fix))} />
        </>}
      </div>
    </div>
  );
}
