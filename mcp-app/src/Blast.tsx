import { useState } from 'react';
import type { BlastNode } from '../../frontend/src/lib/blastRadius';
import { identities, inspect, type Workspace } from './workspace';

type Graph = Workspace['blast_radius'];
const columns = ['owner', 'principal', 'grant', 'target'] as const;
const titles = ['Owner', 'Principal', 'Grants', 'Reachable zones'];

function layout(nodes: BlastNode[]) {
  const positions = new Map<string, { x: number; y: number; compact: boolean }>();
  columns.forEach((kind, col) => {
    const group = nodes.filter(n => n.kind === kind);
    group.forEach((node, i) => {
      const gap = Math.min(84, 308 / group.length);
      positions.set(node.id, { x: col * 220 + 110, y: 182 + (i - (group.length - 1) / 2) * gap, compact: gap < 56 });
    });
  });
  return positions;
}

function Diagram({ graph }: { graph: Graph }) {
  const [selected, setSelected] = useState('');
  const { nodes, edges } = graph;
  const active = nodes.find(n => n.id === selected) ?? nodes.find(n => n.kind === 'principal')!;
  const positions = layout(nodes);
  return <>
    <div className="diagram" tabIndex={0} aria-label="Scrollable access paths">
      <svg viewBox="0 0 880 340" width="880" height="340" role="group" aria-label="Blast radius">
        {titles.map((title, i) => <text key={title} x={110 + i * 220} y={19}>{title}</text>)}
        {edges.map(edge => {
          const start = positions.get(edge.from)!;
          const end = positions.get(edge.to)!;
          const grant = nodes.find(n => n.kind === 'grant' && (n.id === edge.from || n.id === edge.to));
          const tone = grant?.kind === 'grant' && grant.wildcard ? 'danger' : edge.pair ? 'pair' : '';
          const x = start.x + 96, y = start.y, right = end.x - 96;
          return <path key={edge.id} className={tone} d={`M${x} ${y} C${x + 18} ${y} ${right - 18} ${end.y} ${right} ${end.y}`}>
            <title>{edge.label}</title>
          </path>;
        })}
        {nodes.map(n => {
          const { x, y, compact } = positions.get(n.id)!;
          const tone = n.kind === 'grant' && n.wildcard ? 'danger' : n.kind === 'grant' && n.simulated ? 'scoped'
            : n.kind === 'target' && n.pair ? (n.pair.conflict === 'partial' ? 'pair' : 'danger') : '';
          const short = (text: string) => text.length > 22 ? text.slice(0, 12) + '…' + text.slice(-8) : text;
          const label = short(n.label);
          const subtitle = compact ? '' : ` ${short(n.subtitle)}`;
          return <g key={n.id} role="button" aria-label={label + subtitle} tabIndex={0}
            aria-pressed={n.id === active.id} className={tone} onClick={() => setSelected(n.id)}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(n.id); }
            }}>
            <title>{n.label} · {n.subtitle} · {n.detail}</title>
            <rect x={x - 96} y={y - (compact ? 14 : 24)} width="192" height={compact ? 28 : 48} rx="5" />
            <text x={x} y={y + (compact ? 4 : -4)}>{label}</text>
            {!compact && <text x={x} y={y + 14} className="sub">{subtitle}</text>}
          </g>;
        })}
      </svg>
    </div>
    <div className="node-detail" aria-live="polite"><strong>{active.label}</strong> · {active.subtitle}<br /><code>{active.detail}</code></div>
  </>;
}

export function Blast({ graph, change }: { graph: Graph; change: (graph: Graph) => void }) {
  const { principal_id, profile, simulated, hopDepth, simulation: s } = graph;
  const update = (id: string, simulate: boolean, depth: 1 | 2) =>
    change(inspect({ profile, principal_id: id, simulate_1h: simulate, hop_depth: depth }));
  return <>
    <div className="toolbar">
      <label>Principal<select value={principal_id} onChange={e => update(e.target.value, simulated, hopDepth)}>
        {identities.map(i => <option key={i.id} value={i.id}>{i.display_name} · {i.id}</option>)}
      </select></label>
      <div className="segments" role="group" aria-label="Hop depth">
        {([1, 2] as const).map(d => <button key={d} aria-pressed={hopDepth === d}
          onClick={() => update(principal_id, simulated, d)}>{d}-Hop</button>)}
      </div>
      <label><input type="checkbox" checked={simulated}
        onChange={() => update(principal_id, !simulated, hopDepth)} />Simulate 1h JIT</label>
    </div>
    <div className="metrics" aria-live="polite">
      <div>Targets<strong>{s.beforeTargets}{simulated && <span> → {s.afterTargets}</span>}</strong></div>
      <div>Risk score<strong>{s.riskBefore}{simulated && <span> → {s.riskAfter}</span>}</strong></div>
      <div>Risk drop<strong>{simulated ? s.reductionPct : 0}%</strong></div>
    </div>
    <Diagram key={`${principal_id}-${simulated}-${hopDepth}`} graph={graph} />
    <p className="summary">{s.plainSummary}</p>
  </>;
}
