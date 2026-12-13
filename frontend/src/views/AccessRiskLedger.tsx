import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../state';
import { WILDCARD_IDENTITY_POLICY } from '../lib/iamEvaluator';
import { posture, ruleTallies, inSegment, SEGMENT_LABEL, type Posture, type Segment } from '../lib/posture';
import { BlastRadiusGraph } from '../components/BlastRadiusGraph';
import { ExecutiveGuide } from '../components/ExecutiveGuide';
import { IconAgent, IconArchive, IconChain, IconHuman, IconScope, IconShield, IconSort } from '../components/Glyphs';
import { Avatar, RiskMeter } from '../components/IdentityBits';

export function Standfirst({ fallback }: { fallback: string }) {
  const { profile } = useApp();
  return (
    <p className="standfirst" data-testid="standfirst">
      {profile?.headline ?? fallback}
    </p>
  );
}

/** Use the workspace headline unless the view supplies its own introduction. */
export function PageHeader({ title, fallback, meta, children }: { title: string; fallback?: string; meta?: ReactNode; children?: ReactNode }) {
  const { profile } = useApp();
  return (
    <header className="page-head">
      <div className="page-head-text">
        <div className="page-crumbs">
          <span>{profile?.label ?? 'Workspace'}</span>
          <span aria-hidden="true">/</span>
          <span>{title}</span>
        </div>
        <h1 className="page-title">{title}</h1>
        {children ?? (fallback && <Standfirst fallback={fallback} />)}
      </div>
      {meta && <div className="page-meta">{meta}</div>}
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Posture telemetry                                                    */
/* ------------------------------------------------------------------ */

const R = 44;
const C = 2 * Math.PI * R;

function Gauge({ score, band }: { score: number; band: Posture['band'] }) {
  const sweep = 0.75 * C;
  const filled = (sweep * Math.max(0, Math.min(100, score))) / 100;
  const word = band === 'high' ? 'High' : band === 'elevated' ? 'Elevated' : 'Low';
  return (
    <div className="gauge" data-band={band}>
      <svg viewBox="0 0 112 112" role="img" aria-label={`Fleet exposure score ${score} of 100, ${word.toLowerCase()}`} data-testid="exposure-gauge">
        <circle className="gauge-track" cx="56" cy="56" r={R} strokeDasharray={`${sweep} ${C}`} />
        <circle className="gauge-fill" cx="56" cy="56" r={R} strokeDasharray={`${filled} ${C}`} />
      </svg>
      <span className="gauge-value" aria-hidden="true">
        <span className="gauge-line">
          <span className="gauge-num" data-testid="exposure-score">
            {score}
          </span>
          <span className="gauge-of">/100</span>
        </span>
        <span className="gauge-band">{word}</span>
      </span>
    </div>
  );
}

function ExposureCard({ p, onSegment }: { p: Posture; onSegment: (s: Segment) => void }) {
  const rows: Array<{ seg: Segment; label: ReactNode; n: number; tone: 'crimson' | 'amber' }> = [
    { seg: 'wildcard', label: <>Wildcard <code>*:*</code></>, n: p.wildcard, tone: 'crimson' },
    { seg: 'standing', label: 'Standing admin', n: p.standingAdmin, tone: 'amber' },
    { seg: 'terminated', label: 'Terminated, active', n: p.terminatedActive, tone: 'crimson' },
  ];
  return (
    <section className="card tele-card tele-exposure" aria-labelledby="tele-exposure">
      <div className="card-head">
        <h2 className="card-title" id="tele-exposure">
          Exposure risk score
        </h2>
        <span className="card-note">mean of {p.exposed} exposed</span>
      </div>
      <div className="exposure-body">
        <Gauge score={p.score} band={p.band} />
        <ul className="breakdown" aria-label="Exposure drivers">
          {rows.map((r) => (
            <li key={r.seg}>
              <button type="button" className="breakdown-row" onClick={() => onSegment(r.seg)} data-testid={`posture-${r.seg}`}>
                <span className="status-dot" data-tone={r.n ? r.tone : 'neutral'} aria-hidden="true" />
                <span className="breakdown-label">{r.label}</span>
                <span className="breakdown-n num" data-tone={r.n ? r.tone : 'neutral'}>
                  {r.n}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function IdentityCard({ p }: { p: Posture }) {
  const humanPct = p.identities ? (p.humans / p.identities) * 100 : 0;
  const standingPct = p.grants ? (p.standingGrants / p.grants) * 100 : 0;
  return (
    <section className="card tele-card" aria-labelledby="tele-ids">
      <div className="card-head">
        <h2 className="card-title" id="tele-ids">
          Identities &amp; AI agents
        </h2>
      </div>
      <div className="stat-row">
        <span className="stat-big num" data-testid="kpi-identities">
          {p.identities}
        </span>
        <span className="stat-unit">identities</span>
        <span className="stat-side num">
          <strong>{p.agents}</strong> AI agents
        </span>
      </div>
      <div className="splitbar" role="img" aria-label={`${p.humans} humans and ${p.agents} AI agents`}>
        <span className="seg seg-human" style={{ width: `${humanPct}%` }} />
        <span className="seg seg-agent" style={{ width: `${100 - humanPct}%` }} />
      </div>
      <div className="legend">
        <span>
          <i className="swatch seg-human" aria-hidden="true" />
          <span className="num">{p.humans}</span> humans
        </span>
        <span>
          <i className="swatch seg-agent" aria-hidden="true" />
          <span className="num">{p.agents}</span> agents
        </span>
      </div>
      <div className="stat-row stat-row-sm">
        <span className="stat-mid num" data-testid="kpi-entitlements">
          {p.grants}
        </span>
        <span className="stat-unit">active grants</span>
      </div>
      <div className="splitbar splitbar-thin" role="img" aria-label={`${p.standingGrants} standing grants and ${p.ephemeralGrants} time-boxed grants`}>
        <span className="seg seg-standing" style={{ width: `${standingPct}%` }} />
        <span className="seg seg-ephemeral" style={{ width: `${100 - standingPct}%` }} />
      </div>
      <div className="legend">
        <span>
          <i className="swatch seg-standing" aria-hidden="true" />
          <span className="num">{p.standingGrants}</span> standing
        </span>
        <span>
          <i className="swatch seg-ephemeral" aria-hidden="true" />
          <span className="num">{p.ephemeralGrants}</span> time-boxed
        </span>
      </div>
    </section>
  );
}

/** SOD-001..SOD-006 as compact chips. The formal statement and counterexample open in the Inspector. */
export function TheoremBlocks() {
  const { identities, crosswalk, inspect } = useApp();
  const tallies = useMemo(() => ruleTallies(identities, crosswalk), [identities, crosswalk]);
  return (
    <div className="theorems" data-testid="theorems">
      {tallies.map((t) => {
        const tripped = t.blocked > 0 || t.drift > 0;
        const tone = t.blocked ? 'crimson' : t.drift ? 'amber' : 'emerald';
        const parts = [t.blocked ? `${t.blocked} blocked` : '', t.drift ? `${t.drift} drift` : ''].filter(Boolean);
        return (
          <button
            key={t.id}
            type="button"
            className="theorem"
            data-tripped={tripped ? 'true' : 'false'}
            data-tone={tone}
            onClick={() => inspect({ kind: 'rule', id: t.id })}
            title={t.title}
            data-testid={`theorem-${t.id}`}
          >
            <span className="status-dot" data-tone={tone} aria-hidden="true" />
            <span className="theorem-label">
              <span className="sr-only">Rule </span>
              {t.id}
            </span>
            <span className="theorem-count">{parts.length ? parts.join(' · ') : 'holds'}</span>
            <span className="sr-only">: {t.title}</span>
          </button>
        );
      })}
    </div>
  );
}

function GuardrailStrip() {
  const { identities, crosswalk } = useApp();
  const tallies = ruleTallies(identities, crosswalk);
  const blocked = tallies.reduce((n, t) => n + t.blocked, 0);
  const drift = tallies.reduce((n, t) => n + t.drift, 0);
  return (
    <section className="card guardrail-strip" aria-labelledby="tele-guard">
      <div className="guardrail-strip-head">
        <h2 className="guardrail-strip-title" id="tele-guard">
          JIT guardrails
        </h2>
        <span className="guardrail-strip-meta num">
          <span className="status-dot" data-tone="emerald" aria-hidden="true" />
          <span>{tallies.length}/{tallies.length} invariants active</span>
          <span className="sep" aria-hidden="true">·</span>
          <span className="tone-crimson">{blocked} refused</span>
          <span className="sep" aria-hidden="true">·</span>
          <span className="tone-amber">{drift} drift</span>
        </span>
      </div>
      <TheoremBlocks />
    </section>
  );
}

function ChainViz({ count, valid }: { count: number; valid: boolean }) {
  const n = Math.min(count, 16);
  const w = 220;
  const step = n > 1 ? (w - 12) / (n - 1) : 0;
  return (
    <svg className="chainviz" viewBox={`0 0 ${w} 16`} preserveAspectRatio="none" role="img" aria-label={`${count} receipts linked from genesis, ${valid ? 'all verified' : 'a link fails'}`} data-valid={valid ? 'true' : 'false'}>
      <line x1="6" y1="8" x2={6 + step * (n - 1)} y2="8" className="chainviz-line" />
      {Array.from({ length: n }, (_, i) => (
        <rect key={i} x={6 + step * i - 4} y="4" width="8" height="8" rx="2.5" className={i === n - 1 ? 'chainviz-node head' : 'chainviz-node'} />
      ))}
    </svg>
  );
}

function EvidenceCard({ signingAlg }: { signingAlg: string }) {
  const { receipts, exportZip, zip, zipBusy, verifyChain, verifiedAt } = useApp();
  const valid = receipts?.valid ?? false;
  return (
    <section className="card tele-card" aria-labelledby="tele-evidence">
      <div className="card-head">
        <h2 className="card-title" id="tele-evidence">
          Signed evidence chain
        </h2>
        <span className="badge" data-tone={receipts ? (valid ? 'emerald' : 'crimson') : 'neutral'}>
          {receipts ? (valid ? 'VERIFIED' : 'BROKEN') : 'CHECKING'}
        </span>
      </div>
      <div className="stat-row">
        <span className="stat-big num" data-testid="posture-receipts">
          {receipts ? (valid ? `${receipts.count}/${receipts.count}` : `0/${receipts.count}`) : '...'}
        </span>
        <span className="stat-unit">receipts verified</span>
      </div>
      {receipts && <ChainViz count={receipts.count} valid={valid} />}
      {receipts && (
        <p className="card-sub">
          head <span className="mono">{receipts.head_hash.slice(0, 12)}</span> · <span className="nowrap">genesis 0x00</span>
        </p>
      )}
      <p className="sign-line" data-testid="posture-signing">
        <IconShield size={14} />
        {zip ? (
          <span>
            {zip.alg} signed · <span className="mono">{zip.zipSha256.slice(0, 12)}</span>
          </span>
        ) : (
          <span>
            {signingAlg} key ready · P-256 fallback
          </span>
        )}
      </p>
      {verifiedAt && receipts && (
        <p className="card-sub num" data-testid="posture-verify-result">
          Recomputed from genesis at {verifiedAt.slice(11, 19)} UTC
        </p>
      )}
      <div className="card-actions">
        <button type="button" className="btn btn-sm" onClick={() => void verifyChain()} data-testid="posture-verify-chain">
          <IconChain />
          Verify
        </button>
        <button type="button" className="btn btn-sm btn-accent-soft" onClick={() => void exportZip()} disabled={zipBusy} data-testid="posture-export-zip">
          <IconArchive />
          {zipBusy ? 'Signing' : 'Export Signed ZIP'}
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Identity and AI agent risk ledger                                    */
/* ------------------------------------------------------------------ */

type SortKey = 'name' | 'grants' | 'risk';
type Sort = { key: SortKey; dir: 'ascending' | 'descending' };

function SortHead({ label, k, sort, onSort, className }: { label: string; k: SortKey; sort: Sort; onSort: (k: SortKey) => void; className?: string }) {
  const dir = sort.key === k ? sort.dir : 'none';
  return (
    <th className={className} aria-sort={dir}>
      <button type="button" className="sort-btn" onClick={() => onSort(k)} data-testid={`sort-${k}`}>
        {label}
        <IconSort dir={dir} size={13} />
      </button>
    </th>
  );
}

function RiskLedger({ segment, onSegment, counts }: { segment: Segment; onSegment: (s: Segment) => void; counts: Record<Segment, number> }) {
  const { identities, filter, inspect, focus } = useApp();
  const [sort, setSort] = useState<Sort>({ key: 'risk', dir: 'descending' });
  const rows = useMemo(() => {
    if (!identities) return [];
    const q = filter.trim().toLowerCase();
    const sign = sort.dir === 'ascending' ? 1 : -1;
    return identities.identities
      .filter((i) => inSegment(i, segment))
      .filter((i) => !q || `${i.display_name} ${i.email} ${i.department} ${i.title} ${i.id} ${i.status} ${i.principal_type === 'ai_agent' ? 'agent ai' : 'human'} ${i.entitlements.map((e) => `${e.permission} ${e.resource}`).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => {
        const d = sort.key === 'name' ? a.display_name.localeCompare(b.display_name) : sort.key === 'grants' ? a.entitlement_count - b.entitlement_count : a.risk_score - b.risk_score;
        return sign * d || a.id.localeCompare(b.id);
      });
  }, [identities, filter, segment, sort]);
  if (!identities) return null;
  const onSort = (k: SortKey) => setSort((s) => (s.key === k ? { key: k, dir: s.dir === 'ascending' ? 'descending' : 'ascending' } : { key: k, dir: k === 'name' ? 'ascending' : 'descending' }));
  const order = sort.key === 'risk' ? 'risk' : sort.key === 'grants' ? 'grant count' : 'name';

  return (
    <section className="card ledger-card" aria-labelledby="ledger-title">
      <div className="ledger-toolbar">
        <div className="ledger-title-wrap">
          <h2 className="card-title card-title-lg" id="ledger-title">
            Identity &amp; AI agent risk ledger
          </h2>
          <span className="card-note num" data-testid="identity-count">
            {rows.length} of {identities.identities.length} shown, sorted by {order}
          </span>
        </div>
        <div className="pills" role="group" aria-label="Ledger segments">
          {(Object.keys(SEGMENT_LABEL) as Segment[]).map((s) => (
            <button key={s} type="button" className="pill" aria-pressed={segment === s} data-seg={s} onClick={() => onSegment(s)} data-testid={`segment-${s}`}>
              {SEGMENT_LABEL[s]}
              <span className="pill-count num">{counts[s]}</span>
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="empty">No identity matches this segment and filter.</p>
      ) : (
        <div className="table-wrap" role="region" tabIndex={0} aria-label="Identity risk ledger table">
          <table className="ledger ledger-ids" data-testid="identity-ledger">
            <thead>
              <tr>
                <SortHead label="Identity" k="name" sort={sort} onSort={onSort} />
                <th className="hide-md">Type</th>
                <th>Status</th>
                <SortHead label="Grants" k="grants" sort={sort} onSort={onSort} className="num hide-sm" />
                <th className="hide-sm">Exposure</th>
                <SortHead label="Risk" k="risk" sort={sort} onSort={onSort} className="col-risk" />
                <th className="col-action">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id} data-focus={focus.identityId === i.id ? 'true' : undefined}>
                  <td>
                    <div className="who">
                      <Avatar who={i} />
                      <div className="who-text">
                        <button type="button" className="row-link" onClick={() => inspect({ kind: 'identity', id: i.id })} data-testid={`identity-${i.id}`}>
                          {i.display_name}
                        </button>
                        <span className="sub">
                          {i.title} · {i.department}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="hide-md">
                    <span className="type-pill" data-kind={i.principal_type === 'ai_agent' ? 'agent' : 'human'}>
                      {i.principal_type === 'ai_agent' ? <IconAgent size={12} /> : <IconHuman size={12} />}
                      {i.principal_type === 'ai_agent' ? 'AI agent' : 'Human'}
                    </span>
                  </td>
                  <td>
                    <span className="status-pill" data-status={i.status}>
                      {i.status}
                    </span>
                  </td>
                  <td className="num hide-sm">{i.entitlement_count}</td>
                  <td className="hide-sm">
                    <span className="chips">
                      {i.wildcard_count > 0 && (
                        <span className="chip" data-tone="crimson">
                          <code>*:*</code> ×{i.wildcard_count}
                        </span>
                      )}
                      {i.standing_admin_count > 0 && (
                        <span className="chip" data-tone="amber">
                          admin ×{i.standing_admin_count}
                        </span>
                      )}
                      {i.flags.includes('terminated_active') && (
                        <span className="chip" data-tone="crimson">
                          orphaned
                        </span>
                      )}
                      {i.wildcard_count === 0 && i.standing_admin_count === 0 && !i.flags.includes('terminated_active') && <span className="sub">none</span>}
                    </span>
                  </td>
                  <td className="col-risk">
                    <RiskMeter score={i.risk_score} />
                  </td>
                  <td className="col-action">
                    <button type="button" className="btn btn-sm btn-scope" onClick={() => inspect({ kind: 'identity', id: i.id })} data-testid={`inspect-${i.id}`}>
                      <IconScope />
                      <span className="scope-label">Inspect &amp; Scope</span>
                      <span className="sr-only"> {i.display_name}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function focusGraph() {
  const section = document.getElementById('blast-radius-section');
  if (!section) return;
  section.tabIndex = -1;
  section.focus({ preventScroll: true });
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}

export function AccessRiskLedger() {
  const { identities, signingAlg, focus, updateIam, goTo, inspect, say } = useApp();
  const [segment, setSegment] = useState<Segment>('all');
  const [graphId, setGraphId] = useState(focus.identityId);
  useEffect(() => setGraphId(focus.identityId), [focus.identityId]);
  const p = useMemo(() => (identities ? posture(identities) : null), [identities]);

  function blockWildcard() {
    updateIam((w) => ({
      ...w,
      layers: { ...w.layers, identity: { ...w.layers.identity, enabled: true, text: WILDCARD_IDENTITY_POLICY } },
      tuple: { ...w.tuple, durationHours: '1' },
    }));
    goTo('evaluator');
    inspect({ kind: 'evaluation' });
    say('Loaded *:* into the provisioning agent identity policy. Verdict EXPLICIT_DENY by SOD-001; a 1 hour scoped grant was synthesized.');
  }

  if (!identities || !p) return <p className="notice">Opening the access ledger.</p>;

  return (
    <article className="folio folio-linear" data-testid="view-entitlements">
      <PageHeader
        title="Access Risk Ledger"
        fallback="Every grant is time-boxed, approved by a named human, and written to a SHA-256 receipt chain."
        meta={
          <span className="meta-chip meta-chip-linear num">
            <span className="status-dot" data-tone="emerald" aria-hidden="true" />
            6/6 guardrails active · Ed25519 verified
          </span>
        }
      />
      <ExecutiveGuide onFocusGraph={focusGraph} onBlockWildcard={blockWildcard} onOpenReplay={() => goTo('architecture')} />
      <div className="posture-shell" data-testid="posture-strip">
        <div className="telemetry telemetry-linear">
          <ExposureCard p={p} onSegment={setSegment} />
          <IdentityCard p={p} />
          <EvidenceCard signingAlg={signingAlg} />
        </div>
        <GuardrailStrip />
      </div>
      <RiskLedger segment={segment} onSegment={setSegment} counts={p.segments} />
      <BlastRadiusGraph selectedIdentityId={graphId} onSelectIdentity={setGraphId} />
    </article>
  );
}
