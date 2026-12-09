import { Dialog } from '@base-ui/react/dialog';
import type { EvalsResponse } from '../api/types';
import type { ViewId } from '../lib/url';
import { IconClose } from './Glyphs';
import { ClaimTable } from './Claims';

const STEPS: Array<{ title: string; body: string; view?: ViewId; cta?: boolean }> = [
  {
    title: 'Block a wildcard grant',
    body: 'Press the cobalt Block Wildcard button in the command bar. The provisioning agent policy widens to *:*, the evaluator returns EXPLICIT_DENY citing SOD-001, and the Inspector shows the 1 hour least-privilege replacement as IAM JSON, AWS CLI, and Terraform.',
    cta: true,
  },
  {
    title: 'Edit a policy yourself',
    body: 'In Policy and SoD Evaluator, change any Action in the identity policy. Try "Action": "*" or a raw Action:* token, an unsupported condition operator, or broken JSON, and watch the verdict, trace, and diagnostics move with each keystroke.',
    view: 'evaluator',
  },
  {
    title: 'Approve at the human gate',
    body: 'In JIT Approval Desk, approve a clean request as a named human for at most 4 hours. A SHA-256 receipt is appended and a revocation countdown starts. Reload the page: both survive.',
    view: 'jit',
  },
  {
    title: 'Export signed evidence',
    body: 'Export Signed ZIP writes manifest.json (RFC 8785), an Ed25519 signature, the public key, every input, and an offline verify.html. Unchanged state exports byte-identical archives.',
    view: 'crosswalk',
  },
];

export function Walkthrough({ open, onOpenChange, onJump, onCta }: { open: boolean; onOpenChange: (o: boolean) => void; onJump: (v: ViewId) => void; onCta: () => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="dialog" data-testid="walkthrough">
          <div className="dialog-head">
            <div>
              <Dialog.Title className="section-title">Guided walkthrough</Dialog.Title>
              <Dialog.Description className="notice">Four steps, about ninety seconds, nothing to install.</Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-quiet btn-icon" aria-label="Close walkthrough">
              <IconClose />
            </Dialog.Close>
          </div>
          <ol className="steps">
            {STEPS.map((s) => (
              <li key={s.title}>
                <h3 style={{ fontSize: 15 }}>{s.title}</h3>
                <p className="prose">{s.body}</p>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    onOpenChange(false);
                    if (s.cta) onCta();
                    else if (s.view) onJump(s.view);
                  }}
                >
                  {s.cta ? 'Run it' : 'Open folder'}
                  <span className="sr-only"> for {s.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function EvalStatus({ open, onOpenChange, evals }: { open: boolean; onOpenChange: (o: boolean) => void; evals: EvalsResponse | null }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="dialog" data-testid="eval-status">
          <div className="dialog-head">
            <div>
              <Dialog.Title className="section-title">Eval status</Dialog.Title>
              <Dialog.Description className="notice">CI figures come from golden/results.json through claims.json. The browser engine re-runs its own 60 cases below.</Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-quiet btn-icon" aria-label="Close eval status">
              <IconClose />
            </Dialog.Close>
          </div>
          <ClaimTable />
          {evals && (
            <div className="table-wrap">
              <table className="ledger" data-testid="browser-evals">
                <caption className="sr-only">Browser engine golden eval categories</caption>
                <thead>
                  <tr>
                    <th>Browser engine category</th>
                    <th className="num">Passed</th>
                    <th className="num">Wilson 95% CI</th>
                  </tr>
                </thead>
                <tbody>
                  {evals.categories.map((c) => (
                    <tr key={c.id}>
                      <td>{c.label}</td>
                      <td className="num">
                        {c.passed}/{c.total}
                      </td>
                      <td className="num">
                        {c.wilson_low.toFixed(3)} to {c.wilson_high.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
