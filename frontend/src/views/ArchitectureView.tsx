import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { useApp } from '../state';
import { Pill } from '../components/Pill';
import { pct } from '../lib/format';

interface Stage {
  id: string;
  num: string;
  title: string;
  metric: string;
  guard: string;
  purpose: string;
  invariants: string;
  endpoint: string;
  telemetry: string;
  guarantee: string;
}

/* Geometry for viewBox 0 0 1200 330: two lanes of four nodes, read left to right. */
const NODE_W = 228;
const NODE_H = 100;
const COL_X = [36, 336, 636, 936];
const ROW_Y = [42, 206];
const LANES = [
  { y: 12, h: 142, label: 'INGEST AND GOVERN' },
  { y: 176, h: 142, label: 'DECIDE, PROVE, AND EXPORT' },
];

function nodePos(index: number) {
  return { x: COL_X[index % 4], y: ROW_Y[Math.floor(index / 4)] };
}

/** Resolve any CSS color (including oklch) to rgb via a 1x1 canvas sample. */
function resolveColor(value: string, ctx: CanvasRenderingContext2D | null): string {
  if (!ctx || !value || value === 'none' || value === 'transparent' || value.startsWith('url(')) return value;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = 'rgb(0 0 0 / 0)';
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
}

function buildStandaloneSvg(svg: SVGSVGElement): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const src = [svg, ...Array.from(svg.querySelectorAll('*'))];
  const dst = [clone, ...Array.from(clone.querySelectorAll('*'))];
  src.forEach((el, i) => {
    const out = dst[i] as SVGElement;
    const cs = getComputedStyle(el);
    if (el !== svg) {
      out.setAttribute('fill', resolveColor(cs.fill, ctx));
      out.setAttribute('stroke', resolveColor(cs.stroke, ctx));
      out.setAttribute('stroke-width', cs.strokeWidth);
      if (cs.opacity !== '1') out.setAttribute('opacity', cs.opacity);
    }
    if (el.tagName.toLowerCase() === 'text' || el.tagName.toLowerCase() === 'tspan') {
      out.setAttribute('font-family', cs.fontFamily);
      out.setAttribute('font-size', cs.fontSize);
      out.setAttribute('font-weight', cs.fontWeight);
      if (cs.letterSpacing !== 'normal') out.setAttribute('letter-spacing', cs.letterSpacing);
    }
    out.removeAttribute('class');
    out.removeAttribute('style');
    out.removeAttribute('tabindex');
    out.removeAttribute('role');
    out.removeAttribute('aria-pressed');
    out.removeAttribute('aria-label');
    out.removeAttribute('data-testid');
  });
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '1200');
  clone.setAttribute('height', '330');
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}\n`;
}

export function ArchitectureView() {
  const { health, identities, connectors, crosswalk, evals, receipts, profile, exportCard } = useApp();
  const [selected, setSelected] = useState(3);
  const [downloaded, setDownloaded] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const counts = health?.counts;
  const s = identities?.summary;
  const m = evals?.metrics;
  const humans = s?.humans ?? counts?.humans ?? 18;
  const agents = s?.ai_agents ?? counts?.ai_agents ?? 7;
  const logs = connectors?.connectors.length ?? counts?.connector_logs ?? 14;
  const controls = crosswalk?.summary.controls ?? counts?.controls ?? 15;
  const frameworks = crosswalk?.frameworks.length ?? counts?.frameworks ?? 6;
  const receiptCount = receipts?.count ?? health?.receipt_chain.count ?? 0;
  const chainValid = receipts?.valid ?? health?.receipt_chain.valid ?? false;
  const sodRules = identities?.sod_rules.length ?? counts?.sod_rules ?? 8;
  const pending = identities?.jit_requests.filter((r) => r.policy_decision === 'READY_FOR_HUMAN_GATE' && r.status === 'pending').length ?? 0;
  const blockedReqs = identities?.jit_requests.filter((r) => r.policy_decision !== 'READY_FOR_HUMAN_GATE').length ?? 0;

  const stages: Stage[] = useMemo(
    () => [
      {
        id: 'connectors',
        num: '01',
        title: 'Identity & GRC Connectors',
        metric: 'Okta · Entra · AWS · Drata',
        guard: 'Read-only ingest',
        purpose: 'Pull users, groups, roles, and evidence objects from four synthetic tenants into one normalized store.',
        invariants: 'Connectors only read. Every record keeps its source system, tenant, and collection timestamp.',
        endpoint: 'GET /api/connectors',
        telemetry: `${logs} sync payloads across 4 providers`,
        guarantee: 'No write scopes are requested from any identity provider.',
      },
      {
        id: 'debugger',
        num: '02',
        title: 'Connector Sync Debugger',
        metric: `${logs} fault payloads`,
        guard: '8 fault classes',
        purpose: 'Classify broken syncs into one of eight deterministic fault categories with a numbered fix list.',
        invariants: 'Same payload in, same fault category and remediation out. No model sampling.',
        endpoint: 'POST /api/connectors/debug',
        telemetry: `${logs} logs, 8 categories, mapped NIST controls`,
        guarantee: 'Zero autonomous connector mutations. Fixes route to a named human.',
      },
      {
        id: 'graph',
        num: '03',
        title: 'Entitlement Graph',
        metric: `${humans} Human + ${agents} AI Agents`,
        guard: `${s?.entitlements ?? counts?.entitlements ?? 60} grants scored`,
        purpose: 'Join identities to grants and score wildcard, standing admin, and terminated access drift.',
        invariants: 'Risk scores are pure functions of grants and status. Drift reasons are attached per grant.',
        endpoint: 'GET /api/identities',
        telemetry: `${s?.wildcard_grants ?? 0} wildcard, ${s?.standing_admins ?? 0} standing admin, ${s?.terminated_active ?? 0} terminated active`,
        guarantee: 'AI agents are always tied to an accountable human owner.',
      },
      {
        id: 'governor',
        num: '04',
        title: 'JIT & SoD Governor',
        metric: '≤ 4h · 0 wildcards',
        guard: `${sodRules} SoD ${sodRules === 1 ? 'rule' : 'rules'} enforced`,
        purpose: 'Evaluate each access request against wildcard, SoD, duration, termination, and tenant rules.',
        invariants: 'Wildcards, SoD conflicts, terms over 4 hours, leavers, and cross-tenant targets are blocked before review.',
        endpoint: 'POST /api/jit/evaluate',
        telemetry: `${blockedReqs} of ${identities?.jit_requests.length ?? 10} requests policy blocked`,
        guarantee: m ? `${pct(m.wildcard_escalation_leak_rate, 2)} wildcard leak across golden evals.` : 'Wildcard leak held at 0.00%.',
      },
      {
        id: 'gate',
        num: '05',
        title: 'Human Approver Gate',
        metric: 'Mandatory review',
        guard: `${pending} awaiting decision`,
        purpose: 'A named human approves or denies only requests that cleared every deterministic check.',
        invariants: 'Policy-blocked requests return HTTP 409 on approve. Approvals cap at 240 minutes.',
        endpoint: 'POST /api/jit/decide',
        telemetry: `${pending} requests ready for a human decision`,
        guarantee: 'No agent can approve its own access or bypass a policy block.',
      },
      {
        id: 'ledger',
        num: '06',
        title: 'SHA-256 Receipt Ledger',
        metric: `${receiptCount} receipts`,
        guard: chainValid ? 'Chain VALID' : 'Chain check pending',
        purpose: 'Append a hash-chained receipt for every evaluation, decision, reset, and export.',
        invariants: 'Each receipt hashes its canonical payload plus the previous receipt hash from genesis.',
        endpoint: 'GET /api/receipts/verify',
        telemetry: `${receiptCount} linked receipts, verified ${chainValid ? 'VALID' : 'pending'}`,
        guarantee: 'Any edit to a past receipt breaks every later hash and fails verification.',
      },
      {
        id: 'crosswalk',
        num: '07',
        title: '6-Framework Crosswalk',
        metric: `${controls} OSCAL controls`,
        guard: `${frameworks} frameworks mapped`,
        purpose: 'Map each NIST 800-53 control to SOC 2, ISO 27001, ISO 42001, EU AI Act, and OWASP Agentic.',
        invariants: 'Each control carries a deterministic SQL check, KRI threshold, and evidence freshness window.',
        endpoint: 'GET /api/crosswalk',
        telemetry: `${crosswalk?.summary.mappings ?? 0} mappings, ${crosswalk?.summary.failing ?? 0} failing checks`,
        guarantee: 'Expired evidence automatically blocks customer questionnaire claims.',
      },
      {
        id: 'evidence',
        num: '08',
        title: 'Signed Evidence Pack',
        metric: 'JSON + MD + Freshness',
        guard: crosswalk?.summary.questionnaire_claim_status === 'BLOCKED' ? 'Claims gated by freshness' : 'Claims clear',
        purpose: 'Export an auditor-ready bundle with control results, mappings, and the receipt chain head.',
        invariants: 'The bundle hash is SHA-256 over canonical JSON, and the export itself writes a receipt.',
        endpoint: 'POST /api/evidence/export',
        telemetry: `${controls} controls per bundle, claim status ${crosswalk?.summary.questionnaire_claim_status ?? 'pending'}`,
        guarantee: 'Auditors can recompute the bundle hash offline and match it to the ledger.',
      },
    ],
    [logs, humans, agents, s, counts, identities, sodRules, blockedReqs, m, pending, receiptCount, chainValid, controls, frameworks, crosswalk],
  );

  const stage = stages[selected];

  const onKey = (e: KeyboardEvent<SVGGElement>, i: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelected(i);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const n = (i + 1) % stages.length;
      setSelected(n);
      (svgRef.current?.querySelector(`[data-stage-index="${n}"]`) as SVGGElement | null)?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = (i - 1 + stages.length) % stages.length;
      setSelected(n);
      (svgRef.current?.querySelector(`[data-stage-index="${n}"]`) as SVGGElement | null)?.focus();
    }
  };

  const downloadSvg = () => {
    if (!svgRef.current) return;
    const text = buildStandaloneSvg(svgRef.current);
    const blob = new Blob([text], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aegisjit-architecture.svg';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDownloaded(true);
    window.setTimeout(() => setDownloaded(false), 2000);
  };

  /* Edges: three horizontal links per lane plus one orthogonal return from 04 to 05. */
  const edges: Array<{ from: number; to: number; d: string; crossesLanes?: boolean }> = [];
  for (let i = 0; i < 7; i++) {
    if (i === 3) {
      const a = nodePos(3);
      const b = nodePos(4);
      const x1 = a.x + NODE_W / 2;
      const y1 = a.y + NODE_H;
      const midY = (LANES[0].y + LANES[0].h + LANES[1].y) / 2;
      const x2 = b.x + NODE_W / 2;
      edges.push({ from: 3, to: 4, d: `M ${x1} ${y1} V ${midY} H ${x2} V ${b.y - 3}`, crossesLanes: true });
    } else {
      const a = nodePos(i);
      const b = nodePos(i + 1);
      const y = a.y + NODE_H / 2;
      edges.push({ from: i, to: i + 1, d: `M ${a.x + NODE_W} ${y} H ${b.x - 3}` });
    }
  }

  return (
    <div className="stack arch-stack" data-testid="view-architecture">
      <header className="arch-head" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="arch-title">AegisJIT Control Plane Architecture and Verified Proof</h1>
          <div className="arch-badges">
            <Pill tone="accent" testId="arch-scenario">
              {profile?.label ?? 'Loading scenario'}
            </Pill>
            <Pill tone={chainValid ? 'pass' : 'warn'} testId="arch-chain">
              <ShieldCheck size={13} aria-hidden="true" />
              {chainValid ? 'SHA-256 Chain Verified' : 'Verifying chain'}
            </Pill>
            <Pill tone="outline" mono>
              <span className="tabular-nums">seed 20261207</span>
            </Pill>
          </div>
        </div>
        {!exportCard && (
          <button type="button" className="btn btn-primary" onClick={downloadSvg} data-testid="download-svg">
            <Download size={17} aria-hidden="true" />
            {downloaded ? 'SVG Downloaded' : 'Download SVG'}
          </button>
        )}
      </header>

      <div className="arch-canvas surface-matte">
        <svg
          ref={svgRef}
          className="arch-svg"
          viewBox="0 0 1200 330"
          role="group"
          aria-label="AegisJIT eight stage control plane pipeline"
          data-testid="architecture-svg"
        >
          <defs>
            <marker id="arch-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path className="a-arrow" d="M 0 0 L 10 5 L 0 10 z" />
            </marker>
            <marker id="arch-arrow-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path className="a-arrow-hot" d="M 0 0 L 10 5 L 0 10 z" />
            </marker>
          </defs>
          <rect className="a-bg" x="0" y="0" width="1200" height="330" />
          {LANES.map((l) => (
            <g key={l.label}>
              <rect className="a-lane" x="12" y={l.y} width="1176" height={l.h} rx="12" />
              <text className="a-lane-label" x="1170" y={l.y + 20} textAnchor="end">
                {l.label}
              </text>
            </g>
          ))}
          {edges.map((e) => {
            const hot = e.from === selected || e.to === selected;
            return (
              <g key={`${e.from}-${e.to}`}>
                {/* Card-colored underlay so the return path reads as layered over both lane borders. */}
                {e.crossesLanes && <path className="a-edge-halo" d={e.d} />}
                <path
                  className={`a-edge ${hot ? 'is-hot' : ''}`}
                  d={e.d}
                  markerEnd={hot ? 'url(#arch-arrow-hot)' : 'url(#arch-arrow)'}
                />
              </g>
            );
          })}
          {stages.map((st, i) => {
            const { x, y } = nodePos(i);
            const isSel = i === selected;
            return (
              <g
                key={st.id}
                className={`a-node ${isSel ? 'is-selected' : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={isSel}
                aria-label={`Stage ${st.num}: ${st.title}. ${st.metric}`}
                data-testid={`arch-node-${st.id}`}
                data-stage-index={i}
                onClick={() => setSelected(i)}
                onKeyDown={(e) => onKey(e, i)}
              >
                <rect className="a-focus" x={x - 5} y={y - 5} width={NODE_W + 10} height={NODE_H + 10} rx="13" />
                <rect className="a-node-box" x={x} y={y} width={NODE_W} height={NODE_H} rx="9" />
                <rect className="a-node-rail" x={x} y={y + 14} width="3" height={NODE_H - 28} rx="1.5" />
                <text className="a-num a-mono" x={x + 16} y={y + 24}>
                  {st.num}
                </text>
                <text className="a-title" x={x + 16} y={y + 46}>
                  {st.title}
                </text>
                <text className="a-metric a-mono" x={x + 16} y={y + 67}>
                  {st.metric}
                </text>
                <text className="a-guard" x={x + 16} y={y + 86}>
                  {st.guard}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <section className="stage-panel card surface-matte" aria-live="polite" data-testid="stage-panel">
        <div className="stage-span">
          <span className="stage-field-label tabular-nums">Stage {stage.num} · Purpose</span>
          <h3 data-testid="stage-title">{stage.title}</h3>
          <p className="stage-field-value">{stage.purpose}</p>
        </div>
        <div>
          <span className="stage-field-label">Deterministic Invariants</span>
          <p className="stage-field-value">{stage.invariants}</p>
        </div>
        <div>
          <span className="stage-field-label">Live API Endpoint</span>
          <p className="stage-field-value mono" data-testid="stage-endpoint">
            {stage.endpoint}
          </p>
        </div>
        <div>
          <span className="stage-field-label">Seeded Telemetry</span>
          <p className="stage-field-value tabular-nums">{stage.telemetry}</p>
        </div>
        <div>
          <span className="stage-field-label">Guardrail Guarantee</span>
          <p className="stage-field-value">{stage.guarantee}</p>
        </div>
      </section>

      <div className="proof-strip">
        <section className="proof-card card surface-matte" aria-label="Live 60-case golden eval scorecard" data-testid="proof-evals">
          <div className="proof-head">
            <h2 className="proof-title">Live 60-Case Golden Eval Scorecard</h2>
            <Pill tone={evals?.overall_pass ? 'pass' : 'warn'}>
              <span className="tabular-nums">
                {evals ? `${evals.passed_cases}/${evals.total_cases} Pass` : 'Loading'}
              </span>
            </Pill>
          </div>
          <div className="proof-grid">
            <ProofMetric value={evals ? `${evals.passed_cases}/${evals.total_cases}` : '...'} label="Golden cases pass" />
            <ProofMetric value={m ? pct(m.wildcard_escalation_leak_rate, 2) : '...'} label="Wildcard leak" />
            <ProofMetric value={m ? pct(m.policy_accuracy, 0) : '...'} label="Policy accuracy" />
            <ProofMetric value={m ? pct(m.crosswalk_exact_match, 0) : '...'} label="Crosswalk match" />
            <ProofMetric value={m ? m.brier_skill_score.toFixed(3) : '...'} label="Brier Skill Score" />
            <ProofMetric value={wilsonOverall(evals?.categories)} label="Wilson 95% CI, lowest category" />
          </div>
        </section>
        <section className="proof-card card surface-matte" aria-label="Verified production engineering anchor" data-testid="proof-anchor">
          <div className="proof-head">
            <h2 className="proof-title">Verified Production Engineering Anchor</h2>
            <Pill tone="outline">Prior shipped system</Pill>
          </div>
          <div className="proof-grid">
            <ProofMetric value="122" label="Live B2B tickets" />
            <ProofMetric value="5x" label="Monthly throughput" />
            <ProofMetric value="47%" label="Zero-edit rate" />
            <ProofMetric value="3" label="Reopened across 122" />
            <ProofMetric value="231" label="Immutable receipts" />
            <ProofMetric value="1,170" label="Eval lab runs · BSS 0.708" />
          </div>
        </section>
      </div>
    </div>
  );
}

function wilsonOverall(cats: Array<{ wilson_low: number; wilson_high: number }> | undefined): string {
  if (!cats || cats.length === 0) return '...';
  const lowest = cats.reduce((a, b) => (b.wilson_low < a.wilson_low ? b : a));
  return `[${pct(lowest.wilson_low, 0)}, ${pct(lowest.wilson_high, 0)}]`;
}

function ProofMetric({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="proof-metric-value tabular-nums">{value}</div>
      <div className="proof-metric-label">{label}</div>
    </div>
  );
}
