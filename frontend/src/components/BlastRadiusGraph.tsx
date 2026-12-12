import { useEffect, useRef, useState } from 'react';
import { buildBlastRadius, type BlastGraphModel, type BlastNode } from '../lib/blastRadius';
import { useApp } from '../state';
import { IconScope } from './Glyphs';

type BlastRadiusGraphProps = {
  selectedIdentityId?: string | null;
  onSelectIdentity?: (id: string) => void;
};

const graphStyles = `
  .blast-controls .select { flex: 1 1 280px; min-width: 0; text-overflow: ellipsis; }
  .blast-card .pill { padding-inline: 12px; }
  .blast-stage {
    overflow-x: auto;
    border: 1px solid var(--rule);
    border-radius: var(--radius-ctl);
    background: var(--sunken);
  }
  .blast-svg {
    display: block;
    width: 100%;
    min-width: 760px;
    max-width: 980px;
    margin: auto;
    text-anchor: middle;
    font-size: 12px;
    font-weight: 600;
    fill: var(--muted);
  }
  .blast-edge { fill: none; stroke-width: 1.6; }
  .blast-edge-owns { stroke: var(--muted); }
  .blast-edge-holds { stroke: var(--accent); }
  .blast-edge-reaches { stroke: var(--edge); }
  .blast-edge-wild { stroke: var(--crimson-ink); }
  .blast-edge-sim { stroke: var(--emerald-ink); }
  .blast-edge-sod { stroke: var(--amber-ink); stroke-dasharray: 4 3; }
  .blast-node { cursor: pointer; fill: var(--ink); }
  .blast-node rect { fill: var(--surface); stroke: var(--rule-strong); }
  .blast-node[data-tone="crimson"] rect { fill: var(--crimson-wash); stroke: var(--crimson-ink); }
  .blast-node[data-tone="emerald"] rect { fill: var(--emerald-wash); stroke: var(--emerald-ink); }
  .blast-node[data-tone="amber"] rect { fill: var(--amber-wash); stroke: var(--amber-ink); }
  .blast-node[data-selected="true"] rect { stroke: var(--accent); stroke-width: 2.5; }
  .blast-subtitle { font-size: 10.5px; font-weight: 400; fill: var(--muted); }
  .blast-node-strip { display: flex; flex-wrap: wrap; gap: 6px; }
  .blast-node-strip .pill { max-width: min(100%, 280px); }
  .blast-node-strip .pill span { overflow: hidden; text-overflow: ellipsis; }
  .blast-detail { overflow-wrap: anywhere; }
  @media (max-width: 640px) {
    .blast-controls .btn, .blast-controls .pills, .blast-controls .pill { flex-grow: 1; justify-content: center; }
    .blast-card .rule-stat { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px; }
    .blast-card .rule-stat-n { font-size: 17px; }
  }
`;

function SimulationSummary({ model }: { model: BlastGraphModel }) {
  const { simulated, simulation: s } = model;
  return (
    <div className="section" data-testid="blast-sim-summary" aria-live="polite" aria-atomic="true">
      <div className="rule-stats num">
        <div className="rule-stat">
          <span className="rule-stat-l">Reachable targets</span>
          <span className="rule-stat-n">{simulated ? `${s.beforeTargets} -> ${s.afterTargets}` : s.beforeTargets}</span>
        </div>
        <div className="rule-stat">
          <span className="rule-stat-l">Risk score</span>
          <div className="row">
            <span className="rule-stat-n">{simulated ? `${s.riskBefore} -> ${s.riskAfter}` : s.riskBefore}</span>
            {simulated && <span className="chip" data-tone="emerald">{s.reductionPct ? `-${s.reductionPct}%` : '0%'}</span>}
          </div>
        </div>
        <div className="rule-stat" data-tone={simulated && s.wildcardRemoved ? 'emerald' : undefined}>
          <span className="rule-stat-l">Wildcards removed</span>
          <span className="rule-stat-n">{simulated ? s.wildcardRemoved : 0}</span>
        </div>
      </div>
      <p className="card-sub">{s.plainSummary}</p>
    </div>
  );
}

const NODE_WIDTH = 154;

function shorten(text: string, limit: number) {
  if (text.length <= limit) return text;
  // The final digits distinguish otherwise identical account names.
  if (/\d{12}$/.test(text)) return text.replace(/\d{6}(\d{6})$/, '…$1');
  return `${text.slice(0, limit - 1).trimEnd()}…`;
}

function nodeTone(node: BlastNode) {
  if (node.kind === 'grant') {
    if (node.wildcard) return 'crimson';
    if (node.simulated) return 'emerald';
  }
  if (node.kind === 'target' && node.pair) return node.pair.conflict === 'violation' ? 'crimson' : 'amber';
}

function GraphCanvas({ model }: { model: BlastGraphModel }) {
  const { nodes, edges, hopDepth } = model;
  const stageRef = useRef<HTMLDivElement>(null);
  const [selection, setSelectedNodeId] = useState('');
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const principal = nodes.find((n) => n.kind === 'principal');
  const selected = byId.get(selection) ?? principal;
  const selectedX = selected?.x;

  useEffect(() => {
    const stage = stageRef.current;
    if (stage && selectedX != null && stage.scrollWidth > stage.clientWidth) {
      stage.scrollLeft = selectedX - stage.clientWidth / 2;
    }
  }, [selectedX, selection]);

  if (!principal || !selected) return null;
  const selectedNodeId = selected.id;
  const targetCount = nodes.filter((n) => n.kind === 'target').length;
  const resources = selected.kind === 'target' && !selected.pair
    ? [...new Set(edges.filter((edge) => edge.to === selected.id).map((edge) => edge.label))]
    : [];

  return (
    <>
      <div className="blast-stage" ref={stageRef} role="region" aria-label="Access paths" tabIndex={0}>
        <svg
          viewBox={model.viewBox}
          className="blast-svg"
          role="img"
          aria-label={`Blast radius for ${principal.label}, ${model.simulated ? 'simulated 1h JIT' : 'current'} grants${hopDepth === 2 ? ', targets and separation of duties' : ''}`}
          data-testid="blast-svg"
        >
          <text x="95" y="15">Owner</text>
          <text x="280" y="15">Principal</text>
          <text x="475" y="15">Grants</text>
          {hopDepth === 2 && <text x="660" y="15">Targets &amp; SoD</text>}
          {edges.map((edge) => {
            const from = byId.get(edge.from);
            const to = byId.get(edge.to);
            if (!from || !to) return null;
            const start = from.x + NODE_WIDTH / 2;
            const end = to.x - NODE_WIDTH / 2;
            const mid = (start + end) / 2;
            const kind = edge.kind === 'sod_pair' ? 'sod' : edge.kind;
            const grant = from.kind === 'grant' ? from : to.kind === 'grant' ? to : null;
            const variant = grant?.wildcard ? ' blast-edge-wild' : grant?.simulated ? ' blast-edge-sim' : '';
            return (
              <path
                key={edge.id}
                className={`blast-edge blast-edge-${kind}${variant}`}
                d={`M ${start} ${from.y} C ${mid} ${from.y}, ${mid} ${to.y}, ${end} ${to.y}`}
              >
                <title>{edge.label}</title>
              </path>
            );
          })}
          {nodes.map((n) => {
            const height = n.kind === 'target' && targetCount > 7 ? 30 : 40;
            const subtitle = n.kind === 'target' && n.pair
              ? `${n.pair.ruleId} · ${n.pair.conflict === 'violation' ? '2' : '1'} of 2 held`
              : n.subtitle;
            return (
              <g
                key={n.id}
                className="blast-node"
                data-tone={nodeTone(n)}
                data-selected={selectedNodeId === n.id}
                onClick={() => setSelectedNodeId(n.id)}
              >
                <title>{[n.label, n.subtitle, n.detail].filter(Boolean).join(' · ')}</title>
                <rect x={n.x - NODE_WIDTH / 2} y={n.y - height / 2} width={NODE_WIDTH} height={height} rx="8" />
                <text x={n.x} y={n.y + (subtitle ? -2 : 4)}>{shorten(n.label, n.kind === 'owner' ? 24 : 22)}</text>
                {subtitle && <text className="blast-subtitle" x={n.x} y={n.y + 10}>{shorten(subtitle, 26)}</text>}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="blast-node-strip" data-testid="blast-node-list" role="group" aria-label="Show node details">
        {nodes.map((n) => (
          <button
            key={n.id}
            type="button"
            className="pill"
            aria-label={`${n.kind === 'target' && n.pair ? 'SoD' : n.kind}, ${n.label}`}
            aria-pressed={selectedNodeId === n.id}
            data-testid={`blast-node-${n.id}`}
            onClick={() => setSelectedNodeId(n.id)}
          >
            <span>{n.label}</span>
          </button>
        ))}
      </div>
      <p className="blast-detail rule-spec" aria-live="polite" data-testid="blast-node-detail">
        <strong>{selected.label}</strong>
        {selected.kind === 'target' && selected.pair && (
          <> · <span className="chip" data-tone={nodeTone(selected)}>{selected.pair.conflict === 'violation' ? 'SoD violation' : 'Partial SoD pair'}</span></>
        )}
        {selected.subtitle && <> · {selected.subtitle}</>}
        {' · '}<code>{selected.detail}</code>
        {resources.map((resource) => <code key={resource}> · {resource}</code>)}
      </p>
    </>
  );
}

export function BlastRadiusGraph({ selectedIdentityId, onSelectIdentity }: BlastRadiusGraphProps) {
  const { identities, profile, focus, inspect } = useApp();
  const preferredId = selectedIdentityId || focus.identityId || profile?.focus.identity_id || 'ag-02';
  const [choice, setChoice] = useState<string>();
  const [hopDepth, setHopDepth] = useState<1 | 2>(2);
  const [simulate1h, setSimulate1h] = useState(false);

  useEffect(() => setChoice(undefined), [selectedIdentityId, focus.identityId, profile?.focus.identity_id]);

  if (!identities) return null;
  const people = identities.identities;
  const principalId = choice ?? preferredId;
  const activeId = people.some((i) => i.id === principalId) ? principalId : people[0]?.id ?? '';
  const model = buildBlastRadius(identities, activeId, { simulate1h, hopDepth });

  return (
    <section className="card section blast-card" id="blast-radius-section" aria-labelledby="blast-title" data-testid="blast-radius-section">
      <style>{graphStyles}</style>
      <div className="section-head">
        <h2 className="section-title" id="blast-title">Blast Radius</h2>
        <p className="section-note">Follow each grant to its targets and separation of duties (SoD) checks.</p>
      </div>
      <div className="blast-controls row">
        <select
          className="select"
          aria-label="Principal for blast-radius graph"
          data-testid="blast-principal-select"
          value={activeId}
          disabled={!activeId}
          onChange={(event) => {
            const id = event.currentTarget.value;
            setChoice(id);
            onSelectIdentity?.(id);
          }}
        >
          {people.map((i) => (
            <option key={i.id} value={i.id}>
              {i.display_name} · {i.principal_type === 'ai_agent' ? 'AI agent' : 'Human'} · Risk {i.risk_score}
            </option>
          ))}
        </select>
        <div className="pills" role="group" aria-label="Hop depth">
          <button type="button" className="pill" aria-pressed={hopDepth === 1} onClick={() => setHopDepth(1)} data-testid="blast-hop-1">
            1-Hop Grants
          </button>
          <button type="button" className="pill" aria-pressed={hopDepth === 2} onClick={() => setHopDepth(2)} data-testid="blast-hop-2">
            2-Hop Targets + SoD
          </button>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-accent-soft"
          aria-pressed={simulate1h}
          onClick={() => setSimulate1h((value) => !value)}
          disabled={!activeId}
          data-testid="blast-simulate-1h"
        >
          {simulate1h ? 'Reset to Current Grants' : 'Simulate 1h JIT Scope'}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => inspect({ kind: 'identity', id: activeId })}
          disabled={!activeId}
          data-testid="blast-inspect-btn"
        >
          <IconScope />
          Open in Inspector
        </button>
      </div>
      <SimulationSummary model={model} />
      <GraphCanvas key={activeId} model={model} />
    </section>
  );
}
