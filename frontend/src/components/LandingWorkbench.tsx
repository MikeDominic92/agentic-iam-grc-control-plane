import { useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { mockApi } from '../api/mockEngine';
import { DEFAULT_PROFILE, MAX_JIT_HOURS } from '../api/seedData';
import { buildBlastRadius, type BlastGraphModel } from '../lib/blastRadius';
import { CEDAR_PRESETS, SEED_CEDAR_POLICIES, evaluateCedar } from '../lib/cedarEvaluator';
import { WILDCARD_IDENTITY_POLICY, evaluateWorkbench, isWild, seedWorkbench, type EvaluationResult, type Synthesis } from '../lib/iamEvaluator';
import { followRoute } from '../lib/router';
import type { DetailLevel } from '../lib/storage';
import { connectedPaths, edgeClass, nodeLabels, nodeTone, shorten } from '../lib/zoneLabels';
import { IconAgent, IconHuman, IconShield } from './Glyphs';

export type WorkbenchMode = 'gate' | 'blast' | 'iam' | 'cedar';

type WorkbenchProps = {
  detailLevel: DetailLevel;
  mode: WorkbenchMode;
  onMode: (mode: WorkbenchMode) => void;
};

const scenarios = [
  { id: 'wildcard', label: 'AI bot asks for Full Admin', cedar: 1 },
  { id: 'scoped', label: 'Scoped 1-hour read-only grant', cedar: 0 },
  { id: 'duration', label: '8-hour standing request', cedar: 2 },
  { id: 'terminated', label: 'Departed employee request', cedar: 3 },
  { id: 'self-approval', label: 'Requester approves own ticket', cedar: 5 },
];
const principals = ['ag-02', 'ag-05', 'ag-06', 'h-01', 'h-06', 'h-17'];
const HOUR = 3600;

// The preview clock follows the grant even if the map replaces the gate.
function previewDeadline() {
  return Date.now() + HOUR * 1000;
}

function loadScenario(id: string) {
  const scenario = scenarios.find((s) => s.id === id)!;
  const iam = seedWorkbench();
  if (id === 'wildcard') iam.layers.identity.text = WILDCARD_IDENTITY_POLICY;
  if (id === 'duration') iam.tuple.durationHours = '8';
  if (id === 'terminated') iam.tuple.principalStatus = 'terminated';
  if (id === 'self-approval') iam.tuple.approverId = 'provisioning-agent';

  const preset = CEDAR_PRESETS[scenario.cedar].request;
  const request = { ...preset, context: { ...preset.context, durationHours: Number(iam.tuple.durationHours) } };
  return { id, iam, request, cedarText: SEED_CEDAR_POLICIES, expiresAt: id === 'scoped' ? previewDeadline() : null };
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
    expiresAt: previewDeadline(),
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

const columns = ['owner', 'principal', 'grant', 'target'];

function BlastDiagram({ graph, more }: { graph: BlastGraphModel; more: boolean }) {
  const [selected, setSelected] = useState('');
  const groups = columns.map((kind) => graph.nodes.filter((node) => node.kind === kind));
  // Let the drawing grow vertically for high fan-out grants. Keep every node
  // at 176 x 46 and align the shorter columns on the same center line.
  const height = Math.max(340, ...groups.map((group) => 34 + group.length * 54));
  const nodes = groups.flatMap((group, column) => {
    const gap = Math.min(80, (height - 88) / Math.max(1, group.length - 1));
    const start = (height - 20 - (group.length - 1) * gap) / 2;
    return group.map((node, i) => ({ node, ...nodeLabels(node, more), x: 4 + column * 232, y: start + i * gap }));
  });
  const byId = new Map(nodes.map((n) => [n.node.id, n]));
  const { node: active, primary: activeLabel, rawTag: activeTag } = byId.get(selected) ?? nodes.find(({ node }) => node.kind === 'principal')!;
  const connected = connectedPaths(graph.edges, active.id);
  return (
    <div className="lp-blast-graph">
      <div className="lp-blast-canvas" role="region" aria-label="Access paths" tabIndex={0}>
        <svg viewBox={`0 0 880 ${height}`} width={880} height={height}
          role="group" aria-label="Select a node to inspect its access">
          {['Owner', 'Principal', 'Grants', 'Targets & SoD'].map((label, i) =>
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
                className={edgeClass(edge, from.node, to.node)} data-kind={edge.kind}
                data-dimmed={!connected.links.has(edge.id)} data-conflict={edge.pair?.conflict}>
                <title>{more ? edge.label : `${from.primary} to ${to.primary}`}</title>
              </path>
            );
          })}
          {nodes.map(({ node, primary, rawTag, x, y }) => (
            <g role="button" className="blast-node" key={node.id} tabIndex={0} aria-label={`${primary} ${rawTag}`}
              aria-description={more ? `${node.label} · ${node.subtitle} · ${node.detail}` : undefined} aria-pressed={active.id === node.id}
              data-selected={active.id === node.id} data-dimmed={!connected.nodes.has(node.id)}
              data-tone={nodeTone(node)} onClick={() => setSelected(node.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelected(node.id);
                }
              }}>
              <title>{more ? `${node.label} · ${node.detail}` : `${primary} · ${rawTag}`}</title>
              <rect x={x} y={y} width={176} height={46} rx={8} />
              <circle cx={x + 12} cy={y + 23} r="3.5" />
              <text x={x + 94} y={y + (rawTag ? 20 : 28)} textAnchor="middle">{shorten(primary, 21)}</text>
              <text className="blast-subtitle" x={x + 94} y={y + 36} textAnchor="middle">{shorten(rawTag, 24)}</text>
            </g>
          ))}
        </svg>
      </div>
      <div className="lp-blast-detail" aria-live="polite">
        <strong>{activeLabel}</strong>
        {more ? <>{activeLabel !== active.label && <> · <code>{active.label}</code></>} · <code>{active.detail}</code>{active.subtitle && ` · ${active.subtitle}`}</>
          : activeTag && <> · {activeTag}</>}
        <div>{graph.simulation.plainSummary}</div>
      </div>
    </div>
  );
}

type Scenario = ReturnType<typeof loadScenario>;

function targets(graph: BlastGraphModel) {
  return graph.nodes.filter((node) => node.kind === 'target' && !node.pair);
}

// Path endpoints follow the centers of four equal rows on the left and three on the right.
const vaultLayout = [
  { label: 'AWS All Accounts (*)', plainLabel: 'All AWS accounts', tag: 'Wildcard *:*', path: 'M100 72 C44 72 64 30 0 30' },
  { label: 'AWS Account 210000000002', plainLabel: 'Platform & Data', tag: 'AWS ...0002', path: 'M100 96 C42 96 50 90 0 90' },
  { label: 'AWS Account 210000000003', plainLabel: 'Development', tag: 'AWS ...0003', path: 'M100 122 C42 122 50 150 0 150' },
  { label: 'AWS Account 210000000004', plainLabel: 'Sandbox', tag: 'AWS ...0004', path: 'M100 148 C46 148 64 210 0 210' },
  { label: 'AWS Prod 210000000001', plainLabel: 'Production', tag: 'AWS ...0001', path: 'M180 76 C236 76 216 40 280 40' },
  { label: 'Okta Corp', plainLabel: 'Employee sign-in', tag: 'Okta SSO', path: 'M180 108 C234 108 230 120 280 120' },
  { label: 'Entra Tenant', plainLabel: 'Microsoft directory', tag: 'Entra ID', path: 'M180 142 C236 142 216 200 280 200' },
];

function tiltVault({ currentTarget, clientX, clientY, pointerType }: PointerEvent<HTMLDivElement>) {
  if (pointerType === 'touch' || !window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
  const { left, top, width, height } = currentTarget.getBoundingClientRect();
  currentTarget.style.setProperty('--rx', `${5 - 10 * (clientY - top) / height}deg`);
  currentTarget.style.setProperty('--ry', `${10 * (clientX - left) / width - 5}deg`);
}

function resetVault({ currentTarget }: PointerEvent<HTMLDivElement>) {
  currentTarget.style.removeProperty('--rx');
  currentTarget.style.removeProperty('--ry');
}

function GateZones({ standing, scoped, allowed, remaining, more }: {
  standing: BlastGraphModel;
  scoped: BlastGraphModel;
  allowed: boolean;
  more: boolean;
  remaining: number | null;
}) {
  const { beforeTargets, afterTargets } = standing.simulation;
  const nodes = targets(standing);
  const reachable = new Set(targets(scoped).map((node) => node.id));
  const zones = vaultLayout.map(({ label, ...layout }) => {
    const node = nodes.find((target) => target.label === label)!;
    const offline = allowed && !reachable.has(node.id);
    const read = allowed && !offline && node.detail === 'AWS IAM';
    const status = !allowed ? 'WOULD EXPOSE' : offline ? 'SEALED' : read ? '1H READ' : 'SCOPED';
    const tone = !allowed ? 'drifting' : offline ? 'sealed' : 'scoped';
    return { ...node, ...layout, read, status, tone };
  });
  const [selectedZone, setSelectedZone] = useState(zones[0].id);
  const selected = zones.find((zone) => zone.id === selectedZone)!;
  const cards = zones.map(({ id, label, plainLabel, tag, detail, status, tone, read }) => (
    <button key={id} type="button" role="button" className="lp-zone-card" aria-pressed={selectedZone === id}
      aria-description={more ? `${label} · ${detail}` : detail} data-tone={tone} data-read={read} onClick={() => setSelectedZone(id)}>
      <strong>{plainLabel}</strong>
      {more && <code>{tag}</code>}
      <span className="lp-zone-status">{status}</span>
    </button>
  ));

  return (
    <div className="lp-zones">
      <div className="lp-request">
        <IconAgent size={18} />
        <h2>Provisioning Agent</h2>
        <span>Select a zone for details</span>
      </div>
      <div className="lp-vault-stage" data-testid="lp-radial-blast" role="group"
        aria-label="Cloud blast radius. Select a zone for details."
        onPointerMove={tiltVault} onPointerLeave={resetVault} onPointerCancel={resetVault}>
        <div className="lp-zone-bank">{cards.slice(0, 4)}</div>
        <div className="lp-vault-core">
          <svg className="lp-vault-conduits" viewBox="0 0 280 240" preserveAspectRatio="none" aria-hidden="true" fill="none">
            {zones.map(({ id, path, tone, read }) => (
              <g key={id} data-tone={tone} data-read={read}>
                <path d={path} className="lp-conduit-track" />
                <path d={path} className="lp-conduit-flow" />
              </g>
            ))}
          </svg>
          <div className="lp-vault-hardware" aria-hidden="true">
            <svg className="lp-vault-bezel" viewBox="0 0 200 200" fill="none" aria-hidden="true">
              <circle cx="100" cy="100" r="98" stroke="var(--rule-strong)" />
              <circle cx="100" cy="100" r="93" pathLength="120" stroke="var(--edge)" strokeWidth="5" strokeDasharray=".22 1.78" />
              <circle cx="100" cy="100" r="88" stroke="var(--rule-strong)" />
              <circle cx="100" cy="100" r="98" pathLength="100" stroke="var(--cobalt-stroke)" strokeWidth="2" strokeDasharray="4 21" strokeDashoffset="2" />
              <path d="M96 7h8l-4 5Z" fill="var(--accent)" />
            </svg>
            <img className="lp-vault-img-dark" src="/media/gate-3d/aegis-gate-dark.webp" alt="" aria-hidden="true" width={176} height={176} />
            <img className="lp-vault-img-light" src="/media/gate-3d/aegis-gate-light.webp" alt="" aria-hidden="true" width={176} height={176} />
          </div>
          <code className="lp-vault-status" data-tone={allowed ? 'scoped' : 'drifting'}>
            {more && `${standing.identityId} · `}{allowed ? afterTargets : beforeTargets} of {beforeTargets}{!more && ' zones'}
            {allowed ? ` · ${formatExpiry(remaining ?? HOUR)}` : more ? ' would expose' : ' · blocked'}
          </code>
        </div>
        <div className="lp-zone-bank">{cards.slice(4)}</div>
      </div>
      <div className="lp-zone-detail" aria-live="polite" aria-atomic="true">
        <strong>{selected.plainLabel}</strong>{more && <> · <code>{selected.label}</code></>} · {selected.detail} · <span data-tone={selected.tone}>{selected.status}</span>
      </div>
    </div>
  );
}

function useRemaining(expiresAt: number | null) {
  const [remaining, setRemaining] = useState(HOUR);
  useEffect(() => {
    if (expiresAt === null) return;
    const update = () => {
      const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) window.clearInterval(timer);
    };
    const timer = window.setInterval(update, 1000);
    update();
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  return expiresAt === null ? null : remaining;
}

function formatExpiry(seconds: number) {
  return new Date(seconds * 1000).toISOString().slice(11, 19);
}

function Expiry({ remaining }: { remaining: number | null }) {
  return (
    <div className="lp-expiry">
      <svg width="48" height="48" viewBox="0 0 48 48" fill="none" strokeWidth="4" aria-hidden="true">
        <circle cx="24" cy="24" r="20" stroke="var(--track)" />
        <circle cx="24" cy="24" r="20" stroke={remaining !== null ? 'var(--emerald)' : 'var(--amber)'}
          pathLength={HOUR} strokeDasharray={HOUR} strokeDashoffset={HOUR - (remaining ?? HOUR)} />
        <path d="M24 13v11l7 4" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div>
        <code>{remaining !== null ? formatExpiry(remaining) : 'No expiry'}</code>
        <span>1h default · {MAX_JIT_HOURS}h policy max</span>
      </div>
    </div>
  );
}

function PolicyDrawer({ mode, onMode, detailLevel, scenario, setScenario, evaluation, cedarAction }: WorkbenchProps & {
  scenario: Scenario;
  setScenario: (scenario: Scenario) => void;
  evaluation: EvaluationResult;
  cedarAction: string;
}) {
  const { iam, cedarText } = scenario;
  const { tuple } = iam;
  const editingCedar = mode === 'cedar';
  const open = editingCedar || mode === 'iam';

  function edit(text: string) {
    if (editingCedar) setScenario({ ...scenario, cedarText: text });
    else setScenario({ ...scenario, iam: { ...iam, layers: { ...iam.layers, identity: { ...iam.layers.identity, text } } } });
  }

  return (
    <details className="lp-eng-drawer" open={open} onToggle={(event) => {
      if (event.currentTarget.open !== open) onMode(open ? 'gate' : 'iam');
    }}>
      <summary data-testid="lp-toggle-code">
        {detailLevel === 'more' ? 'Inspect live AWS IAM JSON, Cedar policy, and 1-hour diff' : 'Inspect technical policy JSON and 1-hour diff'}
      </summary>
      <div className="lp-editor-grid">
        <div className="lp-eval-editor">
          <div className="lp-editor-bar">
            <div role="tablist" className="lp-seg" aria-label="Policy language" onKeyDown={onTabKey}>
              <button role="tab" id="lp-iam" aria-controls="lp-document" aria-selected={!editingCedar} tabIndex={editingCedar ? -1 : 0} onClick={() => onMode('iam')}>AWS IAM JSON</button>
              <button role="tab" id="lp-cedar" aria-controls="lp-document" aria-selected={editingCedar} tabIndex={editingCedar ? 0 : -1} onClick={() => onMode('cedar')}>Cedar policy</button>
            </div>
            <code>{editingCedar ? cedarAction : tuple.action}</code>
          </div>
          <div role="tabpanel" id="lp-document" aria-labelledby={editingCedar ? 'lp-cedar' : 'lp-iam'}>
            <textarea className="lp-code-input" spellCheck={false} aria-label="Live policy document" data-testid="lp-policy-editor"
              key={scenario.id + editingCedar} value={editingCedar ? cedarText : iam.layers.identity.text} onChange={(e) => edit(e.target.value)} />
          </div>
        </div>
        <div className="lp-remedy">
          {evaluation.synthesis && (
            <div className="lp-diff" role="region" aria-label="Synthesized one-hour policy changes">
              {evaluation.synthesis.diff.map(({ sign, text }, index) => (
                <code key={index} data-sign={sign}>{sign} {text}</code>
              ))}
            </div>
          )}
          <dl className="lp-scope">
            <dt>IAM resource</dt><dd><code>{tuple.resource}</code></dd>
            <dt>Duration</dt><dd>{tuple.durationHours}h</dd>
            <dt>Principal</dt><dd>{tuple.principalStatus}</dd>
            <dt>Approver</dt><dd>{tuple.approverId}</dd>
            {evaluation.winning && <><dt>Statement</dt><dd><code>{evaluation.winning.sid}</code></dd></>}
          </dl>
          <a href="/console?tab=evaluator" onClick={followRoute}>Inspect Terraform and CLI</a>
        </div>
      </div>
    </details>
  );
}

export function LandingWorkbench({ mode, onMode, detailLevel }: WorkbenchProps) {
  const more = detailLevel === 'more';
  const blast = mode === 'blast';
  const [scenario, setScenario] = useState(() => loadScenario('wildcard'));
  const [principal, setPrincipal] = useState('ag-02');
  const [simulate1h, setSimulation] = useState(false);
  const [hopDepth, setHops] = useState<1 | 2>(2);
  const identities = useMemo(() => mockApi.identities(DEFAULT_PROFILE), []);
  // Keep both full paths for the gate, independent of the map's principal and hop depth.
  const standing = useMemo(() => buildBlastRadius(identities, 'ag-02'), [identities]);
  const scoped = useMemo(() => buildBlastRadius(identities, 'ag-02', { simulate1h: true }), [identities]);
  const graph = useMemo(() => {
    if (principal === 'ag-02' && hopDepth === 2) return simulate1h ? scoped : standing;
    return buildBlastRadius(identities, principal, { simulate1h, hopDepth });
  }, [identities, principal, simulate1h, hopDepth, standing, scoped]);
  const { beforeTargets, afterTargets, riskBefore, riskAfter, wildcardRemoved } = graph.simulation;

  const { iam, cedarText, request } = scenario;
  const evaluation = useMemo(() => evaluateWorkbench(iam), [iam]);
  const wildcard = evaluation.winning && isWild(evaluation.winning.pattern) ? evaluation.winning.pattern : null;
  const cedarAction = wildcard ?? iam.tuple.action;
  const cedar = useMemo(() => evaluateCedar(cedarText, { ...request, action: cedarAction }), [cedarText, request, cedarAction]);
  const allowed = evaluation.verdict === 'ALLOW' && cedar.verdict === 'ALLOW';
  const rule = evaluation.guardrails[0] ?? cedar.guardrails[0];
  const guardrail = evaluation.guardrails.map(g => g.rule).join(', ');
  const cedarVerdict = cedar.matchedForbids.length ? 'FORBID matched' : cedar.verdict;
  const errors = [...evaluation.diagnostics.map((item) => item.message), ...cedar.errors];
  const fix = evaluation.synthesis;
  const approver = identities.identities.find((i) => i.principal_type === 'human' && i.email.split('@')[0] === iam.tuple.approverId);
  const gate = standing.simulation;
  const remaining = useRemaining(!blast && allowed ? scenario.expiresAt : null);

  return (
    <div id="workbench" className="lp-stage" data-testid="lp-workbench" data-gate-state={(blast ? simulate1h : allowed) ? 'scoped' : 'locked'}>
      <div className="lp-stage-bar">
        <div role="tablist" aria-label="Workbench mode" className="lp-seg" onKeyDown={onTabKey}>
          <button role="tab" id="lp-guardrail" data-testid="lp-mode-guardrail" aria-controls="lp-result" aria-selected={!blast} tabIndex={blast ? -1 : 0} onClick={() => onMode('gate')}>Access gate</button>
          <button role="tab" id="lp-blast" data-testid="lp-mode-blast" aria-controls="lp-result" aria-selected={blast} tabIndex={blast ? 0 : -1} onClick={() => onMode('blast')}>Blast radius map</button>
        </div>
        {!blast ? <>
          <label className="lp-inline-field"><span>Scenario</span>
            <select className="lp-select" data-testid="lp-scenario-select" value={scenario.id} onChange={(e) => setScenario(loadScenario(e.target.value))}>
              {scenarios.map((s) => <option value={s.id} key={s.id}>{s.label}{more && s.id === 'wildcard' && ' *:*'}</option>)}
            </select>
          </label>
          <span className="lp-pill lp-verdict" data-tone={allowed ? 'scoped' : 'protected'} aria-live="polite">
            {allowed ? '1H READ · ALLOW' : more ? `PROTECTED · Blocked by ${rule?.rule ?? 'POLICY'}` : 'PROTECTED · Blocked before grant'}
          </span>
        </> : <>
          <label className="lp-inline-field">Principal
            <select className="lp-select" data-testid="lp-blast-principal" value={principal} onChange={(e) => setPrincipal(e.target.value)}>
              {principals.map((id) => <option value={id} key={id}>{identities.identities.find((i) => i.id === id)?.display_name}</option>)}
            </select>
          </label>
          <div role="group" aria-label="Access simulation" className="lp-seg">
            <button aria-pressed={!simulate1h} onClick={() => setSimulation(false)}>Current standing</button>
            <button aria-pressed={simulate1h} data-testid="lp-blast-sim-toggle" onClick={() => setSimulation(true)}>{more ? 'Simulate 1h JIT' : 'Simulate 1h read'}</button>
          </div>
          <div role="group" aria-label="Path depth" className="lp-seg">
            <button aria-pressed={hopDepth === 1} data-testid="lp-blast-hop-1" onClick={() => setHops(1)}>1-Hop</button>
            <button aria-pressed={hopDepth === 2} data-testid="lp-blast-hop-2" onClick={() => setHops(2)}>2-Hop</button>
          </div>
        </>}
      </div>
      <div role="tabpanel" id="lp-result" aria-labelledby={blast ? 'lp-blast' : 'lp-guardrail'}>
        {blast ? <>
          <div className="lp-blast-metrics" aria-live="polite">
            <div>Reachable zones<strong>{simulate1h ? afterTargets : beforeTargets}</strong></div>
            <div>Estimated risk score<strong>{simulate1h ? riskAfter : riskBefore}</strong></div>
            <div>Wildcards removed<strong>{simulate1h ? wildcardRemoved : 0}</strong></div>
          </div>
          <BlastDiagram graph={graph} more={more} />
        </> : <>
          <div className="lp-gate-grid">
            <GateZones standing={standing} scoped={scoped} allowed={allowed} remaining={remaining} more={more} />
            <div className="lp-decision">
              <div className="lp-exposure">
                <div>
                  <h3>{allowed ? 'Read-only access prepared' : 'Administrator access blocked'}</h3>
                  <p>{allowed
                    ? <>{gate.beforeTargets - gate.afterTargets} broad AWS zones sealed · <span className="lp-nowrap">Risk {gate.riskAfter} / 100</span> · Human approval pending</>
                    : <>AI agent requested full company access · <span className="lp-nowrap">Risk {gate.riskBefore} / 100</span></>}</p>
                </div>
                <div className="lp-exposure-count">
                  <strong data-tone={allowed ? 'scoped' : 'drifting'}>{allowed ? gate.afterTargets : gate.beforeTargets} of {gate.beforeTargets}</strong>
                  <span className="lp-exposure-unit">{allowed ? 'zones scoped for 1-hour read' : 'zones this request would reach'}</span>
                </div>
              </div>
              <div className="lp-review">
                <h3>Human peer approval</h3>
                <div className="lp-approver">
                  <IconHuman size={18} />
                  <span>{approver?.display_name ?? 'Requester'} · {allowed ? approver?.title ?? 'Peer review' :
                    wildcard ? 'Not approvable (wildcard blocked)' : 'Not approvable (blocked by safety check)'}</span>
                  <span className="lp-pill" data-tone={allowed ? 'drifting' : 'neutral'}>{allowed ? 'PENDING' : 'NOT APPROVABLE'}</span>
                </div>
                <div className="lp-dual" aria-live="polite">
                  {more && <div>AWS IAM baseline<strong data-tone={evaluation.awsVerdict !== 'ALLOW' ? 'locked' : allowed ? 'scoped' : 'drifting'}>{evaluation.awsVerdict}</strong></div>}
                  <div>
                    {more ? (guardrail ? `Guardrail (${guardrail})` : 'Guardrail') : 'Cloud request'}
                    <strong data-testid="lp-iam-verdict" data-tone={!more ? 'protected' : evaluation.verdict === 'ALLOW' ? 'scoped' : 'locked'}>
                      {more ? evaluation.verdict : allowed ? 'Allowed (1h read)' : 'Blocked before grant'}
                    </strong>
                  </div>
                  <div>
                    {more ? 'Cedar policy' : 'Policy rule check'}
                    <strong data-testid="lp-cedar-verdict" data-tone={!more ? 'protected' : cedar.verdict === 'ALLOW' ? 'scoped' : 'locked'}>
                      {more ? cedarVerdict : allowed ? 'Approved by rule' : wildcard ? 'Wildcard blocked' : 'Rule blocked'}
                    </strong>
                  </div>
                </div>
                <div className="lp-provenance">
                  <IconShield />
                  <span>{rule ? <>{more && <><code>{rule.rule}</code> </>}Rule enforced: {!more && wildcard ? 'wildcard grants blocked' : rule.title.toLowerCase()}</>
                    : allowed ? `All six ${more ? 'guardrails' : 'safety checks'} pass. Ready for human approval.`
                    : !more ? 'Rule enforced: this request did not pass the safety checks.'
                    : evaluation.verdict !== 'ALLOW' ? evaluation.headline : cedar.plainSummary}</span>
                </div>
                {!!errors.length && <div role="alert" data-tone="locked">{errors.join(' ')}</div>}
              </div>
              <div className="lp-grant">
                <Expiry remaining={remaining} />
                {fix && !allowed
                  ? <button type="button" className="lp-btn lp-btn-primary" data-testid="lp-apply-fix" onClick={() => setScenario(applyScope(scenario, fix))}>Apply 1-hour read-only grant</button>
                  : <button type="button" className="lp-btn" data-testid="lp-reset-wildcard" onClick={() => setScenario(loadScenario('wildcard'))}>{more ? 'Restore *:* wildcard test' : 'Restore full-admin request'}</button>}
              </div>
            </div>
          </div>
          <PolicyDrawer mode={mode} onMode={onMode} detailLevel={detailLevel} scenario={scenario} setScenario={setScenario} evaluation={evaluation} cedarAction={cedarAction} />
        </>}
      </div>
    </div>
  );
}
