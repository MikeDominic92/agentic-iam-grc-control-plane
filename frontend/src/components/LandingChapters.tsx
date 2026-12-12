import { useMemo, useState } from 'react';
import { mockApi } from '../api/mockEngine';
import { DEFAULT_PROFILE, SEED } from '../api/seedData';
import type { IdentitiesResponse, ReceiptsVerifyResponse } from '../api/types';
import { buildBitemporalMilestones, evaluateBitemporalSlice } from '../lib/bitemporalReplay';
import { THEOREMS, proofFor } from '../lib/guardrails';
import type { Theme } from '../lib/url';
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
          <strong>Workspace proof · Seed {SEED}</strong>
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
        <span>Valid time (L)</span><time>{milestone.iso}</time>
        <input type="range" aria-label="Valid time (L)" min={0} max={milestones.length - 1} value={valid}
          aria-valuetext={milestone.label} onChange={(e) => setValid(e.target.valueAsNumber)} />
        <span>{milestone.label}</span>
      </label>
      <label>
        <span>Ledger sequence (K)</span><span>{knowledge} / {chain.count}</span>
        <input type="range" aria-label="Ledger sequence (K)" min={0} max={chain.count} value={knowledge}
          onChange={(e) => setKnowledge(e.target.valueAsNumber)} />
      </label>
      <div className="lp-snapshot" aria-live="polite">
        <div className="lp-blast-metrics">
          <div>Active grants at L<strong>{snapshot.activeGrantsAtL}</strong></div>
          <div>Terminated blind spots<strong data-tone={snapshot.blindSpots ? 'locked' : undefined}>{snapshot.blindSpots}</strong></div>
          <div>Chain state at K<strong data-tone={snapshot.chainValidAtK ? 'scoped' : 'locked'}>{snapshot.chainValidAtK ? 'Verified' : 'Broken'}</strong></div>
        </div>
        <div className="lp-narrative">
          <p>{snapshot.narrative}</p>
          {discrepancy && <>
            <h3>{discrepancy.title}</h3>
            <p>{discrepancy.detail}</p>
          </>}
          <span>Head at K · <code>{snapshot.headHashAtK.slice(0, 16)}</code></span>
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

function ChainVerifier({ theme, chain, recompute }: { theme: Theme; chain: ReceiptsVerifyResponse; recompute: () => void }) {
  const [rechecked, setRechecked] = useState(false);
  return (
    <div className="lp-chapter-stage lp-chain">
      <div className="lp-chain-plate" data-plate={theme}>
        <img loading="lazy" src="/art/audit-chain-light.webp" alt="Six linked hash blocks with a cobalt conduit and emerald seal" width={1600} height={900} />
        <img loading="lazy" src="/art/audit-chain-dark.webp" alt="" width={1600} height={900} />
      </div>
      <div className="lp-chain-controls">
        <div aria-live="polite">
          <strong data-tone={chain.valid ? 'scoped' : 'locked'}>
            <SealGlyph ok={chain.valid} />{chain.valid ? 'VERIFIED' : 'BROKEN'}
          </strong>
          <div>{chain.count} chained receipts from {chain.genesis_hash.length}-zero genesis</div>
          {rechecked && <span>Recomputed at <time>{chain.verified_at.slice(11, 19)} UTC</time></span>}
        </div>
        <button className="lp-btn" type="button" data-testid="lp-reverify-chain" onClick={() => {
          recompute();
          setRechecked(true);
        }}>Recompute chain</button>
      </div>
      <div className="lp-receipts">
        {chain.receipts.filter((r) => r.seq === 1 || r.seq === 6 || r.seq === chain.count).map((r) => (
          <div key={r.seq}>
            <code>#{r.seq}</code><code>{r.event_type}</code><code>{r.subject_id}</code><code>{r.receipt_hash.slice(0, 16)}</code>
          </div>
        ))}
      </div>
      <div className="lp-manifest">
        <strong>Evidence label</strong><strong>Location in signed ZIP</strong>
        {manifest.map(([label, path]) => <div key={label}><code>{label}</code><code>{path}</code></div>)}
      </div>
    </div>
  );
}

export function LandingChapters({ theme }: { theme: Theme }) {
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
            <p>Auditors ask two separate questions: who held live access on a past date, and what evidence existed when the review closed. Scrub valid time L and ledger sequence K independently to surface orphaned leaver grants.</p>
          </div>
          <Replay identities={identities} chain={chain} />
        </article>
        <article className="lp-chapter">
          <div className="lp-chapter-copy">
            <h2>Export signed OSCAL bundles that verify offline.</h2>
            <p>Every approval, refusal, and policy change chains into a SHA-256 hash ledger starting from sixty-four zeroes. Export a signed ZIP containing an OSCAL assessment and standalone verify.html that any auditor can validate offline.</p>
          </div>
          <ChainVerifier theme={theme} chain={chain} recompute={() => setChain(mockApi.verifyReceipts())} />
        </article>
      </div>
    </section>
  );
}
