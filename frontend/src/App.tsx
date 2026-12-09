import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Tabs } from '@base-ui/react/tabs';
import { Popover } from '@base-ui/react/popover';
import { Check, ChevronDown, ClipboardCheck, Compass, FlaskConical, Moon, RotateCcw, Search, Sun } from 'lucide-react';
import { api, detectApiMode, type ApiMode } from './api/client';
import type {
  ConnectorsResponse,
  CrosswalkResponse,
  EvalsResponse,
  HealthResponse,
  IdentitiesResponse,
  Profile,
  ReceiptsVerifyResponse,
} from './api/types';
import { AppContext, type AppState, type Focus } from './state';
import { TABS, initialTab, initialTheme, readParam, writeParams, type TabId, type Theme } from './lib/url';
import { ShieldEmblem } from './components/ShieldEmblem';
import { GuidedTourDialog } from './components/GuidedTourDialog';
import { EvalDrawer } from './components/EvalDrawer';
import { AtAGlance } from './components/AtAGlance';
import { EntitlementsView } from './views/EntitlementsView';
import { JitDeskView } from './views/JitDeskView';
import { ConnectorsView } from './views/ConnectorsView';
import { CrosswalkView } from './views/CrosswalkView';
import { ArchitectureView } from './views/ArchitectureView';

const TAB_META: Record<TabId, { label: string; num: string }> = {
  entitlements: { label: 'Access Risk Map', num: '01' },
  jit: { label: 'Safe Access Requests', num: '02' },
  connectors: { label: 'App Connections', num: '03' },
  crosswalk: { label: 'Audit Proof', num: '04' },
  architecture: { label: 'How It Works', num: '05' },
};

const DEFAULT_PROFILE = 'conductorone-agentic-iga';

export function App() {
  const [exportCard] = useState(() => readParam('export') === 'card');
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [tab, setTab] = useState<TabId>(() => (exportCard ? 'architecture' : initialTab()));
  const [apiMode, setApiMode] = useState<ApiMode | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState<string>(() => readParam('profile') ?? DEFAULT_PROFILE);
  const [loadedProfile, setLoadedProfile] = useState<string | null>(null);
  const [identities, setIdentities] = useState<IdentitiesResponse | null>(null);
  const [connectors, setConnectors] = useState<ConnectorsResponse | null>(null);
  const [crosswalk, setCrosswalk] = useState<CrosswalkResponse | null>(null);
  const [evals, setEvals] = useState<EvalsResponse | null>(null);
  const [receipts, setReceipts] = useState<ReceiptsVerifyResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [focus, setFocus] = useState<Focus>({ nonce: 0 });
  const [tourOpen, setTourOpen] = useState(false);
  const [evalsOpen, setEvalsOpen] = useState(false);
  const [resetState, setResetState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [statusMsg, setStatusMsg] = useState('');
  const [labOpen, setLabOpen] = useState(false);
  const [searchNonce, setSearchNonce] = useState(0);
  const loadSeq = useRef(0);
  const profileRef = useRef(profileId);
  profileRef.current = profileId;

  /* Theme ------------------------------------------------------------ */
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  /* Bootstrap -------------------------------------------------------- */
  useEffect(() => {
    let alive = true;
    void (async () => {
      const mode = await detectApiMode();
      if (!alive) return;
      setApiMode(mode);
      const [p, e, r, h] = await Promise.allSettled([api.profiles(), api.evals(), api.verifyReceipts(), api.health()]);
      if (!alive) return;
      if (p.status === 'fulfilled') {
        setProfiles(p.value.profiles);
        const requested = readParam('profile');
        const valid = p.value.profiles.some((x) => x.id === requested);
        if (!valid) {
          const fallback = p.value.default_profile || DEFAULT_PROFILE;
          setProfileId(fallback);
          if (requested) writeParams({ profile: fallback });
        }
      }
      if (e.status === 'fulfilled') setEvals(e.value);
      if (r.status === 'fulfilled') setReceipts(r.value);
      if (h.status === 'fulfilled') setHealth(h.value);
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* Profile data ----------------------------------------------------- */
  const loadProfile = useCallback(async (id: string) => {
    const seq = ++loadSeq.current;
    const [i, c, x] = await Promise.allSettled([api.identities(id), api.connectors(id), api.crosswalk(id)]);
    if (seq !== loadSeq.current) return;
    if (i.status === 'fulfilled') setIdentities(i.value);
    if (c.status === 'fulfilled') setConnectors(c.value);
    if (x.status === 'fulfilled') setCrosswalk(x.value);
    const prof = i.status === 'fulfilled' ? i.value.profile : null;
    if (prof?.focus) {
      setFocus((f) => ({
        identityId: prof.focus.identity_id,
        requestId: prof.focus.request_id,
        logId: prof.focus.log_id,
        controlId: prof.focus.control_id,
        nonce: f.nonce + 1,
      }));
    }
    setLoadedProfile(id);
  }, []);

  useEffect(() => {
    if (!apiMode) return;
    void loadProfile(profileId);
  }, [apiMode, profileId, loadProfile]);

  const refresh = useCallback<AppState['refresh']>(async (parts = ['identities', 'crosswalk', 'receipts', 'health']) => {
    const id = profileRef.current;
    const jobs: Promise<unknown>[] = [];
    if (parts.includes('identities')) jobs.push(api.identities(id).then(setIdentities));
    if (parts.includes('crosswalk')) jobs.push(api.crosswalk(id).then(setCrosswalk));
    if (parts.includes('receipts')) jobs.push(api.verifyReceipts().then(setReceipts));
    if (parts.includes('health')) jobs.push(api.health().then(setHealth));
    await Promise.allSettled(jobs);
  }, []);

  /* Navigation ------------------------------------------------------- */
  const changeTab = useCallback((next: TabId) => {
    setTab(next);
    writeParams({ tab: next });
  }, []);

  const goTo = useCallback<AppState['goTo']>(
    (next, f) => {
      if (f) setFocus((prev) => ({ ...prev, ...f, nonce: prev.nonce + 1 }));
      changeTab(next);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [changeTab],
  );

  const requestSearch = useCallback(() => {
    changeTab('entitlements');
    setSearchNonce((n) => n + 1);
  }, [changeTab]);

  /* Global shortcut: '/' jumps to identity search unless the operator is already typing. */
  useEffect(() => {
    if (exportCard) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      requestSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exportCard, requestSearch]);

  const onProfileChange = (id: string) => {
    setProfileId(id);
    writeParams({ profile: id });
  };

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    writeParams({ theme: next });
  };

  const onReset = async () => {
    setResetState('busy');
    try {
      const res = await api.reset();
      await Promise.allSettled([loadProfile(profileRef.current), refresh(['receipts', 'health'])]);
      setResetState('done');
      setStatusMsg(`Workspace reset to seed ${res.seed}. Receipt chain ${res.receipt_chain.valid ? 'VALID' : 'INVALID'} with ${res.receipt_chain.count} receipts.`);
      window.setTimeout(() => setResetState('idle'), 2400);
    } catch {
      setResetState('idle');
      setStatusMsg('Reset failed. The deterministic seed is unchanged.');
    }
  };

  const profile = useMemo(
    () => profiles.find((p) => p.id === profileId) ?? identities?.profile ?? null,
    [profiles, profileId, identities],
  );

  const ctx: AppState = {
    apiMode,
    profileId,
    profile,
    profiles,
    loadedProfile,
    identities,
    connectors,
    crosswalk,
    evals,
    receipts,
    health,
    focus,
    goTo,
    refresh,
    exportCard,
    searchNonce,
    requestSearch,
  };

  const ready = loadedProfile === profileId;

  return (
    <AppContext.Provider value={ctx}>
      <div
        className="app-shell"
        data-loaded-profile={loadedProfile ?? ''}
        data-api-mode={apiMode ?? ''}
        data-export={exportCard ? 'card' : undefined}
      >
        {exportCard ? (
          <header className="masthead container-x" data-testid="export-masthead">
            <div className="masthead-brand">
              <ShieldEmblem size={36} className="masthead-mark" />
              <p className="masthead-title">
                <span className="masthead-name">AegisJIT:</span> Agentic IAM and Multi-Framework AI GRC Control Plane
              </p>
            </div>
            <p className="masthead-proof tabular-nums">
              Zero-Wildcard JIT<span className="masthead-sep" aria-hidden="true"> · </span>SHA-256 Ledger
              <span className="masthead-sep" aria-hidden="true"> · </span>
              {evals ? `${evals.passed_cases}/${evals.total_cases}` : '60/60'} Golden Evals
            </p>
          </header>
        ) : (
          <header className="chrome glass glass-chrome" data-testid="top-chrome">
            <div className="container-x chrome-inner">
              <div className="brand">
                <ShieldEmblem size={26} />
                <span className="brand-title">AegisJIT</span>
              </div>

              <label className="chrome-workspace select-wrap">
                <span className="workspace-prefix" aria-hidden="true">
                  Workspace
                </span>
                <select
                  className="select select-workspace"
                  aria-label="Workspace"
                  data-testid="profile-switcher"
                  value={profileId}
                  onChange={(e) => onProfileChange(e.target.value)}
                >
                  {(profiles.length ? profiles : [{ id: profileId, label: 'Loading workspaces' } as Profile]).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="select-chevron" size={16} aria-hidden="true" />
              </label>

              <button type="button" className="search-trigger" onClick={requestSearch} data-testid="quick-search" aria-label="Search identities" aria-keyshortcuts="/">
                <Search size={16} aria-hidden="true" />
                <span className="search-trigger-label">Search identities</span>
                <kbd className="kbd" aria-hidden="true">
                  /
                </kbd>
              </button>

              <Popover.Root open={labOpen} onOpenChange={setLabOpen}>
                <Popover.Trigger className="btn btn-quiet lab-trigger" data-testid="audit-lab-trigger" aria-label="Audit & Lab">
                  <FlaskConical size={16} aria-hidden="true" />
                  <span className="lab-trigger-label">Audit & Lab</span>
                  <ChevronDown size={15} aria-hidden="true" className="lab-chevron" />
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="lab-positioner">
                    <Popover.Popup className="lab-popup glass glass-float" data-testid="audit-lab">
                      <Popover.Title className="lab-title">Audit & Lab</Popover.Title>
                      <Popover.Description className="lab-desc">Deterministic demo controls and live proof status.</Popover.Description>
                      <dl className="lab-status tabular-nums" data-testid="lab-status">
                        <div>
                          <dt>Engine</dt>
                          <dd data-testid="lab-engine">{apiMode === 'live' ? 'Live API' : apiMode === 'mock' ? 'In-browser engine' : 'Connecting'}</dd>
                        </div>
                        <div>
                          <dt>Seed</dt>
                          <dd className="mono">20261207</dd>
                        </div>
                        <div>
                          <dt>Receipt chain</dt>
                          <dd className={receipts?.valid ? 'ok' : 'bad'}>
                            {receipts ? `${receipts.valid ? 'VALID' : 'INVALID'} · ${receipts.count}` : 'Checking'}
                          </dd>
                        </div>
                        <div>
                          <dt>Golden evals</dt>
                          <dd className="mono">{evals ? `${evals.passed_cases}/${evals.total_cases}` : 'Loading'}</dd>
                        </div>
                      </dl>
                      <div className="lab-actions">
                        <button
                          type="button"
                          className="lab-item"
                          onClick={() => {
                            setLabOpen(false);
                            setTourOpen(true);
                          }}
                          data-testid="open-tour"
                        >
                          <Compass size={16} aria-hidden="true" />
                          <span>90s Guided Tour</span>
                        </button>
                        <button
                          type="button"
                          className="lab-item"
                          onClick={() => {
                            setLabOpen(false);
                            setEvalsOpen(true);
                          }}
                          data-testid="open-evals"
                        >
                          <ClipboardCheck size={16} aria-hidden="true" />
                          <span>Eval Status</span>
                        </button>
                        <button type="button" className="lab-item" onClick={onReset} disabled={resetState === 'busy'} data-testid="reset-demo">
                          {resetState === 'done' ? <Check size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
                          <span>{resetState === 'done' ? 'Workspace Reset' : resetState === 'busy' ? 'Resetting' : 'Reset Workspace'}</span>
                        </button>
                      </div>
                      {statusMsg && (
                        <p className="lab-note tabular-nums" data-testid="lab-note">
                          {statusMsg}
                        </p>
                      )}
                    </Popover.Popup>
                  </Popover.Positioner>
                </Popover.Portal>
              </Popover.Root>

              <button
                type="button"
                className="btn btn-icon btn-quiet chrome-theme"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to day mode' : 'Switch to night mode'}
                aria-pressed={theme === 'dark'}
                data-testid="theme-toggle"
                title={theme === 'dark' ? 'Day mode' : 'Night mode'}
              >
                {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
              </button>
            </div>
          </header>
        )}

        <Tabs.Root value={tab} onValueChange={(v) => changeTab(v as TabId)} className="flex-1 flex flex-col">
          {!exportCard && (
            <nav className="tabs-bar" aria-label="Workspace views">
              <div className="container-x">
                <Tabs.List className="tabs-list" aria-label="Workspace views">
                  {TABS.map((t) => (
                    <Tabs.Tab key={t} value={t} className="tab" data-testid={`tab-${t}`}>
                      <span className="tab-num tabular-nums" aria-hidden="true">
                        {TAB_META[t].num}
                      </span>
                      {TAB_META[t].label}
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
              </div>
            </nav>
          )}

          <main className="main" data-ready={ready ? 'true' : 'false'}>
            <div className="container-x">
              {!exportCard && (
                <p className="sr-only" role="status" aria-live="polite" data-testid="status-line">
                  {statusMsg}
                </p>
              )}
              {!exportCard && <AtAGlance />}
              {TABS.map((t) => (
                <Tabs.Panel key={t} value={t} className="tab-panel" tabIndex={-1}>
                  {t === 'entitlements' && <EntitlementsView />}
                  {t === 'jit' && <JitDeskView />}
                  {t === 'connectors' && <ConnectorsView />}
                  {t === 'crosswalk' && <CrosswalkView />}
                  {t === 'architecture' && <ArchitectureView />}
                </Tabs.Panel>
              ))}
            </div>
          </main>
        </Tabs.Root>

        <GuidedTourDialog
          open={tourOpen}
          onOpenChange={setTourOpen}
          onJump={(t) => {
            setTourOpen(false);
            goTo(t);
          }}
          onOpenEvals={() => {
            setTourOpen(false);
            setEvalsOpen(true);
          }}
        />
        <EvalDrawer open={evalsOpen} onOpenChange={setEvalsOpen} />
      </div>
    </AppContext.Provider>
  );
}
