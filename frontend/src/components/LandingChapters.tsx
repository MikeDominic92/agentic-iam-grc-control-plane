import { useMemo, useState, type PointerEvent } from 'react';
import { mockApi } from '../api/mockEngine';
import { DEFAULT_PROFILE } from '../api/seedData';
import type { IdentitiesResponse, ReceiptsVerifyResponse } from '../api/types';
import { buildBitemporalMilestones, evaluateBitemporalSlice } from '../lib/bitemporalReplay';
import { THEOREMS, proofFor, ruleLabels } from '../lib/guardrails';
import type { DetailLevel } from '../lib/storage';
import { DivergenceTimeline } from './BitemporalReplay';
import { SealGlyph } from './Glyphs';
import { onTabKey } from './LandingWorkbench';

type ChapterProps = { identities: IdentitiesResponse; detailLevel: DetailLevel };

function RuleExplorer({ identities, detailLevel }: ChapterProps) {
  const more = detailLevel === 'more';
  const [active, setActive] = useState(THEOREMS[0]);
  const rules = useMemo(() => {
    const crosswalk = mockApi.crosswalk(DEFAULT_PROFILE);
    return THEOREMS.map((rule) => {
      const proof = proofFor(rule.id, identities, crosswalk, detailLevel);
      const tone = proof.subjects.length ? 'crimson' : proof.tripped ? 'amber' : 'emerald';
      return { rule, proof, tone };
    });
  }, [identities, detailLevel]);
  const { proof } = rules.find(({ rule }) => rule === active)!;
  return (
    <div className="lp-chapter-stage lp-rules">
      <div role="tablist" aria-label="Guardrail" aria-orientation="vertical" onKeyDown={onTabKey}>
        {rules.map(({ rule, tone }) => (
          <button key={rule.id} id={rule.id} role="tab" aria-selected={active === rule} aria-controls="lp-rule"
            aria-description={tone === 'crimson' ? 'Request refused' : tone === 'amber' ? 'Drift detected' : 'Rule holds'}
            tabIndex={active === rule ? 0 : -1} onClick={() => setActive(rule)}>
            <span aria-hidden="true" className="status-dot" data-tone={tone} />
            {more && <code>{rule.id}</code>}
            <span>{ruleLabels[rule.id]}</span>
          </button>
        ))}
      </div>
      <div className="lp-rule-pane" id="lp-rule" role="tabpanel" aria-labelledby={active.id} tabIndex={0} aria-live="polite">
        <h3>{more ? active.title : ruleLabels[active.id]}</h3>
        <p>{more ? active.statement : active.summary}</p>
        <div className="lp-rule-proof">
          <strong>Workspace proof · Live rules</strong>
          <p>{proof.text}</p>
        </div>
        {more && <span>Mapped controls · {active.refs.join(', ')}</span>}
      </div>
    </div>
  );
}

function Replay({ identities, chain, detailLevel }: ChapterProps & { chain: ReceiptsVerifyResponse }) {
  const more = detailLevel === 'more';
  const [valid, setValid] = useState(2);
  const [knowledge, setKnowledge] = useState(6);
  const milestones = useMemo(() => buildBitemporalMilestones(identities), [identities]);
  const milestone = milestones[valid];
  const snapshot = evaluateBitemporalSlice(identities, chain.receipts, milestone.iso, knowledge);
  const discrepancy = snapshot.discrepancies[0];
  return (
    <div className="lp-chapter-stage lp-replay">
      <label>
        <span>{more ? 'Valid time (L)' : 'Past access date'}</span><time>{milestone.iso}</time>
        <input type="range" aria-label="Past access date" min={0} max={milestones.length - 1} value={valid}
          aria-valuetext={milestone.label} onChange={(e) => setValid(e.target.valueAsNumber)} />
        <span>Who held access on this date</span>
      </label>
      <label>
        <span>{more ? 'Ledger sequence (K)' : 'Audit ledger step'}</span><span>{knowledge} / {chain.count}</span>
        <input type="range" aria-label="Audit ledger step" min={0} max={chain.count} value={knowledge}
          onChange={(e) => setKnowledge(e.target.valueAsNumber)} />
        <span>What the audit log had recorded</span>
      </label>
      <DivergenceTimeline index={valid} lastIndex={milestones.length - 1} snapshot={snapshot} detailLevel={detailLevel} />
      <div className="lp-snapshot" aria-live="polite">
        <div className="lp-blast-metrics">
          <div>Active grants on date<strong>{snapshot.activeGrantsAtL}</strong></div>
          <div>Unrevoked leaver gaps<strong data-tone={snapshot.blindSpots ? 'locked' : undefined}>{snapshot.blindSpots}</strong></div>
          <div>Audit chain status<strong data-tone={snapshot.chainValidAtK ? 'scoped' : 'locked'}>{snapshot.chainValidAtK ? 'Verified' : 'Broken'}</strong></div>
        </div>
        <div className="lp-narrative">
          <p>{snapshot.narrative}</p>
          {discrepancy && <>
            <h3>{discrepancy.title}</h3>
            <p>{discrepancy.detail}</p>
          </>}
          <span>{more ? <>Ledger hash at step {knowledge} · <code>{snapshot.headHashAtK.slice(0, 16)}</code></>
            : `Receipt fingerprint · ${knowledge === 0 ? 'No receipts yet' : snapshot.chainValidAtK ? 'Verified' : 'Mismatch'}`}</span>
        </div>
      </div>
    </div>
  );
}

const manifest = [
  ['manifest.json', 'manifest.json'],
  ['oscal-assessment-results.json', 'manifest.json / oscal'],
  ['receipt-chain.json', 'inputs/receipt-chain.json'],
  ['signature.json', 'manifest.sig + pubkey.jwk'],
  ['verify.html', 'verify.html'],
];

function tiltSeal({ currentTarget, clientX, clientY, pointerType }: PointerEvent<HTMLDivElement>) {
  if (pointerType === 'touch' || !window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
  const { left, top, width, height } = currentTarget.getBoundingClientRect();
  currentTarget.style.setProperty('--rx', `${4 - 8 * (clientY - top) / height}deg`);
  currentTarget.style.setProperty('--ry', `${8 * (clientX - left) / width - 4}deg`);
}

function resetSeal({ currentTarget }: PointerEvent<HTMLDivElement>) {
  currentTarget.style.removeProperty('--rx');
  currentTarget.style.removeProperty('--ry');
}

function ChainVerifier({ chain, requests, recompute, more }: {
  chain: ReceiptsVerifyResponse;
  requests: IdentitiesResponse['jit_requests'];
  recompute: () => void;
  more: boolean;
}) {
  const [checks, setChecks] = useState(0);
  const [selectedSeq, setSelectedSeq] = useState(1);
  const receipts = chain.receipts.filter((r) => r.seq === 1 || r.seq === 2 || r.seq === chain.count);
  const selected = receipts.find((r) => r.seq === selectedSeq) ?? receipts[0];
  return (
    <div className="lp-chapter-stage lp-chain">
      <div className="lp-chain-svg-stage" role="region" aria-label={more ? 'Linked SHA-256 audit receipt chain' : 'Linked audit receipts'} tabIndex={0}>
        <svg viewBox="0 0 780 154" className="lp-chain-svg" data-testid="lp-audit-chain-svg"
          role="group" aria-label={more ? 'Select a receipt to inspect its SHA-256 link' : 'Select a receipt for details'}>
          {receipts.slice(1).map((r, i) => {
            const skipped = r.seq - receipts[i].seq - 1;
            const ox = 200 + i * 284;
            return (
              <g key={r.seq} aria-hidden="true" textAnchor="middle">
                <rect x={ox + 6} y="47" width="84" height="22" rx="11" fill="var(--surface)" stroke="var(--rule-strong)" />
                <text x={ox + 48} y="62" className="mono" fill="var(--muted)">{more ? 'prev → hash' : 'Linked'}</text>
                <path d={`M${ox} 80H${ox + 96}`} stroke="var(--muted)" />
                <path d={`M${ox + 87} 76L${ox + 95} 80L${ox + 87} 84Z`} fill="var(--muted)" />
                {checks > 0 && chain.valid && <path key={checks} className="lp-chain-sweep" d={`M${ox} 80H${ox + 96}`}
                  style={{ animationDelay: `${i * 350}ms` }} />}
                {skipped > 0 && <text x={ox + 48} y="103" fill="var(--muted)">+{skipped} receipts</text>}
              </g>
            );
          })}
          {receipts.map((r, index) => {
            const x = 12 + index * 284;
            const active = selected.seq === r.seq;
            const request = requests.find((item) => item.id === r.subject_id);
            const title = r.seq === chain.count ? (chain.valid ? 'Head sealed' : 'Head invalid')
              : r.event_type === 'demo.seed' ? 'Chain started'
              : request?.policy_decision === 'BLOCKED_WILDCARD' ? 'Wildcard blocked' : 'Request checked';
            const actor = request?.requester_name ?? (r.event_type === 'demo.seed' ? 'AegisJIT system' : r.actor.replace(/^human:/, ''));
            return (
              <g key={r.seq} role="button" tabIndex={0}
                aria-description={`Receipt #${r.seq}, ${title}, ${actor}, ${chain.valid ? 'verified' : 'broken'}`}
                aria-pressed={active} onClick={() => setSelectedSeq(r.seq)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelectedSeq(r.seq);
                  }
                }}>
                <rect className="lp-receipt-card" x={x} y="14" width="188" height="126" rx="8"
                  fill={active ? 'var(--accent-wash)' : 'var(--surface)'}
                  stroke={active ? 'var(--accent)' : 'var(--rule-strong)'} strokeWidth={active ? 2 : 1} />
                <rect x={x + 14} y="26" width="44" height="22" rx="11" fill="var(--sunken)" stroke="var(--rule-strong)" />
                <text x={x + 36} y="41" textAnchor="middle" className="mono" fontWeight="600" fill={active ? 'var(--accent)' : 'var(--ink)'}>#{r.seq}</text>
                <circle cx={x + 109} cy="37" r="3" fill={chain.valid ? 'var(--emerald)' : 'var(--crimson)'} />
                <text x={x + 174} y="41" textAnchor="end" className="mono" fill="var(--muted)">{more ? 'SHA-256' : 'Receipt'}</text>
                <text x={x + 14} y="71" fill="var(--ink)" fontSize="16" fontWeight="600">{title}</text>
                <text x={x + 14} y="92" fill="var(--muted)">{actor}</text>
                <text x={x + 14} y="121" className="mono" fill={chain.valid ? 'var(--emerald-ink)' : 'var(--crimson-ink)'}>
                  {more ? `${r.receipt_hash.slice(0, 8)}…${r.receipt_hash.slice(-4)}` : chain.valid ? 'Verified' : 'Check failed'}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="lp-receipt-detail" aria-live="polite" aria-atomic="true">
        {more ? <>
          <code>#{selected.seq} · {selected.event_type} · {selected.subject_id}</code>
          <dl>
            <dt>prev_hash</dt><dd><code>{selected.prev_hash}</code></dd>
            <dt>receipt_hash</dt><dd><code>{selected.receipt_hash}</code></dd>
          </dl>
        </> : <p>Receipt #{selected.seq} {selected.seq === 1 ? 'starts the audit log.' : `links to receipt #${selected.seq - 1}.`}</p>}
      </div>
      <div className="lp-chain-controls">
        <div className="lp-seal" aria-hidden="true" data-tone={chain.valid ? 'scoped' : 'locked'}
          onPointerMove={tiltSeal} onPointerLeave={resetSeal} onPointerCancel={resetSeal}>
          <svg className="lp-seal-bezel" viewBox="0 0 96 96" fill="none" key={checks} data-checked={checks > 0}>
            <circle cx="48" cy="48" r="46" stroke="var(--rule-strong)" />
            <circle cx="48" cy="48" r="42" pathLength="120" stroke="var(--muted)" strokeWidth="3" strokeDasharray=".4 2.1" />
            <circle cx="48" cy="48" r="46" pathLength="120" stroke="currentColor" strokeWidth="1.5" strokeDasharray="5 15" />
          </svg>
          <img className="lp-seal-img-dark" src="/media/gate-3d/aegis-seal-dark.webp" alt="" aria-hidden="true" width={80} height={80} />
          <img className="lp-seal-img-light" src="/media/gate-3d/aegis-seal-light.webp" alt="" aria-hidden="true" width={80} height={80} />
        </div>
        <div aria-live="polite">
          <strong data-tone={chain.valid ? 'scoped' : 'locked'}>
            <SealGlyph ok={chain.valid} />{chain.valid ? 'VERIFIED' : 'BROKEN'}
          </strong>
          <div>{chain.count} {more ? `chained receipts from ${chain.genesis_hash.length}-zero genesis` : 'linked receipts'}</div>
          {checks > 0 && <span>Recomputed at <time dateTime={chain.verified_at}>{chain.verified_at.slice(11, 19)} UTC</time></span>}
        </div>
        <button className="lp-btn" type="button" data-testid="lp-reverify-chain" onClick={() => {
          recompute();
          setChecks((count) => count + 1);
        }}>Recompute chain</button>
      </div>
      {more && <div className="lp-manifest">
        <strong>Evidence label</strong><strong>Location in signed ZIP</strong>
        {manifest.map(([label, path]) => <div key={label}><code>{label}</code><code>{path}</code></div>)}
      </div>}
    </div>
  );
}

export function LandingChapters({ detailLevel }: { detailLevel: DetailLevel }) {
  const more = detailLevel === 'more';
  const identities = useMemo(() => mockApi.identities(DEFAULT_PROFILE), []);
  const [chain, setChain] = useState(() => mockApi.verifyReceipts());
  return (
    <section id="chapters" className="lp-band lp-chapters">
      <div className="lp-container">
        <article className="lp-chapter">
          <div className="lp-chapter-copy">
            <h2>Refuse toxic access before an approver sees it.</h2>
            <p>Six deterministic invariants run ahead of every human queue. Wildcard scopes, long durations, self-approvals, departed accounts, cross-tenant tokens, and expired evidence stop at the gate with an exact rule citation.</p>
          </div>
          <RuleExplorer identities={identities} detailLevel={detailLevel} />
        </article>
        <article className="lp-chapter lp-chapter--reverse">
          <div className="lp-chapter-copy">
            <h2>Prove what access existed and when you knew.</h2>
            <p>Auditors ask two separate questions: who held live access on a past date, and what the audit log knew when the review closed. Scrub the access date and audit ledger step independently to catch orphaned leaver access.</p>
          </div>
          <Replay identities={identities} chain={chain} detailLevel={detailLevel} />
        </article>
        <article id="audit-chain" className="lp-chapter">
          <div className="lp-chapter-copy">
            <h2>Export signed audit bundles that verify offline.</h2>
            <p>{more ? 'Every approval, refusal, and policy change chains into a SHA-256 hash ledger starting from sixty-four zeroes. Export a signed ZIP with standalone verify.html and machine-readable compliance records that any auditor can verify offline.'
              : 'Each decision links to the one before it. Auditors can check the signed records offline and detect changes.'}</p>
          </div>
          <ChainVerifier more={more} requests={identities.jit_requests} chain={chain} recompute={() => setChain(mockApi.verifyReceipts())} />
        </article>
      </div>
    </section>
  );
}
