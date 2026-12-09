import { riskClass } from '../lib/format';

/** Numeric 0..100 risk score in Plex Mono beside a hairline progress gauge. */
export function RiskGauge({ score, compact = false, testId }: { score: number; compact?: boolean; testId?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(score)));
  return (
    <span className={`gauge ${riskClass(v)} ${compact ? 'gauge-compact' : ''}`} data-testid={testId} role="img" aria-label={`Risk score ${v} of 100`}>
      <span className="gauge-num tabular-nums" aria-hidden="true">
        {v}
      </span>
      <span className="gauge-track" aria-hidden="true">
        <span className="gauge-fill" style={{ width: `${v}%` }} />
      </span>
    </span>
  );
}
