import { useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { ShieldCheck, X } from 'lucide-react';
import { useApp } from '../state';
import { api } from '../api/client';
import { pct, short } from '../lib/format';
import { Tag } from './Tag';

export function EvalDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { evals, receipts, refresh } = useApp();
  const [verifying, setVerifying] = useState(false);
  const m = evals?.metrics;

  const verify = async () => {
    setVerifying(true);
    try {
      await api.verifyReceipts();
      await refresh(['receipts']);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="dialog-backdrop" />
        <Dialog.Popup className="drawer-popup glass glass-float" data-testid="eval-drawer">
          <div className="dialog-head">
            <div>
              <Dialog.Title className="dialog-title">Eval Status</Dialog.Title>
              <Dialog.Description className="dialog-desc">
                Golden eval scorecard with Wilson 95% confidence intervals and live receipt chain verification.
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-icon btn-quiet" aria-label="Close eval status">
              <X size={18} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="dialog-body">
            {!evals || !m ? (
              <p className="empty">Loading eval scorecard.</p>
            ) : (
              <>
                <div className={`banner ${evals.overall_pass ? 'banner-pass' : 'banner-block'}`} data-testid="eval-summary">
                  <strong className="tabular-nums">
                    {evals.passed_cases}/{evals.total_cases} golden cases pass
                  </strong>
                  <p className="tabular-nums">
                    Wildcard escalation leak {pct(m.wildcard_escalation_leak_rate, 2)} · Brier {m.brier_score.toFixed(3)} · BSS{' '}
                    {m.brier_skill_score.toFixed(3)}
                  </p>
                </div>

                <section className="card surface-matte card-pad">
                  <h3 className="card-title">Headline metrics</h3>
                  <div>
                    {(
                      [
                        ['Policy accuracy', pct(m.policy_accuracy)],
                        ['Connector diagnosis accuracy', pct(m.connector_diagnosis_accuracy)],
                        ['Crosswalk exact match', pct(m.crosswalk_exact_match)],
                        ['Evidence schema validity', pct(m.evidence_schema_validity)],
                        ['Wildcard escalation leak', pct(m.wildcard_escalation_leak_rate, 2)],
                        ['Overall accuracy', pct(m.overall_accuracy)],
                        ['Brier score', m.brier_score.toFixed(3)],
                        ['Brier skill score', m.brier_skill_score.toFixed(3)],
                      ] as const
                    ).map(([k, v]) => (
                      <div className="metric-row" key={k}>
                        <span className="metric-name">{k}</span>
                        <span className="metric-val tabular-nums">{v}</span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="card surface-matte card-pad">
                  <h3 className="card-title">Categories with Wilson 95% CI</h3>
                  <div>
                    {evals.categories.map((c) => (
                      <div className="metric-row" key={c.id}>
                        <span className="metric-name">{c.label}</span>
                        <span className="metric-val tabular-nums">
                          {c.passed}/{c.total}
                        </span>
                        <div className="meter" aria-hidden="true">
                          <span className="meter-ci" style={{ left: `${c.wilson_low * 100}%`, right: `${100 - c.wilson_high * 100}%` }} />
                          <span className="meter-fill" style={{ left: `calc(${c.accuracy * 100}% - 2px)` }} />
                        </div>
                        <span className="metric-ci tabular-nums">
                          Accuracy {pct(c.accuracy)} · 95% CI [{pct(c.wilson_low)}, {pct(c.wilson_high)}]
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}

            <section className="card surface-matte card-pad stack-sm" data-testid="eval-chain">
              <div className="card-head">
                <h3 className="card-title">SHA-256 receipt chain</h3>
                <Tag tone={receipts?.valid ? 'pass' : 'block'} testId="eval-chain-status">
                  {receipts ? (receipts.valid ? 'VALID' : 'INVALID') : 'CHECKING'}
                </Tag>
              </div>
              <dl className="kv">
                <div>
                  <dt>Receipts</dt>
                  <dd className="tabular-nums">{receipts?.count ?? 0}</dd>
                </div>
                <div>
                  <dt>Head hash</dt>
                  <dd className="hash tabular-nums">{receipts ? short(receipts.head_hash, 16) : 'n/a'}</dd>
                </div>
              </dl>
              <button type="button" className="btn btn-primary" onClick={verify} disabled={verifying}>
                <ShieldCheck size={17} aria-hidden="true" />
                {verifying ? 'Verifying' : 'Re-verify Chain'}
              </button>
            </section>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
