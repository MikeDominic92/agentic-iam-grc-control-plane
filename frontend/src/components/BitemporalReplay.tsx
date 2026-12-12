import { useEffect, useMemo, useState } from 'react';
import type { IdentitiesResponse, ReceiptsVerifyResponse } from '../api/types';
import { buildBitemporalMilestones, evaluateBitemporalSlice, type PrincipalReplayRow } from '../lib/bitemporalReplay';
import { useApp } from '../state';

const rangeStyle = { flex: 1, minWidth: 0, margin: 0, height: 44, accentColor: 'var(--accent)' };

function ReplayLedger({ rows, filter }: { rows: PrincipalReplayRow[]; filter: string }) {
  const q = filter.trim().toLowerCase().replace('ai agent', 'ai_agent');
  const visible = rows
    .filter((r) => !q || `${r.displayName} ${r.id} ${r.principalType} ${r.statusAtL}`.toLowerCase().includes(q))
    .sort((a, b) =>
      Number(b.blindSpot) - Number(a.blindSpot) ||
      b.jitActiveCount - a.jitActiveCount ||
      b.jitExpiredCount - a.jitExpiredCount ||
      b.wildcardCount - a.wildcardCount ||
      b.activeGrantCount - a.activeGrantCount ||
      a.displayName.localeCompare(b.displayName),
    );

  return (
    <div className="table-wrap" role="region" tabIndex={0} aria-label="Principal access at L">
      <table className="ledger" data-testid="bitemporal-table">
        <thead>
          <tr>
            <th>Principal</th>
            <th className="hide-sm">Status at L</th>
            <th className="num">Grants</th>
            <th className="num hide-sm">Active JIT</th>
            <th className="num hide-sm">Expired JIT</th>
            <th className="num hide-sm">Wildcards</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => (
            <tr key={row.id}>
              <td style={{ overflowWrap: 'anywhere' }}>
                <strong>{row.displayName}</strong>
                <span className="sub">
                  <code>{row.id}</code> · {row.principalType === 'ai_agent' ? 'AI agent' : 'Human'}
                  {row.blindSpot && <strong className="word-deny"> · Blind spot</strong>}
                </span>
              </td>
              <td className="hide-sm">
                <span className="status-pill" data-status={row.statusAtL}>{row.statusAtL}</span>
              </td>
              <td className="num">{row.activeGrantCount}</td>
              <td className="num hide-sm">{row.jitActiveCount}</td>
              <td className="num hide-sm">{row.jitExpiredCount}</td>
              <td className="num hide-sm">
                {row.wildcardCount ? <span className="chip" data-tone="crimson">{row.wildcardCount}</span> : 0}
              </td>
            </tr>
          ))}
          {!visible.length && (
            <tr><td colSpan={6} className="empty">No principals match the current filter.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Timeline({ identities, receipts }: { identities: IdentitiesResponse; receipts: ReceiptsVerifyResponse }) {
  const { verifyChain, freshSeq, filter } = useApp();
  const milestones = useMemo(() => buildBitemporalMilestones(identities), [identities]);
  const liveIndex = milestones.findIndex((m) => m.id === 'as-of');
  const lastIndex = milestones.length - 1;
  const receiptList = receipts.receipts;
  // Live follows the audit snapshot and newest receipt until the user selects a point on either axis.
  const [timeline, setTimeline] = useState<{ index: number; playing: boolean } | null>(null);
  const [cutoff, setCutoff] = useState<number | null>(null);
  const index = timeline?.index ?? liveIndex;
  const playing = timeline?.playing ?? false;
  const k = cutoff ?? receiptList.length;
  const milestone = milestones[index];
  const snap = useMemo(
    () => evaluateBitemporalSlice(identities, receiptList, milestone.iso, k),
    [identities, receiptList, milestone.iso, k],
  );
  const chainValid = snap.chainValidAtK && (snap.knowledgeSeq < snap.maxKnowledgeSeq || receipts.valid);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setTimeline((current) => {
        if (!current?.playing) return current;
        const next = Math.min(current.index + 1, lastIndex);
        return { index: next, playing: next < lastIndex };
      });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [playing, lastIndex]);

  function selectTime(next: number) {
    setTimeline({ index: next, playing: false });
  }

  function selectSequence(next: number) {
    setCutoff(next === receiptList.length ? null : next);
  }

  function togglePlayback() {
    const start = !timeline || index === lastIndex ? 0 : index;
    setTimeline({ index: start, playing: !playing });
  }

  function resetLive() {
    setTimeline(null);
    setCutoff(null);
  }

  return (
    <>
      <div className="pills" role="group" aria-label="Access milestones">
        {milestones.map((m, i) => (
          <button
            key={m.id}
            className="pill"
            type="button"
            style={{ whiteSpace: 'normal', paddingRight: 12, maxWidth: '100%' }}
            aria-pressed={index === i}
            onClick={() => selectTime(i)}
            data-testid={`bitemporal-milestone-${m.id}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="two-col">
        <div className="section" style={{ gap: 4 }}>
          <div className="section-head">
            <label className="field-label" htmlFor="bitemporal-l">Valid time (L)</label>
            <time className="mono" dateTime={milestone.iso} data-testid="bitemporal-l-value">{milestone.iso}</time>
          </div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button type="button" className="btn btn-sm" disabled={index === 0} onClick={() => selectTime(index - 1)}>Prev L</button>
            <input
              id="bitemporal-l"
              type="range"
              style={rangeStyle}
              min={0}
              max={milestones.length - 1}
              value={index}
              aria-valuetext={`${milestone.label}, ${milestone.iso}`}
              onInput={(e) => selectTime(e.currentTarget.valueAsNumber)}
              data-testid="bitemporal-l-slider"
            />
            <button type="button" className="btn btn-sm" disabled={index === lastIndex} onClick={() => selectTime(index + 1)}>Next L</button>
          </div>
        </div>
        <div className="section" style={{ gap: 4 }}>
          <div className="section-head">
            <label className="field-label" htmlFor="bitemporal-k">Ledger sequence (K)</label>
            <span className="mono" data-testid="bitemporal-k-value">{snap.knowledgeSeq} / {snap.maxKnowledgeSeq}</span>
          </div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button type="button" className="btn btn-sm" disabled={snap.knowledgeSeq === 0} onClick={() => selectSequence(snap.knowledgeSeq - 1)}>Prev K</button>
            <input
              id="bitemporal-k"
              type="range"
              style={rangeStyle}
              min={0}
              max={receiptList.length}
              value={snap.knowledgeSeq}
              disabled={!receiptList.length}
              aria-valuetext={`${snap.knowledgeSeq} of ${snap.maxKnowledgeSeq} receipts`}
              onInput={(e) => selectSequence(e.currentTarget.valueAsNumber)}
              data-testid="bitemporal-k-slider"
            />
            <button type="button" className="btn btn-sm" disabled={snap.knowledgeSeq === snap.maxKnowledgeSeq} onClick={() => selectSequence(snap.knowledgeSeq + 1)}>Next K</button>
          </div>
        </div>
      </div>

      <div className="row">
        <button type="button" className="btn btn-sm btn-primary" onClick={togglePlayback} data-testid="bitemporal-play">
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="btn btn-sm" onClick={resetLive} data-testid="bitemporal-live">Reset to Live (L, K)</button>
        <p className="section-note">{milestone.summary}</p>
      </div>

      <div className="section" data-testid="bitemporal-kpis">
        <div className="statstrip">
          {[
            { label: 'Active Grants (L)', count: snap.activeGrantsAtL, tone: 'accent' },
            { label: 'Leaver Blind Spots', count: snap.blindSpots, tone: snap.blindSpots ? 'crimson' : 'neutral' },
            { label: 'Active JIT (L)', count: snap.activeJitAtL, tone: 'emerald' },
            { label: 'Expired JIT (L)', count: snap.expiredJitAtL, tone: 'neutral' },
          ].map(({ label, count, tone }) => (
            <div className="statbox" key={label}>
              <span className="statbox-n num">{count}</span>
              <span className="statbox-l"><span className="status-dot" data-tone={tone} aria-hidden="true" />{label}</span>
            </div>
          ))}
        </div>
        <div className="section-head">
          <div className="row">
            <h3 className="sub-title">Chain 1..K</h3>
            <span className={`vpill ${chainValid ? 'word-allow' : 'word-deny'}`} data-testid="bitemporal-chain-badge">
              {chainValid ? 'VERIFIED' : 'BROKEN'}
            </span>
            <span className="section-note">
              {chainValid ? 'Recomputed SHA-256 links 1..K from genesis' : 'SHA-256 mismatch in links 1..K'}
            </span>
            {freshSeq != null && freshSeq === snap.receiptsAtK.at(-1)?.seq && <span className="chip" data-tone="emerald">New receipt #{freshSeq}</span>}
          </div>
          <button type="button" className="btn btn-sm" onClick={() => void verifyChain()}>Verify full chain</button>
        </div>
        <p className="notice">
          SHA-256 head at K{' '}
          <code style={{ overflowWrap: 'anywhere' }} data-testid="bitemporal-head-hash">{snap.headHashAtK}</code>
        </p>
      </div>

      <p className="prose" aria-live="polite" data-testid="bitemporal-narrative">{snap.narrative}</p>
      <div className="section" style={{ gap: 8, overflowWrap: 'anywhere' }} data-testid="bitemporal-discrepancies">
        <h3 className="sub-title">Cloud access at L and ledger evidence at K</h3>
        {snap.discrepancies.length ? (
          <ul className="section" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {snap.discrepancies.map((d) => (
              <li key={d.id}>
                <div className="row">
                  <span className="status-pill" data-status={`sev-${d.severity}`}>{d.severity}</span>
                  <strong>{d.title}</strong>
                </div>
                <p className="notice">{d.detail}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="notice">No discrepancies at this time and ledger sequence.</p>
        )}
      </div>
      <ReplayLedger rows={snap.rows} filter={filter} />
    </>
  );
}

export function BitemporalReplay() {
  const { identities, receipts } = useApp();
  return (
    <section className="card section" id="bitemporal-replay" aria-labelledby="bitemporal-title" data-testid="bitemporal-replay">
      <div className="section-head">
        <h2 className="section-title" id="bitemporal-title">Bitemporal (L, K) access audit replay</h2>
        <p className="section-note">
          L sets the cloud valid time and shows who held access then. K sets the ledger sequence and limits the audit to receipts recorded by step K.
        </p>
      </div>
      {identities && receipts ? (
        <Timeline identities={identities} receipts={receipts} />
      ) : (
        <p className="notice">Loading identities and receipts.</p>
      )}
    </section>
  );
}
