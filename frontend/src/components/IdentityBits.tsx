import type { Identity } from '../api/types';
import { riskBand } from '../lib/posture';
import { IconAgent } from './Glyphs';

function initials(name: string): string {
  return name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

export function Avatar({ who }: { who: Identity }) {
  const agent = who.principal_type === 'ai_agent';
  return (
    <span className="avatar" data-kind={agent ? 'agent' : 'human'} aria-hidden="true">
      {agent ? <IconAgent size={16} /> : <span className="avatar-initials">{initials(who.display_name)}</span>}
    </span>
  );
}

export function RiskMeter({ score }: { score: number }) {
  const band = riskBand(score);
  return (
    <span className="risk" data-band={band}>
      <span className="risk-track" aria-hidden="true">
        <span className="risk-fill" style={{ width: `${score}%` }} />
      </span>
      <span className="risk-num num">
        {score}
        <span className="risk-of">/100</span>
      </span>
    </span>
  );
}

