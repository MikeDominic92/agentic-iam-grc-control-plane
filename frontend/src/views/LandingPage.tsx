import { useEffect, useState } from 'react';
import { PROFILES } from '../api/seedData';
import { CLAIMS, Claim, ClaimTable } from '../components/Claims';
import { DetailToggle, type DetailToggleProps } from '../components/DetailToggle';
import { ElevatorPitchPlayer } from '../components/ElevatorPitchPlayer';
import { IconArrow, IconMoon, IconPlay, IconSun, VaultEmblem } from '../components/Glyphs';
import { LandingChapters } from '../components/LandingChapters';
import { LandingWorkbench, type WorkbenchMode } from '../components/LandingWorkbench';
import { followRoute } from '../lib/router';
import type { Theme } from '../lib/url';

const ledger = [
  ['eval_pass', 'Verified'],
  ['wildcard_escalation_leak_rate', 'Wildcard Leak'],
  ['policy_accuracy', 'Policy accuracy'],
  ['crosswalk_exact_match', 'Control mapping match'],
  ['brier_skill_score', 'Policy risk calibration (30 cases)'],
];

const steps = [
  ['Evaluate every access rule', 'Check cloud permissions and safety rules before a teammate reviews the request.',
    'Check AWS IAM boundaries, cloud guardrails, Cedar policies, and separation-of-duties rules on every edit before a grant enters the queue.'],
  ['Scope privileges and bound time', 'Allow only the actions needed for the task. A teammate must approve access, which ends within four hours.',
    'Replace wildcard permissions with concrete read actions, require independent teammate approval, and auto-expire grants within four hours.'],
  ['Seal tamper-evident proof', 'Link each receipt to the previous one. An auditor can check the signed record offline.',
    'Append a SHA-256 receipt linked to the prior hash and package signed audit bundles mapped across six compliance frameworks.'],
];

type PageProps = { theme: Theme; onTheme: () => void };

function Header({ theme, onTheme }: PageProps) {
  const [scrolled, setScrolled] = useState(() => window.scrollY > 16);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className="lp-nav" data-scrolled={scrolled}>
      <div className="lp-container lp-nav-inner">
        <a className="lp-brand" href="/" onClick={followRoute}>
          <VaultEmblem /><span className="lp-wordmark">AegisJIT</span>
        </a>
        <nav className="lp-nav-links" aria-label="Landing sections">
          <a href="#workbench">Access gate</a>
          <a href="#pitch">30s pitch</a>
          <a href="#proof">Proof</a>
          <a href="#chapters">Guardrails</a>
          <a href="#presets">Presets</a>
        </nav>
        <div className="lp-nav-actions">
          <button type="button" className="lp-icon-btn" data-testid="lp-theme-toggle" aria-label="Switch theme" onClick={onTheme}>
            {theme === 'light' ? <IconMoon size={18} /> : <IconSun size={18} />}
          </button>
          <a href="/console" onClick={followRoute} className="lp-btn lp-btn-primary" data-testid="lp-nav-console">Open console</a>
        </div>
      </div>
    </header>
  );
}

function ProofLedger() {
  const cases = CLAIMS.claims.total_cases;
  return (
    <section id="proof" className="lp-band lp-proof">
      <div className="lp-container">
        <h2>How the access rules performed.</h2>
        <p>Measured on the {cases}-case adversarial evaluation suite in this repository (Wilson 95% CI 94.0% to 100%).</p>
        <div className="lp-ledger-strip">
          {ledger.map(([key, label]) => (
            <div key={key}><Claim k={key} /><span>{label}</span></div>
          ))}
        </div>
        <details className="lp-claims-more">
          <summary className="lp-disclosure-btn">Inspect all nine verified benchmark claims</summary>
          <ClaimTable />
        </details>
      </div>
    </section>
  );
}

function RequestSequence({ more }: { more: boolean }) {
  return (
    <section className="lp-band lp-sequence">
      <div className="lp-container">
        <h2>How every access request moves through AegisJIT.</h2>
        <ol className="lp-steps">
          {steps.map(([title, summary, copy], i) => (
            <li key={title}>
              <span aria-hidden="true">{i + 1}</span>
              <h3>{title}</h3>
              <p>{more ? copy : summary}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Presets({ more }: { more: boolean }) {
  return (
    <section className="lp-band lp-presets" id="presets">
      <div className="lp-container">
        <h2>Start from a live compliance scenario.</h2>
        <p>Six declarative presets run the exact same guardrail engine while prioritizing a different operational workflow first.</p>
        <div className="lp-preset-grid">
          {PROFILES.map((profile) => (
            <a key={profile.id} href={`/console?profile=${profile.id}`} onClick={followRoute} className="lp-preset-cell" data-testid={`lp-preset-${profile.id}`}>
              <h3>{profile.label}<IconArrow className="lp-preset-arrow" /></h3>
              <span>{!more && profile.id === 'default' ? 'Each grant has a time limit, a named approver and a signed receipt.' : profile.headline}</span>
              <strong>{profile.emphasis_frameworks.join(', ')}</strong>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingPage({ theme, onTheme, detailLevel, onDetailLevel }: PageProps & DetailToggleProps) {
  const [mode, setMode] = useState<WorkbenchMode>('gate');
  return (
    <div className="lp-shell">
      <Header theme={theme} onTheme={onTheme} />
      <main id="main">
        <section className="lp-hero lp-hero-ground lp-hero-linear">
          <div className="lp-container">
            <div className="lp-hero-head lp-hero-head-left">
              <div className="lp-hero-kicker">
                <span className="lp-kicker-dot" aria-hidden="true" />
                <span>{detailLevel === 'more' ? 'Zero-standing-privilege IAM control plane' : 'Temporary access safety gate'}</span>
              </div>
              <h1 className="lp-h1">Stop employees and AI bots from getting full admin keys.</h1>
              <p className="lp-hero-sub">Grant 1-hour teammate-approved access with tamper-evident{detailLevel === 'more' && ' SHA-256'} audit receipts.</p>
              <div className="lp-hero-bar">
                <div className="lp-hero-cta">
                  <a href="/console" onClick={followRoute} className="lp-btn lp-btn-primary lp-btn-lg" data-testid="lp-hero-cta">Open live console<IconArrow /></a>
                  <a href="#pitch" className="lp-btn lp-btn-lg" data-testid="lp-hero-pitch-cta"><IconPlay />Watch 30s pitch</a>
                </div>
                <div className="lp-hero-options">
                  {detailLevel === 'more' && (
                    <nav className="lp-eng-links" aria-label="Explore policies and evidence">
                      <a href="#workbench" onClick={() => setMode('iam')}>AWS IAM</a>
                      <a href="#workbench" onClick={() => setMode('cedar')}>Cedar</a>
                      <a href="/console?tab=evaluator" onClick={followRoute}>Okta</a>
                      <a href="#audit-chain">Audit proof</a>
                    </nav>
                  )}
                  <DetailToggle detailLevel={detailLevel} onDetailLevel={onDetailLevel} />
                </div>
              </div>
            </div>
            <LandingWorkbench mode={mode} onMode={setMode} detailLevel={detailLevel} />
            <p className="lp-hero-attribution" data-testid="lp-hero-attribution">Built by Michael Hoang · deterministic demo data</p>
          </div>
        </section>
        <ElevatorPitchPlayer />
        <ProofLedger />
        <LandingChapters detailLevel={detailLevel} />
        <RequestSequence more={detailLevel === 'more'} />
        <Presets more={detailLevel === 'more'} />
        <section className="lp-closing">
          <div className="lp-container">
            <h2>Inspect the full control plane in your browser.</h2>
            <p>Runs locally in your browser with zero accounts, zero API keys, and zero external requests.</p>
            <a href="/console" onClick={followRoute} className="lp-btn lp-btn-primary lp-btn-lg" data-testid="lp-closing-cta">Open AegisJIT console</a>
          </div>
        </section>
      </main>
      <footer className="lp-footer lp-footer-linear">
        <div className="lp-container lp-footer-grid">
          <div className="lp-footer-brand">
            <div className="lp-footer-lockup">
              <VaultEmblem size={24} />
              <span className="lp-wordmark">AegisJIT</span>
            </div>
            <p className="lp-footer-credit">
              Built by{' '}
              <a href="https://mikedominic-portfolio-26.netlify.app" target="_blank" rel="noopener noreferrer">
                Michael Hoang
              </a>
            </p>
            <p className="lp-footer-note">
              Sample data workspace. FastAPI and PostgreSQL 16 stack in repository.
            </p>
          </div>
          <nav className="lp-footer-cols" aria-label="Footer links">
            <div className="lp-footer-col">
              <h2 className="lp-footer-col-title">Product</h2>
              <ul className="lp-footer-list">
                <li><a href="/console" onClick={followRoute}>Console</a></li>
                <li><a href="/console?tab=evaluator" onClick={followRoute}>Evaluator</a></li>
                <li><a href="/console?tab=architecture" onClick={followRoute}>Audit proof</a></li>
              </ul>
            </div>
            <div className="lp-footer-col">
              <h2 className="lp-footer-col-title">Capabilities</h2>
              <ul className="lp-footer-list">
                <li><a href="#workbench">Access gate</a></li>
                <li><a href="#pitch">30s pitch</a></li>
                <li><a href="#chapters">Guardrails</a></li>
                <li><a href="#presets">Presets</a></li>
              </ul>
            </div>
            <div className="lp-footer-col">
              <h2 className="lp-footer-col-title">Resources</h2>
              <ul className="lp-footer-list">
                <li><a href="https://github.com/MikeDominic92/agentic-iam-grc-control-plane" target="_blank" rel="noopener noreferrer">GitHub</a></li>
                <li><a href="https://mikedominic-portfolio-26.netlify.app" target="_blank" rel="noopener noreferrer">Portfolio</a></li>
                <li>
                  <button type="button" className="lp-footer-theme-btn" onClick={onTheme}>
                    {theme === 'light' ? <IconMoon size={14} /> : <IconSun size={14} />}
                    <span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
                  </button>
                </li>
              </ul>
            </div>
          </nav>
        </div>
      </footer>
    </div>
  );
}
