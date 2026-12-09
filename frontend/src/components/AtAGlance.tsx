import { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { useApp } from '../state';
import type { TabId } from '../lib/url';

interface Glance {
  solves: string;
  proof: [string, string, string];
  action: string;
  tab: TabId;
  target: 'request' | 'identity' | 'log' | 'control';
  takeaway: string;
}

const UNSAFE_ADMIN: Pick<Glance, 'action' | 'tab' | 'target' | 'takeaway'> = {
  action: 'See Unsafe Admin Blocked',
  tab: 'jit',
  target: 'request',
  takeaway:
    'An AI helper asked for full admin keys to everything. The rules refused it instantly, offered a safe smaller scope, and saved a tamper proof record, so no one has to catch it by hand.',
};

/** Copy per workspace preset. Proof points use only verified track record numbers. */
const GLANCE: Record<string, Glance> = {
  default: {
    solves: 'It stops staff and AI helpers from getting more company access than they need, and keeps proof of every decision.',
    proof: [
      '10 active cloud and identity security certifications',
      '10+ years B2B support, 99% customer satisfaction',
      '231 tamper proof audit records, 11 safety gates',
    ],
    ...UNSAFE_ADMIN,
  },
  'conductorone-agentic-iga': {
    solves: 'It gives staff and AI helpers only the access they need, only for as long as they need it, with a person signing off.',
    proof: [
      '10 identity certifications, including Okta, SailPoint, CyberArk',
      '40 workflow skills behind 11 automatic safety gates',
      '1,170 AI test runs, zero unhandled errors',
    ],
    ...UNSAFE_ADMIN,
  },
  'exegy-drata-compliance': {
    solves: 'It spots when a broken link between systems stops compliance records updating, and flags former staff who still have access.',
    proof: [
      '10+ years fixing B2B integrations, 99% satisfaction',
      '100% on time across 35 to 50 weekly cases',
      '231 tamper proof audit records, 500+ logged fixes',
    ],
    action: 'See Broken Sync Fixed',
    tab: 'connectors',
    target: 'log',
    takeaway:
      'A sign in system stopped sharing staff records after a handoff. The tool named the exact permission error and the fix in seconds, instead of days of back and forth tickets.',
  },
  'mozilla-grc-control-plane': {
    solves: 'It shows in one place whether the company meets its security and AI rules, and what to fix first.',
    proof: [
      '10 certifications across AWS, Google Cloud, Microsoft security',
      'Former AWS Cloud Support Engineer, security specialty certified',
      '1,170 AI test runs, calibrated 0.708 accuracy score',
    ],
    action: 'See Missing Proof Flagged',
    tab: 'crosswalk',
    target: 'control',
    takeaway:
      'A gap in proof for the new AI rules was caught automatically and traced to every rulebook it affects, so the team fixes it once before an auditor asks.',
  },
  'principal-ccm-controls': {
    solves: 'It checks automatically, every day, that people who have left the company no longer have access.',
    proof: [
      '480+ Python automation scripts, 15,800+ agent runs',
      '231 tamper proof audit records, 11 safety gates',
      '10+ years B2B support, 100% on time responses',
    ],
    action: 'See Former Employee Caught',
    tab: 'entitlements',
    target: 'identity',
    takeaway:
      'Someone who left still had live access. The daily check caught it and traced it to the exact record, so the gap closes today instead of at the next quarterly review.',
  },
  'tines-grc-automation': {
    solves: 'It stops the company promising customers security proof that has gone out of date, and keeps a person in charge of vendor reviews.',
    proof: [
      '40 reusable workflow skills, 11 automatic safety gates',
      '122 AI assisted tickets, 47% sent with zero edits',
      '942 page knowledge library, 500+ logged fixes',
    ],
    action: 'See Stale Proof Blocked',
    tab: 'crosswalk',
    target: 'control',
    takeaway:
      'Expired security proof automatically blocked a customer questionnaire answer, so sales never sends a claim the team cannot back up.',
  },
};

const STORAGE_KEY = 'aegis-glance-open';

function readOpen(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function AtAGlance() {
  const { profileId, identities, goTo } = useApp();
  const [open, setOpen] = useState(readOpen);
  const [ran, setRan] = useState<string | null>(null);
  const g = GLANCE[profileId] ?? GLANCE.default;

  useEffect(() => setRan(null), [profileId]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* storage unavailable: state still toggles for this session */
    }
  };

  const run = () => {
    const f = identities?.profile.focus;
    if (g.target === 'request') goTo(g.tab, { requestId: f?.request_id });
    else if (g.target === 'identity') goTo(g.tab, { identityId: f?.identity_id });
    else if (g.target === 'log') goTo(g.tab, { logId: f?.log_id });
    else goTo(g.tab, { controlId: f?.control_id });
    setRan(profileId);
  };

  return (
    <section className="glance" aria-label="At a glance" data-testid="at-a-glance" data-open={open ? 'true' : 'false'}>
      <div className="glance-bar">
        <h2 className="glance-kicker">At a glance</h2>
        {!open && <p className="glance-peek">{g.solves}</p>}
        <button
          type="button"
          className="btn btn-quiet btn-sm glance-toggle"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="glance-body"
          data-testid="glance-toggle"
        >
          {open ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
          {open ? 'Hide summary' : 'Show summary'}
        </button>
      </div>
      {open && (
        <div className="glance-body" id="glance-body">
          <div className="glance-cell">
            <h3 className="glance-label">What this solves</h3>
            <p className="glance-solves" data-testid="glance-solves">
              {g.solves}
            </p>
          </div>
          <div className="glance-cell">
            <h3 className="glance-label">Why Michael Hoang fits this role</h3>
            <ul className="glance-proof" data-testid="glance-proof">
              {g.proof.map((p) => (
                <li key={p} className="tabular-nums">
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <div className="glance-cell glance-act">
            <h3 className="glance-label">Watch it work</h3>
            <button type="button" className="btn btn-primary glance-cta" onClick={run} data-testid="glance-action">
              <span>{g.action}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            <p className="glance-takeaway" role="status" aria-live="polite" data-testid="glance-takeaway">
              {ran === profileId ? (
                <>
                  <strong>What just happened:</strong> {g.takeaway}
                </>
              ) : null}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
