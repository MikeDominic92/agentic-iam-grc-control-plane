import { useMemo, useState } from 'react';
import { mockApi } from '../api/mockEngine';
import { DEFAULT_PROFILE } from '../api/seedData';
import type { IdentitiesResponse, ReceiptsVerifyResponse } from '../api/types';
import { buildBitemporalMilestones, evaluateBitemporalSlice } from '../lib/bitemporalReplay';
import { THEOREMS, proofFor } from '../lib/guardrails';
import { SealGlyph } from './Glyphs';
import { onTabKey } from './LandingWorkbench';

function RuleExplorer({ identities }: { identities: IdentitiesResponse }) {
  const [active, setActive] = useState(THEOREMS[0]);
  const crosswalk = useMemo(() => mockApi.crosswalk(DEFAULT_PROFILE), []);
  const proof = proofFor(active.id, identities, crosswalk);
  return (
    <div className="lp-chapter-stage lp-rules">
      <div role="tablist" aria-label="Guardrail" aria-orientation="vertical" onKeyDown={onTabKey}>
        {THEOREMS.map((rule) => (
          <button key={rule.id} id={rule.id} role="tab" aria-selected={active === rule} aria-controls="lp-rule"
            tabIndex={active === rule ? 0 : -1} onClick={() => setActive(rule)}>
            <code>{rule.id}</code>
          </button>
        ))}
      </div>
      <div className="lp-rule-pane" id="lp-rule" role="tabpanel" aria-labelledby={active.id} tabIndex={0} aria-live="polite">
        <h3>{active.title}</h3>
        <p>{active.statement}</p>
        <div className="lp-rule-proof">
          <strong>Workspace proof · Live rules</strong>
          <p>{proof.text}</p>
        </div>
        <span>Mapped controls · {active.refs.join(', ')}</span>
      </div>
    </div>
  );
}

function Replay({ identities, chain }: { identities: IdentitiesResponse; chain: ReceiptsVerifyResponse }) {
  const [valid, setValid] = useState(2);
  const [knowledge, setKnowledge] = useState(6);
  const milestones = useMemo(() => buildBitemporalMilestones(identities), [identities]);
  const milestone = milestones[valid];
  const snapshot = evaluateBitemporalSlice(identities, chain.receipts, milestone.iso, knowledge);
  const discrepancy = snapshot.discrepancies[0];
  return (
    <div className="lp-chapter-stage lp-replay">
      <label>
        <span>Past access date</span><time>{milestone.iso}</time>
        <input type="range" aria-label="Past access date" min={0} max={milestones.length - 1} value={valid}
          aria-valuetext={milestone.label} onChange={(e) => setValid(e.target.valueAsNumber)} />
        <span>Who held access on this date</span>
      </label>
      <label>
        <span>Audit ledger step</span><span>{knowledge} / {chain.count}</span>
        <input type="range" aria-label="Audit ledger step" min={0} max={chain.count} value={knowledge}
          onChange={(e) => setKnowledge(e.target.valueAsNumber)} />
        <span>What the audit log had recorded</span>
      </label>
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
          <span>Ledger hash at step {knowledge} · <code>{snapshot.headHashAtK.slice(0, 16)}</code></span>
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

function ChainVerifier({ chain, requests, recompute }: {
  chain: ReceiptsVerifyResponse;
  requests: IdentitiesResponse['jit_requests'];
  recompute: () => void;
}) {
  const [checks, setChecks] = useState(0);
  const [selectedSeq, setSelectedSeq] = useState(1);
  const receipts = chain.receipts.filter((r) => r.seq === 1 || r.seq === 2 || r.seq === chain.count);
  const selected = receipts.find((r) => r.seq === selectedSeq) ?? receipts[0];
  return (
    <div className="lp-chapter-stage lp-chain">
      <div className="lp-chain-svg-stage" role="region" aria-label="Linked SHA-256 audit receipt chain" tabIndex={0}>
        <svg viewBox="0 0 780 176" className="lp-chain-svg" data-testid="lp-audit-chain-svg"
          role="group" aria-label="Select a receipt to inspect its SHA-256 link">
          <defs>
            <linearGradient id="aegis-chain-grad" gradientUnits="userSpaceOnUse" x1="232" x2="282">
              <stop stopColor="var(--cobalt-stroke)" />
              <stop offset="1" stopColor="var(--emerald)" />
            </linearGradient>
            <linearGradient id="aegis-chain-head" href="#aegis-chain-grad" x1="498" x2="548" />
          </defs>
          <g strokeWidth="4" aria-hidden="true">
            <line x1="232" x2="282" y1="88" y2="88" stroke="url(#aegis-chain-grad)" />
            <line x1="498" x2="548" y1="88" y2="88" stroke="url(#aegis-chain-head)" />
            {checks > 0 && <path key={checks} className="lp-chain-sweep" d="M232 88h50 M498 88h50" />}
          </g>
          {receipts.map((r, index) => {
            const x = 16 + index * 266;
            const active = selected.seq === r.seq;
            const request = requests.find((item) => item.id === r.subject_id);
            const title = r.seq === chain.count ? (chain.valid ? 'Head sealed' : 'Head invalid')
              : request?.policy_decision === 'BLOCKED_WILDCARD' ? 'Wildcard blocked' : r.event_type;
            return (
              <g key={r.seq} role="button" tabIndex={0} aria-pressed={active} onClick={() => setSelectedSeq(r.seq)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelectedSeq(r.seq);
                  }
                }}>
                <rect x={x} y="26" width="216" height="124" rx="10" fill="var(--surface)"
                  stroke={!chain.valid ? 'var(--crimson-line)' : active ? 'var(--accent)' : 'var(--emerald-line)'}
                  strokeWidth={active ? 2 : 1.5} />
                <text x={x + 16} y="54" fill={active ? 'var(--accent)' : 'var(--ink)'} fontWeight="600">#{r.seq} · {title}</text>
                <text x={x + 16} y="80" fill="var(--ink)">{request?.requester_name ?? r.actor}</text>
                <text x={x + 16} y="101" fill="var(--muted)">{r.subject_id}</text>
                <text x={x + 16} y="130" className="mono" fill={chain.valid ? 'var(--emerald-ink)' : 'var(--ink)'}>
                  {r.receipt_hash.slice(0, 8)}...{r.receipt_hash.slice(-4)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="lp-receipt-detail" aria-live="polite" aria-atomic="true">
        <code>#{selected.seq} · {selected.event_type} · {selected.subject_id}</code>
        <dl>
          <dt>prev_hash</dt><dd><code>{selected.prev_hash}</code></dd>
          <dt>receipt_hash</dt><dd><code>{selected.receipt_hash}</code></dd>
        </dl>
      </div>
      <div className="lp-chain-controls">
        <div aria-live="polite">
          <strong data-tone={chain.valid ? 'scoped' : 'locked'}>
            <SealGlyph ok={chain.valid} />{chain.valid ? 'VERIFIED' : 'BROKEN'}
          </strong>
          <div>{chain.count} chained receipts from {chain.genesis_hash.length}-zero genesis</div>
          {checks > 0 && <span>Recomputed at <time dateTime={chain.verified_at}>{chain.verified_at.slice(11, 19)} UTC</time></span>}
        </div>
        <button className="lp-btn" type="button" data-testid="lp-reverify-chain" onClick={() => {
          recompute();
          setChecks((count) => count + 1);
        }}>Recompute chain</button>
      </div>
      <div className="lp-manifest">
        <strong>Evidence label</strong><strong>Location in signed ZIP</strong>
        {manifest.map(([label, path]) => <div key={label}><code>{label}</code><code>{path}</code></div>)}
      </div>
    </div>
  );
}

export function LandingChapters() {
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
          <RuleExplorer identities={identities} />
        </article>
        <article className="lp-chapter lp-chapter--reverse">
          <div className="lp-chapter-copy">
            <h2>Prove what access existed and when you knew.</h2>
            <p>Auditors ask two separate questions: who held live access on a past date, and what the audit log knew when the review closed. Scrub the access date and audit ledger step independently to catch orphaned leaver access.</p>
          </div>
          <Replay identities={identities} chain={chain} />
        </article>
        <article id="audit-chain" className="lp-chapter">
          <div className="lp-chapter-copy">
            <h2>Export signed audit bundles that verify offline.</h2>
            <p>Every approval, refusal, and policy change chains into a SHA-256 hash ledger starting from sixty-four zeroes. Export a signed ZIP with standalone verify.html and machine-readable compliance records that any auditor can verify offline.</p>
          </div>
          <ChainVerifier requests={identities.jit_requests} chain={chain} recompute={() => setChain(mockApi.verifyReceipts())} />
        </article>
      </div>
    </section>
  );
}
