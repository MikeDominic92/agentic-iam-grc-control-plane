import { useId, useState } from 'react';
import { useApp } from '../state';
import { IconChevron, IconShield } from './Glyphs';

type ExecutiveGuideProps = {
  onFocusGraph: () => void;
  onBlockWildcard: () => void;
  onOpenReplay: () => void;
};

export function ExecutiveGuide({ onFocusGraph, onBlockWildcard, onOpenReplay }: ExecutiveGuideProps) {
  const more = useApp().detailLevel === 'more';
  const [collapsed, setCollapsed] = useState(true);
  const detailsId = useId();

  return (
    <section className="exec-guide" data-testid="executive-guide" aria-label="Executive walkthrough">
      <style>{`
        .exec-guide .card { padding: 5px 10px; border-radius: 8px; box-shadow: none; color: var(--muted); }
        .exec-guide .row { gap: 6px; }
        .exec-guide p.row { flex: 1 1 250px; flex-wrap: nowrap; font-size: 12.5px; }
        .exec-guide p.row svg { flex: none; }
        .exec-guide .btn { box-shadow: none; border-color: var(--rule); }
        @media (min-width: 961px) {
          .exec-actions .btn { min-height: 28px; font-size: 12px; padding-inline: 8px; }
        }
        .exec-guide h2 { margin: 14px 0 10px; }
        .exec-guide .flow { margin-bottom: 5px; }
        @media (min-width: 961px) and (max-width: 1060px) {
          .exec-guide p.row { flex-basis: 0; font-size: 12.5px; }
          .exec-guide p.row svg { display: none; }
          .exec-guide .exec-actions { gap: 4px; }
          .exec-actions .btn { padding-inline: 6px; }
        }
        @media (max-width: 540px) {
          .exec-guide .exec-actions { display: grid; grid-template-columns: 1fr 1fr; width: 100%; }
        }
      `}</style>
      <div className="card">
        <div className="row">
          <p className="row">
            <IconShield size={15} />
            {more ? 'Stop wildcard keys (*:*)' : 'Stop full-admin requests'}, approve 1h to 4h access, and verify signed proof.
          </p>
          <div className="row exec-actions">
            <button type="button" className="btn btn-sm" onClick={onFocusGraph} data-testid="guide-step-graph">
              1. Blast Radius
            </button>
            <button type="button" className="btn btn-sm" onClick={onBlockWildcard} data-testid="guide-step-block">
              {more ? '2. Block *:*' : '2. Block Full Admin'}
            </button>
            <button type="button" className="btn btn-sm" onClick={onOpenReplay} data-testid="guide-step-replay">
              {more ? '3. Replay (L, K)' : '3. Time-Travel Replay'}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-quiet"
              data-testid="guide-toggle"
              aria-expanded={!collapsed}
              aria-controls={detailsId}
              onClick={() => setCollapsed((value) => !value)}
            >
              30s guide
              <IconChevron size={14} style={{ rotate: collapsed ? '0deg' : '180deg' }} />
            </button>
          </div>
        </div>
        <div id={detailsId} hidden={collapsed}>
          <h2 className="sub-title">What this proves in 30 seconds</h2>
          <ol className="flow">
            <li>
              <h3 className="card-title">What can a wildcard key reach?</h3>
              <p className="card-sub">{more ? <>A key with <code>*:*</code></> : 'A full-admin key'} can allow any action on any resource. Follow the lines to see which accounts it can reach.</p>
            </li>
            <li>
              <h3 className="card-title">How does {more ? 'just-in-time (JIT)' : 'temporary'} access work?</h3>
              <p className="card-sub">Block the wildcard. A person approves only the access needed for the task. It expires automatically after 1 to 4 hours.</p>
            </li>
            <li>
              <h3 className="card-title">What can replay{more && ' (L, K)'} prove?</h3>
              <p className="card-sub">Pick a time{more && ' (L)'} to see who had access. Choose the last receipt to include{more && ' (K)'} to check which approvals you can prove.</p>
            </li>
          </ol>
        </div>
      </div>
    </section>
  );
}
