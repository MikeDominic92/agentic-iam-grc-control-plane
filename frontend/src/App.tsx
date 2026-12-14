import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, detectApiMode, onEngineMutation, type ApiMode } from './api/client';
import { resetEngine, restoreEngine, snapshotEngine } from './api/mockEngine';
import { DEFAULT_PROFILE } from './api/seedData';
import type { ConnectorsResponse, CrosswalkResponse, EvalsResponse, HealthResponse, IdentitiesResponse, Profile, ReceiptsVerifyResponse } from './api/types';
import { AppContext, provenanceText, type AppState, type Focus, type InspectorSubject, type OktaWorkbench, type RemediationState, type Workbench } from './state';
import { FOLDER_LABEL, initialTheme, initialView, readParam, writeParams, type Theme, type ViewId } from './lib/url';
import { LAYER_ORDER, SEED_AS_OF, WILDCARD_IDENTITY_POLICY, evaluateWorkbench, seedWorkbench, type IamWorkbench, type LayerId } from './lib/iamEvaluator';
import { SEED_OKTA, SEED_PAIRS, evaluateSod } from './lib/oktaSod';
import { buildEvidenceBundle, downloadBytes, forgetSigningKey, type EvidenceBundle } from './lib/evidenceZip';
import { SEED, broadcast, idbGet, idbPut, onStorageMode, onSync, readLocal, storageMode, wipeAll, writeLocal, type DetailLevel } from './lib/storage';
import { downloadText } from './lib/format';
import { navCounts, probeSigningAlg } from './lib/posture';
import { CommandBar, NavDrawer, RailContent } from './components/Chrome';
import type { DetailToggleProps } from './components/DetailToggle';
import { Inspector } from './components/Inspector';
import { EvalStatus, Walkthrough } from './components/Dialogs';
import { AccessRiskLedger } from './views/AccessRiskLedger';
import { JitDesk } from './views/JitDesk';
import { Evaluator } from './views/Evaluator';
import { ConnectorDrift } from './views/ConnectorDrift';
import { EvidencePacks } from './views/EvidencePacks';
import { AuditProof } from './views/AuditProof';
import { LandingPage } from './views/LandingPage';
import { consoleRoute } from './lib/router';

const PLACEHOLDER: Record<ViewId, string> = {
  entitlements: 'Filter identities, agents, ARNs...',
  jit: 'Filter requests, scopes, verdicts...',
  evaluator: 'Filter SoD heatmap users...',
  connectors: 'Filter connectors, HTTP codes...',
  crosswalk: 'Filter controls, frameworks...',
  architecture: 'Filter...',
};
const FOOTER = 'Built by Michael Hoang · deterministic demo data · Runs locally in your browser. Synthetic seed 20261207. State persists in this browser profile until reset or evicted. Full FastAPI and PostgreSQL 16 stack in repo.';

const seedWorkbenchState = (): Workbench => ({ iam: seedWorkbench(), okta: { directory: SEED_OKTA, pairs: SEED_PAIRS }, savedAt: 0 });

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Runtime validation for anything read back from storage or an imported file. */
function validWorkbench(raw: unknown): Workbench | null {
  if (!isObj(raw) || !isObj(raw.iam) || !isObj(raw.okta)) return null;
  const iam = raw.iam as Record<string, unknown>;
  if (!isObj(iam.layers) || !isObj(iam.tuple)) return null;
  const layers = {} as IamWorkbench['layers'];
  for (const id of LAYER_ORDER) {
    const l = (iam.layers as Record<string, unknown>)[id];
    if (!isObj(l) || typeof l.text !== 'string' || typeof l.enabled !== 'boolean') return null;
    layers[id as LayerId] = { id: id as LayerId, text: l.text, enabled: id === 'identity' ? true : l.enabled };
  }
  const t = iam.tuple as Record<string, unknown>;
  const keys = ['principalArn', 'action', 'resource', 'contextJson', 'durationHours', 'approverId'] as const;
  if (!keys.every((k) => typeof t[k] === 'string')) return null;
  const status = t.principalStatus === 'suspended' || t.principalStatus === 'terminated' ? t.principalStatus : 'active';
  const okta = raw.okta as Record<string, unknown>;
  if (typeof okta.directory !== 'string' || typeof okta.pairs !== 'string') return null;
  return {
    iam: { layers, tuple: { ...(Object.fromEntries(keys.map((k) => [k, t[k] as string])) as Omit<IamWorkbench['tuple'], 'principalStatus'>), principalStatus: status } },
    okta: { directory: okta.directory, pairs: okta.pairs },
    savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : 0,
  };
}

function validRemediation(raw: unknown): Record<string, RemediationState> {
  const out: Record<string, RemediationState> = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) if (v === 'open' || v === 'fix-applied' || v === 'risk-accepted') out[k] = v;
  return out;
}

function readRoute() {
  return consoleRoute() ? `${readParam('profile') ?? DEFAULT_PROFILE}/${initialView()}` : null;
}

export function App() {
  const [route, setRoute] = useState(readRoute);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [detailLevel, setDetailLevel] = useState<DetailLevel>(() => readLocal().detailLevel ?? 'less');
  useLayoutEffect(() => {
    document.documentElement.dataset.detailLevel = detailLevel;
    writeLocal({ detailLevel });
  }, [detailLevel]);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    writeLocal({ theme });
  }, [theme]);
  useEffect(() => {
    function restoreRoute() {
      setRoute(readRoute());
      setTheme(initialTheme());
    }
    window.addEventListener('popstate', restoreRoute);
    return () => window.removeEventListener('popstate', restoreRoute);
  }, []);
  function onTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    writeParams({ theme: next });
  }
  return route === null
    ? <LandingPage theme={theme} onTheme={onTheme} detailLevel={detailLevel} onDetailLevel={setDetailLevel} />
    : <ControlPlaneApp key={route} theme={theme} onTheme={onTheme} detailLevel={detailLevel} onDetailLevel={setDetailLevel} />;
}

function ControlPlaneApp({ theme, onTheme, detailLevel, onDetailLevel }: DetailToggleProps & { theme: Theme; onTheme: () => void }) {
  const local = useMemo(readLocal, []);
  const [railCollapsed, setRailCollapsed] = useState<boolean>(local.railCollapsed ?? false);
  const [view, setView] = useState<ViewId>(initialView);
  const [profileId, setProfileId] = useState<string>(() => readParam('profile') ?? DEFAULT_PROFILE);
  const [apiMode, setApiMode] = useState<ApiMode | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [identities, setIdentities] = useState<IdentitiesResponse | null>(null);
  const [connectors, setConnectors] = useState<ConnectorsResponse | null>(null);
  const [crosswalk, setCrosswalk] = useState<CrosswalkResponse | null>(null);
  const [evals, setEvals] = useState<EvalsResponse | null>(null);
  const [receipts, setReceipts] = useState<ReceiptsVerifyResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loadedProfile, setLoadedProfile] = useState<string | null>(null);
  const [focus, setFocus] = useState<Focus>({ nonce: 0 });
  const [filter, setFilter] = useState('');
  const [inspector, setInspector] = useState<InspectorSubject | null>(null);
  const [workbench, setWorkbench] = useState<Workbench>(() => validWorkbench(local.workbench) ?? seedWorkbenchState());
  const [remediation, setRemediationMap] = useState<Record<string, RemediationState>>(() => validRemediation(local.remediation));
  const [booted, setBooted] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [walkOpen, setWalkOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [status, setStatus] = useState('');
  const [savedReceipts, setSavedReceipts] = useState<number | null>(null);
  const [verifiedAt, setVerifiedAt] = useState<string | null>(null);
  const [zip, setZip] = useState<EvidenceBundle | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipError, setZipError] = useState('');
  const [freshSeq, setFreshSeq] = useState<number | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [signingProbe, setSigningProbe] = useState('Ed25519');
  const [storageLabel, setStorageLabel] = useState(storageMode() === 'persistent' ? 'IndexedDB + localStorage' : 'memory only');
  const filterRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const profileRef = useRef(profileId);
  profileRef.current = profileId;
  const loadSeq = useRef(0);
  const wbTimer = useRef<number | undefined>(undefined);

  const say = useCallback((msg: string) => setStatus(msg), []);

  /* Rail preferences ------------------------------------------------ */
  useEffect(() => {
    writeLocal({ railCollapsed });
  }, [railCollapsed]);
  useEffect(() => onStorageMode((m, reason) => {
    setStorageLabel(m === 'persistent' ? 'IndexedDB + localStorage' : 'memory only');
    setStatus(reason);
  }), []);

  useEffect(() => {
    let alive = true;
    void probeSigningAlg().then((a) => alive && setSigningProbe(a));
    return () => {
      alive = false;
    };
  }, []);

  /* Data loading ----------------------------------------------------- */
  const loadProfile = useCallback(async (id: string) => {
    const seq = ++loadSeq.current;
    const [i, c, x] = await Promise.allSettled([api.identities(id), api.connectors(id), api.crosswalk(id)]);
    if (seq !== loadSeq.current) return;
    if (i.status === 'fulfilled') setIdentities(i.value);
    if (c.status === 'fulfilled') setConnectors(c.value);
    if (x.status === 'fulfilled') setCrosswalk(x.value);
    const prof = i.status === 'fulfilled' ? i.value.profile : null;
    if (prof?.focus) {
      setFocus((f) => ({ identityId: prof.focus.identity_id, requestId: prof.focus.request_id, logId: prof.focus.log_id, controlId: prof.focus.control_id, nonce: f.nonce + 1 }));
    }
    setLoadedProfile(id);
  }, []);

  const refresh = useCallback<AppState['refresh']>(async (parts = ['identities', 'crosswalk', 'receipts', 'health']) => {
    const id = profileRef.current;
    const jobs: Promise<unknown>[] = [];
    if (parts.includes('identities')) jobs.push(api.identities(id).then(setIdentities));
    if (parts.includes('crosswalk')) jobs.push(api.crosswalk(id).then(setCrosswalk));
    if (parts.includes('receipts')) jobs.push(api.verifyReceipts().then(setReceipts));
    if (parts.includes('health')) jobs.push(api.health().then(setHealth));
    await Promise.allSettled(jobs);
  }, []);

  const reloadAll = useCallback(async () => {
    await Promise.allSettled([loadProfile(profileRef.current), refresh(['receipts', 'health'])]);
  }, [loadProfile, refresh]);

  /* Boot: hydrate the vault from IndexedDB before the first data load. */
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [snap, wb, rem] = await Promise.all([idbGet<unknown>('engine'), idbGet<unknown>('workbench'), idbGet<unknown>('remediation')]);
      if (!alive) return;
      if (snap) restoreEngine(snap);
      const storedWb = validWorkbench(wb);
      if (storedWb) setWorkbench((cur) => (storedWb.savedAt >= cur.savedAt ? storedWb : cur));
      if (rem) setRemediationMap((cur) => ({ ...validRemediation(rem), ...cur }));
      const mode = await detectApiMode();
      if (!alive) return;
      setApiMode(mode);
      const [p, e, r, h] = await Promise.allSettled([api.profiles(), api.evals(), api.verifyReceipts(), api.health()]);
      if (!alive) return;
      if (p.status === 'fulfilled') {
        setProfiles(p.value.profiles);
        const requested = readParam('profile');
        if (!p.value.profiles.some((x) => x.id === requested)) {
          setProfileId(DEFAULT_PROFILE);
          if (requested) writeParams({ profile: DEFAULT_PROFILE });
        }
      }
      if (e.status === 'fulfilled') setEvals(e.value);
      if (r.status === 'fulfilled') {
        setReceipts(r.value);
        setSavedReceipts(r.value.count);
      }
      if (h.status === 'fulfilled') setHealth(h.value);
      setBooted(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (booted) void loadProfile(profileId);
  }, [booted, profileId, loadProfile]);

  /* Persist every engine mutation (JIT queue + receipt chain) with strict durability. */
  useEffect(
    () =>
      onEngineMutation(() => {
        const snap = snapshotEngine();
        void idbPut('engine', snap).then((ok) => {
          if (ok) setSavedReceipts(snap.receipts.length);
          broadcast('update');
        });
      }),
    [],
  );

  /* Persist workbench edits: localStorage at once, IndexedDB shortly after. */
  const persistWorkbench = useCallback((wb: Workbench) => {
    writeLocal({ workbench: wb });
    window.clearTimeout(wbTimer.current);
    wbTimer.current = window.setTimeout(() => void idbPut('workbench', wb), 150);
  }, []);

  const updateIam = useCallback(
    (fn: (w: IamWorkbench) => IamWorkbench) => {
      setWorkbench((cur) => {
        const next = { ...cur, iam: fn(cur.iam), savedAt: Date.now() };
        persistWorkbench(next);
        return next;
      });
    },
    [persistWorkbench],
  );

  const updateOkta = useCallback(
    (patch: Partial<OktaWorkbench>) => {
      setWorkbench((cur) => {
        const next = { ...cur, okta: { ...cur.okta, ...patch }, savedAt: Date.now() };
        persistWorkbench(next);
        return next;
      });
    },
    [persistWorkbench],
  );

  const setRemediation = useCallback((logId: string, state: RemediationState) => {
    setRemediationMap((cur) => {
      const next = { ...cur, [logId]: state };
      writeLocal({ remediation: next });
      void idbPut('remediation', next);
      return next;
    });
  }, []);

  /* Cross-tab sync --------------------------------------------------- */
  const applySeedLocally = useCallback(() => {
    window.clearTimeout(wbTimer.current);
    onDetailLevel('less');
    resetEngine();
    forgetSigningKey();
    setWorkbench(seedWorkbenchState());
    setRemediationMap({});
    setZip(null);
    setFreshSeq(null);
    setVerifiedAt(null);
  }, [onDetailLevel]);

  useEffect(
    () =>
      onSync(async (m) => {
        if (m.type === 'reset') {
          applySeedLocally();
          setStatus('Another tab reset the demo to seed 20261207.');
        } else {
          const [snap, wb, rem] = await Promise.all([idbGet<unknown>('engine'), idbGet<unknown>('workbench'), idbGet<unknown>('remediation')]);
          if (snap) restoreEngine(snap);
          const v = validWorkbench(wb);
          if (v) setWorkbench(v);
          setRemediationMap(validRemediation(rem));
        }
        await reloadAll();
      }),
    [applySeedLocally, reloadAll],
  );

  /* Derived engines -------------------------------------------------- */
  const evaluation = useMemo(() => evaluateWorkbench(workbench.iam), [workbench.iam]);
  const sod = useMemo(() => evaluateSod(workbench.okta.directory, workbench.okta.pairs), [workbench.okta]);

  /* Navigation ------------------------------------------------------- */
  const goTo = useCallback<AppState['goTo']>((next, f) => {
    if (f) setFocus((prev) => ({ ...prev, ...f, nonce: prev.nonce + 1 }));
    setView(next);
    setFilter('');
    // Keep legacy root bookmarks on the console even when returning to its default view.
    writeParams({ tab: next === 'entitlements' && window.location.pathname === '/console' ? null : next, folder: null });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      filterRef.current?.focus();
      filterRef.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onProfile = (id: string) => {
    setProfileId(id);
    writeParams({ profile: id });
  };

  /* Actions ---------------------------------------------------------- */
  const verifyChain = useCallback(async () => {
    const r = await api.verifyReceipts();
    setReceipts(r);
    setVerifiedAt(r.verified_at);
    setStatus(detailLevel === 'more'
      ? `Recomputed ${r.count} receipts from the 64-zero genesis: ${r.valid ? 'VERIFIED' : 'BROKEN'}. Head ${r.head_hash.slice(0, 16)}.`
      : r.valid ? `Verified all ${r.count} receipts.` : 'Receipt verification failed.');
  }, [detailLevel]);

  const exportZip = useCallback(async (): Promise<EvidenceBundle | null> => {
    setZipBusy(true);
    setZipError('');
    try {
      const chain = await api.verifyReceipts();
      const cw = crosswalk ?? (await api.crosswalk(profileRef.current));
      const ev = evaluateWorkbench(workbench.iam);
      const sd = evaluateSod(workbench.okta.directory, workbench.okta.pairs);
      let collected: string | null = null;
      try {
        const ctx = JSON.parse(workbench.iam.tuple.contextJson) as Record<string, unknown>;
        collected = typeof ctx['aegis:EvidenceCollectedAt'] === 'string' ? (ctx['aegis:EvidenceCollectedAt'] as string) : null;
      } catch {
        collected = null;
      }
      const bundle = await buildEvidenceBundle({
        profileId: profileRef.current,
        asOf: cw.summary.as_of || SEED_AS_OF,
        iamPolicy: {
          layers: Object.fromEntries(LAYER_ORDER.map((id) => [id, { enabled: workbench.iam.layers[id].enabled, document: workbench.iam.layers[id].text }])),
          tuple: workbench.iam.tuple,
        },
        oktaRules: { directory: workbench.okta.directory, toxic_pairs: workbench.okta.pairs },
        evaluation: {
          iam: {
            verdict: ev.verdict,
            aws_verdict: ev.awsVerdict,
            decided_at_step: ev.decidedAtStep,
            headline: ev.headline,
            winning: ev.winning,
            guardrails: ev.guardrails,
            trace: ev.trace,
            diagnostics: ev.diagnostics,
            synthesis: ev.synthesis ? { actions: ev.synthesis.actions, resource: ev.synthesis.resource, policy: ev.synthesis.policyJson, not_before: ev.synthesis.notBefore, not_after: ev.synthesis.notAfter } : null,
          },
          sod: {
            users: sd.users,
            violations: sd.violations,
            errors: sd.errors,
            matrix: sd.rows.map((r) => ({ user: r.user.id, violations: r.violations, cells: r.cells.map((c) => ({ pair: c.pair.id, state: c.state })) })),
          },
        },
        receiptChain: { valid: chain.valid, count: chain.count, head_hash: chain.head_hash, receipts: chain.receipts },
        verdict: { verdict: ev.verdict, rules: ev.guardrails.map((g) => g.rule), provenance: provenanceText(ev.winning) },
        controls: cw.controls.map((c) => ({
          control_id: c.control_id,
          oscal_id: c.oscal_id,
          title: c.title,
          status: c.status,
          freshness: c.evidence.freshness,
          collected_at: c.evidence.collected_at,
          expires_at: c.evidence.expires_at,
          mappings: c.mappings,
        })),
        evidenceCollectedAt: collected,
      });
      setZip(bundle);
      downloadBytes(bundle.filename, bundle.bytes);
      setStatus(detailLevel === 'more' ? `Signed ZIP exported (${bundle.alg}). SHA-256 ${bundle.zipSha256.slice(0, 16)}.` : 'Signed ZIP exported.');
      return bundle;
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Export failed.';
      setZipError(msg);
      setStatus(`Signed ZIP export failed: ${msg}`);
      return null;
    } finally {
      setZipBusy(false);
    }
  }, [crosswalk, workbench, detailLevel]);

  const blockWildcard = useCallback(() => {
    updateIam((w) => ({
      ...w,
      layers: { ...w.layers, identity: { ...w.layers.identity, enabled: true, text: WILDCARD_IDENTITY_POLICY } },
      tuple: { ...w.tuple, durationHours: '1' },
    }));
    goTo('evaluator');
    setInspector({ kind: 'evaluation' });
    setStatus('Blocked full admin access. A narrower one-hour request is ready for review.');
  }, [updateIam, goTo]);

  const onReset = useCallback(async () => {
    setResetBusy(true);
    try {
      setInspector(null);
      await wipeAll();
      applySeedLocally();
      const res = await api.reset();
      broadcast('reset');
      await reloadAll();
      setSavedReceipts(res.receipt_chain.count);
      setStatus(`Reset to seed ${SEED}. Receipt chain ${res.receipt_chain.valid ? 'VERIFIED' : 'BROKEN'} with ${res.receipt_chain.count} receipts; browser storage cleared.`);
    } finally {
      setResetBusy(false);
    }
  }, [applySeedLocally, reloadAll]);

  const onExportState = useCallback(() => {
    const payload = {
      kind: 'aegisjit-state',
      v: 1,
      seed: SEED,
      prefs: { theme, railCollapsed },
      workbench,
      remediation,
      engine: snapshotEngine(),
    };
    downloadText('aegisjit-state.json', `${JSON.stringify(payload, null, 2)}\n`, 'application/json');
    setStatus('State exported as aegisjit-state.json.');
  }, [theme, railCollapsed, workbench, remediation]);

  const onImportFile = useCallback(
    async (file: File) => {
      try {
        if (file.size > 2_000_000) throw new Error('File is larger than 2 MB.');
        const parsed: unknown = JSON.parse(await file.text());
        if (!isObj(parsed) || parsed.kind !== 'aegisjit-state' || parsed.v !== 1 || parsed.seed !== SEED) throw new Error('Not an AegisJIT v1 state file for seed 20261207.');
        const wb = validWorkbench(parsed.workbench);
        if (!wb) throw new Error('Workbench section is malformed.');
        if (!restoreEngine(parsed.engine)) throw new Error('Receipt chain in the file does not verify from genesis; nothing was imported.');
        const next = { ...wb, savedAt: Date.now() };
        setWorkbench(next);
        persistWorkbench(next);
        const rem = validRemediation(parsed.remediation);
        setRemediationMap(rem);
        writeLocal({ remediation: rem });
        await Promise.all([idbPut('engine', snapshotEngine()), idbPut('remediation', rem)]);
        broadcast('import');
        await reloadAll();
        const chain = await api.verifyReceipts();
        setSavedReceipts(chain.count);
        setStatus(`Imported state: ${chain.count} receipts, chain ${chain.valid ? 'VERIFIED' : 'BROKEN'}.`);
      } catch (e) {
        setStatus(`Import refused: ${e instanceof Error ? e.message : 'unreadable file'}`);
      }
    },
    [persistWorkbench, reloadAll],
  );

  const profile = useMemo(() => profiles.find((p) => p.id === profileId) ?? identities?.profile ?? null, [profiles, profileId, identities]);

  const signingAlg = zip ? (zip.alg === 'Ed25519' ? 'Ed25519' : 'ECDSA P-256') : signingProbe;

  const ctx: AppState = {
    detailLevel,
    setDetailLevel: onDetailLevel,
    apiMode,
    profileId,
    profile,
    profiles,
    identities,
    connectors,
    crosswalk,
    evals,
    receipts,
    health,
    view,
    goTo,
    focus,
    filter,
    setFilter,
    inspect: setInspector,
    workbench,
    updateIam,
    updateOkta,
    evaluation,
    sod,
    remediation,
    setRemediation,
    refresh,
    verifyChain,
    verifiedAt,
    exportZip,
    zip,
    zipBusy,
    zipError,
    signingAlg,
    freshSeq,
    setFreshSeq,
    say,
  };

  const ready = booted && loadedProfile === profileId;
  const counts = useMemo(() => navCounts(identities, sod.errors.length ? null : sod.violations, connectors, crosswalk), [identities, sod, connectors, crosswalk]);
  const railProps = { view, onView: (v: ViewId) => goTo(v), profiles, profileId, onProfile, receipts, counts, signingAlg };

  return (
    <AppContext.Provider value={ctx}>
      <div
        className="vault"
        data-rail={railCollapsed ? 'collapsed' : 'open'}
        data-ready={ready ? 'true' : 'false'}
        data-api-mode={apiMode ?? ''}
        data-loaded-profile={loadedProfile ?? ''}
        data-saved-receipts={savedReceipts ?? ''}
        data-view={view}
        data-testid="vault"
      >
        <aside className="rail" aria-label="Control plane sidebar">
          <RailContent {...railProps} idPrefix="rail" collapsed={railCollapsed} onToggleCollapse={() => setRailCollapsed((c) => !c)} />
        </aside>

        <div className="main-col">
          <CommandBar
            filter={filter}
            onFilter={setFilter}
            filterRef={filterRef}
            filterLabel={`Filter ${FOLDER_LABEL[view]}`}
            filterPlaceholder={PLACEHOLDER[view]}
            onMenu={() => setNavOpen(true)}
            onBlockWildcard={blockWildcard}
            theme={theme}
            onTheme={onTheme}
            utility={{
              onReset: () => void onReset(),
              onExportState,
              onImportState: () => importRef.current?.click(),
              onEvalStatus: () => setEvalOpen(true),
              onWalkthrough: () => setWalkOpen(true),
              onVerify: () => void verifyChain(),
              onExportZip: () => void exportZip(),
              receipts,
              signingAlg,
              evalLine: evals ? `${evals.passed_cases}/${evals.total_cases} Evals` : 'loading',
              storage: storageLabel,
              resetBusy,
            }}
          />

          <main className="canvas" id="main" data-ready={ready ? 'true' : 'false'}>
            {view === 'entitlements' && <AccessRiskLedger onBlockWildcard={blockWildcard} />}
            {view === 'jit' && <JitDesk />}
            {view === 'evaluator' && <Evaluator />}
            {view === 'connectors' && <ConnectorDrift />}
            {view === 'crosswalk' && <EvidencePacks />}
            {view === 'architecture' && <AuditProof />}
          </main>

          <footer className="footer">
            <p className="status-line" role="status" aria-live="polite" data-testid="status-line">
              {status}
            </p>
            <p data-testid="honest-footer">{FOOTER}</p>
          </footer>
        </div>

        <input
          ref={importRef}
          type="file"
          accept="application/json,.json"
          hidden
          data-testid="import-state-input"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void onImportFile(f);
          }}
        />

        <Inspector subject={inspector} onClose={() => setInspector(null)} />
        <NavDrawer {...railProps} open={navOpen} onOpenChange={setNavOpen} />
        <Walkthrough open={walkOpen} onOpenChange={setWalkOpen} onJump={(v) => goTo(v)} onCta={blockWildcard} />
        <EvalStatus open={evalOpen} onOpenChange={setEvalOpen} evals={evals} />
      </div>
    </AppContext.Provider>
  );
}
