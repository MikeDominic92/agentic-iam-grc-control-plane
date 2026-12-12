import { useEffect, useState } from 'react';
import { PROFILES, SEED } from '../api/seedData';
import { CLAIMS, Claim, ClaimTable } from '../components/Claims';
import { ElevatorPitchPlayer } from '../components/ElevatorPitchPlayer';
import { IconArrow, IconMoon, IconPlay, IconSun, VaultEmblem } from '../components/Glyphs';
import { LandingChapters } from '../components/LandingChapters';
import { LandingWorkbench, type WorkbenchMode } from '../components/LandingWorkbench';
import { followRoute } from '../lib/router';
import type { Theme } from '../lib/url';

const ledger = [
  ['wildcard_escalation_leak_rate', 'Wildcard escalation leak rate'],
  ['eval_pass', 'Golden evals passed'],
  ['policy_accuracy', 'Policy decision accuracy'],
  ['crosswalk_exact_match', 'Crosswalk exact match'],
  ['brier_skill_score', 'Risk calibration skill score'],
];

const steps = [
  ['Evaluate every policy layer', 'Parse AWS IAM boundaries, SCPs, Cedar rules, and Okta SoD matrices on every edit before a grant enters the queue.'],
  ['Scope privileges and bound time', 'Synthesize concrete read actions in place of wildcards, enforce peer human approval, and schedule automatic expiry within four hours.'],
  ['Seal tamper-evident proof', 'Append a SHA-256 receipt linked to the prior hash and package OSCAL evidence mapped across six compliance frameworks.'],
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
          <VaultEmblem /><span className="lp-wordmark">Aegis</span>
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
        <h2>Measured against {cases === '60' ? 'sixty' : cases} adversarial test cases.</h2>
        <p>Every figure reads directly from claims.json, compiled from the deterministic golden suite in this repository.</p>
        <div className="lp-ledger-strip">
          {ledger.map(([key, label]) => (
            <div key={key}><Claim k={key} /><span>{label}</span></div>
          ))}
        </div>
        <details className="lp-claims-more">
          <summary className="lp-disclosure-btn">Inspect all nine verified claims from {CLAIMS.source}</summary>
          <ClaimTable />
        </details>
      </div>
    </section>
  );
}

function RequestSequence() {
  return (
    <section className="lp-band lp-sequence">
      <div className="lp-container">
        <h2>How every access request moves through Aegis.</h2>
        <ol className="lp-steps">
          {steps.map(([title, copy], i) => (
            <li key={title}>
              <span aria-hidden="true">{i + 1}</span>
              <h3>{title}</h3>
              <p>{copy}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Presets() {
  return (
    <section className="lp-band lp-presets" id="presets">
      <div className="lp-container">
        <h2>Start from a live compliance scenario.</h2>
        <p>Six declarative presets run the exact same guardrail engine while prioritizing a different operational workflow first.</p>
        <div className="lp-preset-grid">
          {PROFILES.map((profile) => (
            <a key={profile.id} href={`/console?profile=${profile.id}`} onClick={followRoute} className="lp-preset-cell" data-testid={`lp-preset-${profile.id}`}>
              <h3>{profile.label}<IconArrow className="lp-preset-arrow" /></h3>
              <span>{profile.headline}</span>
              <strong>{profile.emphasis_frameworks.join(', ')}</strong>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingPage({ theme, onTheme }: PageProps) {
  const [mode, setMode] = useState<WorkbenchMode>('gate');
  return (
    <div className="lp-shell">
      <Header theme={theme} onTheme={onTheme} />
      <main id="main">
        <section className="lp-hero lp-hero-ground">
          <div className="lp-container">
            <div className="lp-hero-head">
              <h1 className="lp-h1">Stop employees and AI bots from getting full admin keys.</h1>
              <p className="lp-hero-sub">Grant 1-hour teammate-approved access with tamper-proof audit records.</p>
              <div className="lp-hero-cta">
                <a href="/console" onClick={followRoute} className="lp-btn lp-btn-primary lp-btn-lg" data-testid="lp-hero-cta">Open live console<IconArrow /></a>
                <a href="#pitch" className="lp-btn lp-btn-lg" data-testid="lp-hero-pitch-cta"><IconPlay />Watch 30s pitch</a>
              </div>
              <nav className="lp-eng-links" aria-label="Explore policies and evidence">
                <a href="#workbench" onClick={() => setMode('iam')}>AWS IAM</a>
                <a href="#workbench" onClick={() => setMode('cedar')}>Cedar</a>
                <a href="/console?tab=evaluator" onClick={followRoute}>Okta</a>
                <a href="#audit-chain">OSCAL</a>
              </nav>
            </div>
            <LandingWorkbench mode={mode} onMode={setMode} />
          </div>
        </section>
        <ElevatorPitchPlayer />
        <ProofLedger />
        <LandingChapters />
        <RequestSequence />
        <Presets />
        <section className="lp-closing">
          <div className="lp-container">
            <h2>Inspect the full control plane in your browser.</h2>
            <p>Runs locally on synthetic seed {SEED} with zero accounts, zero API keys, and zero external requests.</p>
            <a href="/console" onClick={followRoute} className="lp-btn lp-btn-primary lp-btn-lg" data-testid="lp-closing-cta">Open Aegis console</a>
          </div>
        </section>
      </main>
      <footer className="lp-footer">
        <div className="lp-container">
          <span className="lp-wordmark">Aegis</span>
          <p>Runs locally in your browser. Synthetic seed {SEED}. Full FastAPI and PostgreSQL 16 stack in this repository.</p>
          <nav aria-label="Console links">
            <a href="/console" onClick={followRoute}>Console</a>
            <a href="/console?tab=evaluator" onClick={followRoute}>Evaluator</a>
            <a href="/console?tab=architecture" onClick={followRoute}>Audit proof</a>
            <button type="button" onClick={onTheme}>{theme === 'light' ? 'Dark mode' : 'Light mode'}</button>
          </nav>
        </div>
      </footer>
    </div>
  );
}
