import { useEffect, useMemo, useState } from 'react';
import type { IdentitiesResponse, ReceiptsVerifyResponse } from '../api/types';
import { buildBitemporalMilestones, evaluateBitemporalSlice, type BitemporalSnapshot, type PrincipalReplayRow } from '../lib/bitemporalReplay';
import type { DetailLevel } from '../lib/storage';
import { useApp } from '../state';

const rangeStyle = { flex: 1, minWidth: 0, margin: 0, height: 44, accentColor: 'var(--accent)' };

export function DivergenceTimeline({ index, lastIndex, snapshot, detailLevel, chainValid = snapshot.chainValidAtK }: {
  detailLevel: DetailLevel;
  index: number;
  lastIndex: number;
  snapshot: BitemporalSnapshot;
  chainValid?: boolean;
}) {
  const { blindSpots, discrepancies, knowledgeSeq: k, maxKnowledgeSeq: maxK } = snapshot;
  const more = detailLevel === 'more';
  const gap = blindSpots > 0 || discrepancies.length > 0 || !chainValid;
  const message = blindSpots
    ? more ? `Divergence · ${blindSpots} unrevoked blind ${blindSpots === 1 ? 'spot' : 'spots'} at L`
      : `${blindSpots} former ${blindSpots === 1 ? 'employee still has' : 'employees still have'} access`
    : !chainValid ? (more ? 'Receipt gap · broken chain at K' : 'A receipt failed verification')
    : discrepancies.length ? (more ? 'Receipt gap · ledger at K lags cloud state L' : 'The audit log is missing a receipt')
    : more ? 'Aligned · cloud state L matches ledger K' : 'Access matches the audit log';
  const position = (step: number, max: number) => `${100 * step / Math.max(1, max)}%`;
  const lCursor = position(index, lastIndex);
  const kCursor = position(k, maxK);
  const ledgerColor = chainValid ? 'var(--emerald-ink)' : 'var(--crimson-ink)';

  return (
    <div className="replay-axes" data-gap={gap} aria-hidden="true">
      <span>{more ? <>Valid time <b>L</b></> : 'Access date'}</span>
      <span>{more ? <>Ledger step <b>K</b></> : 'Audit step'}</span>
      <svg width="100%" height="64" fill="var(--surface)" stroke="var(--muted)">
        <line x2="100%" y1="16" y2="16" />
        <line x2="100%" y1="48" y2="48" />
        <line x2={lCursor} y1="16" y2="16" stroke="var(--cobalt-stroke)" />
        <line x2={kCursor} y1="48" y2="48" stroke={ledgerColor} />
        <line x1={lCursor} y1="16" x2={kCursor} y2="48" stroke="currentColor" strokeDasharray={gap ? '3 3' : undefined} />
        {Array.from({ length: lastIndex + 1 }, (_, i) => (
          <circle key={i} cx={position(i, lastIndex)} cy="16" r="3" />
        ))}
        {Array.from({ length: maxK + 1 }, (_, seq) => (
          <circle key={seq} cx={position(seq, maxK)} cy="48" r="3"
            stroke={seq <= k ? ledgerColor : undefined}
            fill={seq > 0 && seq <= k ? (chainValid ? '#10B981' : 'var(--crimson)') : undefined} />
        ))}
        <circle cx={lCursor} cy="16" r="7" stroke="#2563EB" strokeWidth="2" />
        <circle cx={lCursor} cy="16" r="4" stroke="none" fill={blindSpots ? 'var(--crimson)' : '#2563EB'}
          className={blindSpots ? 'replay-alert' : undefined} />
        <circle cx={kCursor} cy="48" r="7" fill="none" stroke={ledgerColor} strokeWidth="2" />
      </svg>
      <div className="replay-band">{message}</div>
    </div>
  );
}

function ReplayLedger({ rows, filter }: { rows: PrincipalReplayRow[]; filter: string }) {
  const more = useApp().detailLevel === 'more';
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
    <div className="table-wrap" role="region" tabIndex={0} aria-label={more ? 'Principal access at L' : 'Access on the selected date'}>
      <table className="ledger" data-testid="bitemporal-table">
        <thead>
          <tr>
            <th>{more ? 'Principal' : 'Person or agent'}</th>
            <th className="hide-sm">{more ? 'Status at L' : 'Status on date'}</th>
            <th className="num">Grants</th>
            <th className="num hide-sm">{more ? 'Active JIT' : 'Active temporary'}</th>
            <th className="num hide-sm">{more ? 'Expired JIT' : 'Expired temporary'}</th>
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
  const { verifyChain, freshSeq, filter, detailLevel } = useApp();
  const more = detailLevel === 'more';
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
            <label className="field-label" htmlFor="bitemporal-l">{more ? 'Valid time (L)' : 'Past access date'}</label>
            <time className="mono" dateTime={milestone.iso} data-testid="bitemporal-l-value">{milestone.iso}</time>
          </div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button type="button" className="btn btn-sm" disabled={index === 0} onClick={() => selectTime(index - 1)}>{more ? 'Prev L' : 'Earlier'}</button>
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
            <button type="button" className="btn btn-sm" disabled={index === lastIndex} onClick={() => selectTime(index + 1)}>{more ? 'Next L' : 'Later'}</button>
          </div>
        </div>
        <div className="section" style={{ gap: 4 }}>
          <div className="section-head">
            <label className="field-label" htmlFor="bitemporal-k">{more ? 'Ledger sequence (K)' : 'Audit log step'}</label>
            <span className="mono" data-testid="bitemporal-k-value">{snap.knowledgeSeq} / {snap.maxKnowledgeSeq}</span>
          </div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button type="button" className="btn btn-sm" disabled={snap.knowledgeSeq === 0} onClick={() => selectSequence(snap.knowledgeSeq - 1)}>{more ? 'Prev K' : 'Prev'}</button>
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
            <button type="button" className="btn btn-sm" disabled={snap.knowledgeSeq === snap.maxKnowledgeSeq} onClick={() => selectSequence(snap.knowledgeSeq + 1)}>{more ? 'Next K' : 'Next'}</button>
          </div>
        </div>
      </div>

      <DivergenceTimeline index={index} lastIndex={lastIndex} snapshot={snap} chainValid={chainValid} detailLevel={detailLevel} />

      <div className="row">
        <button type="button" className="btn btn-sm btn-primary" onClick={togglePlayback} data-testid="bitemporal-play">
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="btn btn-sm" onClick={resetLive} data-testid="bitemporal-live">{more ? 'Reset to Live (L, K)' : 'Reset to Live'}</button>
        <p className="section-note">{milestone.summary}</p>
      </div>

      <div className="section" data-testid="bitemporal-kpis">
        <div className="statstrip">
          {[
            { label: more ? 'Active Grants (L)' : 'Active Grants', count: snap.activeGrantsAtL, tone: 'accent' },
            { label: more ? 'Leaver Blind Spots' : 'Departed Blind Spots', count: snap.blindSpots, tone: snap.blindSpots ? 'crimson' : 'neutral' },
            { label: more ? 'Active JIT (L)' : 'Active 1h Grants', count: snap.activeJitAtL, tone: 'emerald' },
            { label: more ? 'Expired JIT (L)' : 'Expired Grants', count: snap.expiredJitAtL, tone: 'neutral' },
          ].map(({ label, count, tone }) => (
            <div className="statbox" key={label}>
              <span className="statbox-n num">{count}</span>
              <span className="statbox-l"><span className="status-dot" data-tone={tone} aria-hidden="true" />{label}</span>
            </div>
          ))}
        </div>
        <div className="section-head">
          <div className="row">
            <h3 className="sub-title">{more ? 'Chain 1..K' : 'Audit receipt chain'}</h3>
            <span className={`vpill ${chainValid ? 'word-allow' : 'word-deny'}`} data-testid="bitemporal-chain-badge">
              {chainValid ? 'VERIFIED' : 'BROKEN'}
            </span>
            <span className="section-note">
              {more
                ? (chainValid ? 'Recomputed SHA-256 links 1..K from genesis' : 'SHA-256 mismatch in links 1..K')
                : (chainValid ? 'Verified from genesis' : 'A receipt failed verification')}
            </span>
            {freshSeq != null && freshSeq === snap.receiptsAtK.at(-1)?.seq && <span className="chip" data-tone="emerald">New receipt #{freshSeq}</span>}
          </div>
          <button type="button" className="btn btn-sm" onClick={() => void verifyChain()}>Verify full chain</button>
        </div>
        <p className="notice">
          {more ? 'SHA-256 head at K' : 'Receipt fingerprint'}{' '}
          <code style={{ overflowWrap: 'anywhere' }} data-testid="bitemporal-head-hash">{snap.headHashAtK}</code>
        </p>
      </div>

      <p className="prose" aria-live="polite" data-testid="bitemporal-narrative">{snap.narrative}</p>
      <div className="section" style={{ gap: 8, overflowWrap: 'anywhere' }} data-testid="bitemporal-discrepancies">
        <h3 className="sub-title">{more ? 'Cloud access at L and ledger evidence at K' : 'Cloud access and audit records'}</h3>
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
  const { identities, receipts, detailLevel } = useApp();
  const more = detailLevel === 'more';
  return (
    <section className="card section" id="bitemporal-replay" aria-labelledby="bitemporal-title" data-testid="bitemporal-replay">
      <div className="section-head">
        <h2 className="section-title" id="bitemporal-title">{more ? 'Dual-Axis Bitemporal (L, K) Replay' : 'Time-Travel Access Replay'}</h2>
        <p className="section-note">
          {more
            ? 'L sets the cloud valid time and shows who held access then. K sets the ledger sequence and limits the audit to receipts recorded by step K.'
            : 'Compare who held cloud access on a past date with what the audit log had recorded at each step.'}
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
