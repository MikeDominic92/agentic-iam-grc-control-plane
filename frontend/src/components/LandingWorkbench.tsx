import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { mockApi } from '../api/mockEngine';
import { DEFAULT_PROFILE, MAX_JIT_HOURS } from '../api/seedData';
import { buildBlastRadius, type BlastGraphModel, type BlastNode } from '../lib/blastRadius';
import { CEDAR_PRESETS, SEED_CEDAR_POLICIES, evaluateCedar } from '../lib/cedarEvaluator';
import { WILDCARD_IDENTITY_POLICY, evaluateWorkbench, seedWorkbench, type EvaluationResult, type Synthesis } from '../lib/iamEvaluator';
import { followRoute } from '../lib/router';
import { IconAgent, IconHuman, IconShield } from './Glyphs';

export type WorkbenchMode = 'gate' | 'blast' | 'iam' | 'cedar';

type WorkbenchProps = {
  mode: WorkbenchMode;
  onMode: (mode: WorkbenchMode) => void;
};

const scenarios = [
  { id: 'wildcard', label: 'AI bot asks for Full Admin *:*', cedar: 1 },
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

type Scenario = ReturnType<typeof loadScenario>;

function targets(graph: BlastGraphModel) {
  return graph.nodes.filter((node) => node.kind === 'target' && !node.pair);
}

function zoneLabel(label: string, compact: boolean) {
  if (label === 'AWS All Accounts (*)') return 'All AWS (*)';
  const account = /^AWS (Account|Prod) (\d{12})$/.exec(label);
  if (!account) return label;
  const prefix = account[1] === 'Prod' ? (compact ? 'Prod ' : 'Prod ' + account[2].slice(0, 4)) : 'AWS ';
  return prefix + '…' + account[2].slice(-4);
}

function GateZones({ standing, scoped, allowed, ruleCode, scenario, remaining }: {
  standing: BlastGraphModel;
  scoped: BlastGraphModel;
  allowed: boolean;
  ruleCode?: string;
  scenario: Scenario;
  remaining: number | null;
}) {
  const { beforeTargets, afterTargets, riskBefore, riskAfter } = standing.simulation;
  const reachable = new Set(targets(scoped).map((node) => node.id));
  const graph = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(560);

  // Keep the hub and type at their native size. Only the orbit contracts on phones.
  useLayoutEffect(() => {
    const svg = graph.current!;
    const measure = () => setWidth(svg.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // Reserve 104px for the hub plus 22px for gaps and the outer focus outlines.
  const nodeWidth = Math.max(80, Math.min(132, Math.floor((width - 126) / 2)));
  const radius = (width - nodeWidth) / 2 - 6;
  const nodes = targets(standing);
  const zones = nodes.map((node, index) => {
    const angle = index * 2 * Math.PI / nodes.length;
    const offset = Math.sin(angle);
    const x = 280 + Math.sign(offset) * Math.max(nodeWidth / 2 + 8, Math.round(radius * Math.abs(offset)));
    // Offset the top node to leave a gap above the two upper side nodes.
    const y = index === 0 ? 33 : 169 - Math.round(129 * Math.cos(angle));
    const labelWidth = y < 100 ? Math.max(96, nodeWidth) : nodeWidth;
    const shortLabel = zoneLabel(node.label, labelWidth < 118);
    const offline = allowed && !reachable.has(node.id);
    const status = !allowed ? 'EXPOSED' : offline ? 'LOCKED' : node.detail === 'AWS IAM' ? '1H READ' : 'SCOPED';
    const tone = !allowed ? 'locked' : offline ? undefined : 'scoped';
    const color = !allowed ? 'var(--crimson)' : offline ? 'var(--offline)' : 'var(--emerald)';
    return { ...node, x, y, labelWidth, shortLabel, offline, status, tone, color };
  });
  const [selectedZone, setSelectedZone] = useState(zones[0].id);
  const selected = zones.find((zone) => zone.id === selectedZone)!;
  const request = scenario.id === 'wildcard'
    ? <><span className="nowrap">Provisioning Agent (ag-02)</span> requests Full Admin (*:*)</>
    : scenarios.find((item) => item.id === scenario.id)?.label;
  return (
    <div className="lp-zones">
      <div className="lp-request">
        <IconAgent size={26} />
        <div>
          <h2>{allowed ? 'Drafted Safe Pass: 1-Hour Read-Only Access' : request}</h2>
          <p>{allowed
            ? <>{beforeTargets - afterTargets} broad AWS zones locked out · Risk cut {riskBefore} -&gt; {riskAfter}</>
            : <>{beforeTargets} cloud zones exposed · Blocked before review by {ruleCode ?? 'policy'}</>}</p>
        </div>
      </div>
      <div className="lp-radial-well">
        <svg ref={graph} className="lp-radial" data-testid="lp-radial-blast" viewBox="0 0 560 330"
          preserveAspectRatio="xMidYMid slice" role="group" aria-label="Cloud blast radius. Select a zone for details."
          textAnchor="middle">
          <g aria-hidden="true">
            <ellipse cx="280" cy="165" rx={radius} ry="132" fill="none" stroke="var(--rule)" />
            <circle cx="280" cy="165" r="65" fill="none" stroke="var(--rule-strong)" strokeDasharray="1 5" />
            {zones.map(({ id, x, y, color, offline }) => (
              <line key={id} x1="280" y1="165" x2={x} y2={y} stroke={color} strokeOpacity={allowed ? 1 : 0.72}
                strokeWidth={offline ? 1 : 1.75} strokeDasharray={offline ? '4 4' : undefined} />
            ))}
          </g>
          <g className="lp-hub" data-tone={allowed ? 'scoped' : 'locked'}>
            <circle cx="280" cy="165" r="52" fill="var(--well)" stroke="var(--track)" strokeWidth="3" />
            <circle cx="280" cy="165" r="52" fill="none" stroke={allowed ? 'var(--emerald)' : 'var(--crimson)'}
              strokeWidth="3" pathLength={HOUR} strokeDasharray={HOUR} strokeDashoffset={HOUR - (remaining ?? HOUR)} />
            <text x="280" y="146" fill="var(--ink)">{standing.identityId}</text>
            <text x="280" y="172" fill="currentColor" fontSize="20" fontWeight="700">{allowed ? afterTargets : beforeTargets} / {beforeTargets}</text>
            <text x="280" y="193" fill="currentColor">{remaining === null ? 'EXPOSED' : formatExpiry(remaining, true)}</text>
          </g>
          {zones.map(({ id, label, shortLabel, detail, status, tone, color, x, y, labelWidth }) => (
            <g key={id} role="button" tabIndex={0} aria-pressed={selectedZone === id}
              aria-label={`${shortLabel} ${status}`} aria-description={`${label} · ${detail}`} data-tone={tone}
              onClick={() => setSelectedZone(id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setSelectedZone(id);
                }
              }}>
              <title>{label} · {detail} · {status}</title>
              <rect x={x - labelWidth / 2} y={y - 25} width={labelWidth} height="50" rx="8" />
              <text x={x} y={y - 4} fill="var(--ink)" fontSize={labelWidth < 104 ? 13 : 14} fontWeight="600">{shortLabel}</text>{' '}
              <circle cx={x - status.length * 3.9 - 4} cy={y + 11} r="3" fill={color} />
              <text x={x + 6} y={y + 16} fill="currentColor" fontFamily="var(--font-mono)">{status}</text>
            </g>
          ))}
        </svg>
      </div>
      <div className="lp-zone-detail" aria-live="polite" aria-atomic="true">
        <strong>{selected.label}</strong> · {selected.detail} · <span data-tone={selected.tone}>{selected.status}</span>
      </div>
    </div>
  );
}

function useRemaining(expiresAt: number | null) {
  const [remaining, setRemaining] = useState(HOUR);
  useEffect(() => {
    if (expiresAt === null) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: number;
    const update = () => {
      const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) window.clearInterval(timer);
    };
    function sync() {
      window.clearInterval(timer);
      if (motion.matches) setRemaining(HOUR);
      else {
        timer = window.setInterval(update, 1000);
        update();
      }
    }
    sync();
    motion.addEventListener('change', sync);
    return () => {
      window.clearInterval(timer);
      motion.removeEventListener('change', sync);
    };
  }, [expiresAt]);
  return expiresAt === null ? null : remaining;
}

function formatExpiry(seconds: number, compact = false) {
  const start = compact && seconds < HOUR ? 14 : 11;
  return new Date(seconds * 1000).toISOString().slice(start, 19);
}

function Expiry({ remaining }: { remaining: number | null }) {
  return (
    <div className="lp-expiry">
      <svg width="48" height="48" viewBox="0 0 48 48" fill="none" strokeWidth="4" aria-hidden="true">
        <circle cx="24" cy="24" r="20" stroke="var(--track)" />
        <circle cx="24" cy="24" r="20" stroke={remaining !== null ? 'var(--emerald)' : 'var(--crimson)'}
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

function PolicyDrawer({ mode, onMode, scenario, setScenario, evaluation }: WorkbenchProps & {
  scenario: Scenario;
  setScenario: (scenario: Scenario) => void;
  evaluation: EvaluationResult;
}) {
  const { iam, request, cedarText } = scenario;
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
      <summary data-testid="lp-toggle-code">Inspect live AWS IAM JSON, Cedar policy, and 1-hour diff</summary>
      <div className="lp-editor-grid">
        <div className="lp-eval-editor">
          <div className="lp-editor-bar">
            <div role="tablist" className="lp-seg" aria-label="Policy language" onKeyDown={onTabKey}>
              <button role="tab" id="lp-iam" aria-controls="lp-document" aria-selected={!editingCedar} tabIndex={editingCedar ? -1 : 0} onClick={() => onMode('iam')}>AWS IAM JSON</button>
              <button role="tab" id="lp-cedar" aria-controls="lp-document" aria-selected={editingCedar} tabIndex={editingCedar ? 0 : -1} onClick={() => onMode('cedar')}>Cedar policy</button>
            </div>
            <code>{editingCedar ? request.action : tuple.action}</code>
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

export function LandingWorkbench({ mode, onMode }: WorkbenchProps) {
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
  const cedar = useMemo(() => evaluateCedar(cedarText, request), [cedarText, request]);
  const allowed = evaluation.verdict === 'ALLOW' && cedar.verdict === 'ALLOW';
  const tone = allowed ? 'scoped' : 'locked';
  const rule = evaluation.guardrails[0] ?? cedar.guardrails[0];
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
              {scenarios.map((s) => <option value={s.id} key={s.id}>{s.label}</option>)}
            </select>
          </label>
          <code className="lp-pill lp-verdict" data-tone={tone} aria-live="polite">
            {allowed ? '1H SAFE PASS · ALLOW' : `BLOCKED · ${rule?.rule ?? 'POLICY'}`}
          </code>
        </> : <>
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
      <div role="tabpanel" id="lp-result" aria-labelledby={blast ? 'lp-blast' : 'lp-guardrail'}>
        {blast ? <>
          <div className="lp-blast-metrics" aria-live="polite">
            <div>Reachable zones<strong>{simulate1h ? afterTargets : beforeTargets}</strong></div>
            <div>Estimated risk score<strong>{simulate1h ? riskAfter : riskBefore}</strong></div>
            <div>Wildcards removed<strong>{simulate1h ? wildcardRemoved : 0}</strong></div>
          </div>
          <BlastDiagram graph={graph} />
        </> : <>
          <div className="lp-gate-grid">
            <GateZones standing={standing} scoped={scoped} allowed={allowed} ruleCode={rule?.rule} scenario={scenario} remaining={remaining} />
            <div className="lp-decision">
              <div className="lp-exposure">
                <div>
                  <h3>Blast radius exposure</h3>
                  <p>Risk score {allowed ? gate.riskAfter : gate.riskBefore} / 100 · {allowed ? '0 wildcards' : 'Full company access'}</p>
                </div>
                <strong data-tone={tone}>{allowed ? gate.afterTargets : gate.beforeTargets} of {gate.beforeTargets}</strong>
              </div>
              <div className="lp-review">
                <h3>Human peer approval</h3>
                <div className="lp-approver">
                  <IconHuman size={18} />
                  <span>{approver ? `${approver.display_name} · ${approver.title}` : iam.tuple.approverId}</span>
                  <span className="lp-pill" data-tone={allowed ? 'drifting' : 'locked'}>{allowed ? 'PENDING' : 'BLOCKED'}</span>
                </div>
                <div className="lp-dual" aria-live="polite">
                  <div>AWS IAM engine<strong data-testid="lp-iam-verdict" data-tone={evaluation.verdict === 'ALLOW' ? 'scoped' : 'locked'}>{evaluation.verdict}</strong></div>
                  <div>Cedar policy engine<strong data-testid="lp-cedar-verdict" data-tone={cedar.verdict === 'ALLOW' ? 'scoped' : 'locked'}>{cedar.verdict}</strong></div>
                </div>
                <div className="lp-provenance">
                  <IconShield />
                  <span>{rule ? <><code data-tone="locked">{rule.rule}</code> {rule.title}</>
                    : allowed ? 'All six guardrails pass. Ready for human approval.'
                    : evaluation.verdict !== 'ALLOW' ? evaluation.headline : cedar.plainSummary}</span>
                </div>
                {!!errors.length && <div role="alert" data-tone="locked">{errors.join(' ')}</div>}
              </div>
              <div className="lp-grant">
                <Expiry remaining={remaining} />
                {fix && !allowed
                  ? <button type="button" className="lp-btn lp-btn-primary" data-testid="lp-apply-fix" onClick={() => setScenario(applyScope(scenario, fix))}>Apply 1-hour read-only grant</button>
                  : <button type="button" className="lp-btn" data-testid="lp-reset-wildcard" onClick={() => setScenario(loadScenario('wildcard'))}>Restore *:* wildcard test</button>}
              </div>
            </div>
          </div>
          <PolicyDrawer mode={mode} onMode={onMode} scenario={scenario} setScenario={setScenario} evaluation={evaluation} />
        </>}
      </div>
    </div>
  );
}
