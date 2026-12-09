import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import type { TabId } from '../lib/url';

interface Beat {
  time: string;
  title: string;
  body: string;
  jumps: Array<{ label: string; tab?: TabId; evals?: boolean }>;
}

const BEATS: Beat[] = [
  {
    time: '0:00 to 0:20',
    title: 'Load the scenario and read the entitlement graph',
    body: 'Pick a scenario profile. The ribbon counts 25 identities (18 humans, 7 AI agents) across 60 Okta, Entra ID, AWS IAM, and Drata grants, with wildcard, standing admin, and terminated drift called out.',
    jumps: [{ label: 'Open Entitlement Graph', tab: 'entitlements' }],
  },
  {
    time: '0:20 to 0:45',
    title: 'Block an AI agent wildcard and diagnose a broken sync',
    body: 'Evaluate an AI agent request for *:* and watch the deterministic governor block it before a human ever sees it. Then click a failing Okta or Drata payload to isolate the fault and its remediation checklist.',
    jumps: [
      { label: 'Open JIT Approval Desk', tab: 'jit' },
      { label: 'Open Connector Debugger', tab: 'connectors' },
    ],
  },
  {
    time: '0:45 to 1:10',
    title: 'Approve a scoped 2 hour exception and export evidence',
    body: 'Approve a clean least privilege request at the human gate. A SHA-256 receipt is appended and a revocation timer starts. Export the signed SOC 2 and ISO 42001 evidence pack with its bundle hash.',
    jumps: [
      { label: 'Approve at Human Gate', tab: 'jit' },
      { label: 'Open Crosswalk & Evidence', tab: 'crosswalk' },
    ],
  },
  {
    time: '1:10 to 1:30',
    title: 'Show the architecture and the 60/60 eval proof',
    body: 'Walk the eight stage control plane, then open the eval drawer: 60 of 60 golden cases pass, wildcard leak rate is 0.00%, and the receipt chain verifies end to end.',
    jumps: [
      { label: 'Open Architecture & Proof', tab: 'architecture' },
      { label: 'Open Eval Status', evals: true },
    ],
  },
];

export function GuidedTourDialog({
  open,
  onOpenChange,
  onJump,
  onOpenEvals,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onJump: (tab: TabId) => void;
  onOpenEvals: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="dialog-backdrop" />
        <Dialog.Popup className="dialog-popup surface-matte" data-testid="tour-dialog">
          <div className="dialog-head">
            <div>
              <Dialog.Title className="dialog-title">90 Second Guided Tour</Dialog.Title>
              <Dialog.Description className="dialog-desc">
                Four timed beats. Each jump button opens the matching workspace view.
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-icon btn-quiet" aria-label="Close guided tour">
              <X size={18} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="dialog-body">
            <ol className="stack-sm" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {BEATS.map((b, i) => (
                <li key={b.time} className="beat inset" data-testid={`tour-beat-${i + 1}`}>
                  <span className="beat-time tabular-nums">{b.time}</span>
                  <h3 className="beat-title">{b.title}</h3>
                  <p className="small ink-secondary prose">{b.body}</p>
                  <div className="beat-actions">
                    {b.jumps.map((j) => (
                      <button
                        key={j.label}
                        type="button"
                        className="btn btn-sm"
                        onClick={() => (j.evals ? onOpenEvals() : j.tab && onJump(j.tab))}
                      >
                        {j.label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
