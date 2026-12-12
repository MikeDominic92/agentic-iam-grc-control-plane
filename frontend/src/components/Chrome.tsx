import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Dialog } from '@base-ui/react/dialog';
import type { Profile, ReceiptsVerifyResponse } from '../api/types';
import { FOLDERS, FOLDER_LABEL, type FolderId, type Theme, type ViewId } from '../lib/url';
import type { NavCounts } from '../lib/posture';
import { followRoute } from '../lib/router';
import { FolderGlyph, IconArchive, IconArrow, IconChevron, IconClose, IconMenu, IconMoon, IconMore, IconRailCollapse, IconSearch, IconShield, IconSun, VaultEmblem } from './Glyphs';

/* ------------------------------------------------------------------ */
/* Control plane sidebar                                                */
/* ------------------------------------------------------------------ */

export interface RailProps {
  view: ViewId;
  onView: (v: ViewId) => void;
  profiles: Profile[];
  profileId: string;
  onProfile: (id: string) => void;
  receipts: ReceiptsVerifyResponse | null;
  counts: NavCounts;
  signingAlg: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  idPrefix: string;
}

const COUNT_TONE: Record<FolderId, (n: number) => 'neutral' | 'accent' | 'crimson' | 'amber'> = {
  entitlements: () => 'neutral',
  jit: (n) => (n ? 'accent' : 'neutral'),
  evaluator: (n) => (n ? 'crimson' : 'neutral'),
  connectors: (n) => (n ? 'amber' : 'neutral'),
  crosswalk: () => 'neutral',
};

const COUNT_HINT: Record<FolderId, string> = {
  entitlements: 'identities',
  jit: 'pending requests',
  evaluator: 'SoD violations',
  connectors: 'failing syncs',
  crosswalk: 'controls',
};

export function RailContent({ view, onView, profiles, profileId, onProfile, receipts, counts, signingAlg, collapsed, onToggleCollapse, idPrefix }: RailProps) {
  const valid = receipts?.valid ?? true;
  const current = profiles.find((p) => p.id === profileId);
  return (
    <div className="rail-inner">
      <div className="rail-head">
        <a href="/" className="rail-home" onClick={followRoute} data-testid={`${idPrefix}-home-btn`} aria-label={collapsed ? 'Aegis home' : undefined}>
          <VaultEmblem />
          <span className="rail-brand">
            <span className="rail-title">Aegis</span>
            <span className="rail-tagline">IAM control plane</span>
          </span>
          <span className="sr-only"> home</span>
        </a>
        {onToggleCollapse && (
          <button
            type="button"
            className="btn btn-quiet btn-icon rail-toggle"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            data-testid="rail-toggle"
          >
            <IconRailCollapse collapsed={collapsed} />
          </button>
        )}
      </div>

      <label className="workspace" htmlFor={`${idPrefix}-profile`}>
        <span className="workspace-label">Workspace profile</span>
        <span className="workspace-select">
          <span className="workspace-avatar" aria-hidden="true">
            {(current?.label ?? 'A').slice(0, 1)}
          </span>
          <select
            id={`${idPrefix}-profile`}
            className="workspace-native"
            value={profileId}
            onChange={(e) => onProfile(e.target.value)}
            data-testid={`${idPrefix}-profile-switcher`}
          >
            {(profiles.length ? profiles : [{ id: profileId, label: 'Loading' } as Profile]).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <IconChevron className="workspace-chevron" />
        </span>
      </label>

      <nav aria-label="Control plane views" className="rail-nav">
        <span className="rail-section-label">Views</span>
        <ul className="folders">
          {FOLDERS.map((f: FolderId) => {
            const n = counts[f];
            return (
              <li key={f}>
                <button
                  type="button"
                  className="folder"
                  aria-current={view === f ? 'page' : undefined}
                  onClick={() => onView(f)}
                  data-testid={`${idPrefix}-folder-${f}`}
                  aria-label={collapsed ? FOLDER_LABEL[f] : undefined}
                  title={collapsed ? FOLDER_LABEL[f] : undefined}
                >
                  <FolderGlyph kind={f} />
                  <span className="folder-label">{FOLDER_LABEL[f]}</span>
                  {n !== null && (
                    <span className="count-pill" data-tone={COUNT_TONE[f](n)} data-testid={`${idPrefix}-count-${f}`}>
                      {n}
                      <span className="sr-only"> {COUNT_HINT[f]}</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="rail-spacer" />

      <button
        type="button"
        className="seal"
        data-valid={valid ? 'true' : 'false'}
        aria-current={view === 'architecture' ? 'page' : undefined}
        onClick={() => onView('architecture')}
        data-testid={`${idPrefix}-audit-seal`}
        aria-label={collapsed ? `Cryptographic chain ${receipts ? (valid ? 'VERIFIED' : 'BROKEN') : ''}` : undefined}
      >
        <span className="seal-top">
          <span className="status-dot" data-tone={receipts ? (valid ? 'emerald' : 'crimson') : 'neutral'} aria-hidden="true" />
          <span className="seal-text seal-title">Chain health</span>
          <span className="seal-text seal-state" data-testid={`${idPrefix}-seal-state`}>
            {receipts ? (valid ? 'VERIFIED' : 'BROKEN') : 'CHECKING'}
          </span>
        </span>
        <span className="seal-text seal-head mono" data-testid={`${idPrefix}-seal-head`}>
          {receipts ? `${receipts.count} links · ${receipts.head_hash.slice(0, 10)}` : 'genesis 0x00'}
        </span>
        <span className="seal-text seal-alg">
          <IconShield size={13} /> {signingAlg} signing · SHA-256
        </span>
      </button>
    </div>
  );
}

export function NavDrawer(props: Omit<RailProps, 'collapsed' | 'onToggleCollapse' | 'idPrefix'> & { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { open, onOpenChange, ...rail } = props;
  return (
    <Dialog.Root open={open} onOpenChange={(o) => onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="navdrawer" data-testid="nav-drawer">
          <Dialog.Title className="sr-only">Control plane navigation</Dialog.Title>
          <div className="navdrawer-close">
            <Dialog.Close className="btn btn-quiet btn-icon" aria-label="Close navigation" data-testid="nav-close">
              <IconClose />
            </Dialog.Close>
          </div>
          <RailContent
            {...rail}
            idPrefix="drawer"
            onView={(v) => {
              rail.onView(v);
              onOpenChange(false);
            }}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------ */
/* Command bar                                                          */
/* ------------------------------------------------------------------ */

export interface CommandBarProps {
  filter: string;
  onFilter: (q: string) => void;
  filterRef: RefObject<HTMLInputElement | null>;
  filterLabel: string;
  filterPlaceholder: string;
  onMenu: () => void;
  onBlockWildcard: () => void;
  onVerify: () => void;
  onExportZip: () => void;
  zipBusy: boolean;
  theme: Theme;
  onTheme: () => void;
  utility: UtilityProps;
}

export function CommandBar(p: CommandBarProps) {
  return (
    <header className="cmdbar" data-testid="command-bar">
      <button type="button" className="btn btn-quiet btn-icon cmd-menu" onClick={p.onMenu} aria-label="Open navigation" data-testid="nav-menu">
        <IconMenu />
      </button>
      <label className="filter" htmlFor="vault-filter">
        <IconSearch className="filter-glyph" />
        <span className="sr-only">{p.filterLabel}</span>
        <input
          id="vault-filter"
          ref={p.filterRef}
          type="search"
          value={p.filter}
          onInput={(e) => p.onFilter(e.currentTarget.value)}
          onChange={() => undefined}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              p.onFilter('');
              e.currentTarget.blur();
            }
          }}
          placeholder={p.filterPlaceholder}
          autoComplete="off"
          spellCheck={false}
          aria-keyshortcuts="/"
          data-testid="vault-filter"
        />
        <kbd aria-hidden="true">/</kbd>
      </label>
      <span className="cmd-spacer" />
      <div className="cmd-actions">
        <button type="button" className="btn btn-primary" onClick={p.onBlockWildcard} data-testid="cta-block-wildcard">
          <span className="cta-long">
            Block Wildcard <code className="cta-code">*:*</code>
            <IconArrow size={14} className="cta-arrow" />
            <span className="sr-only">-&gt;</span> Scope 1h JIT
          </span>
          <span className="cta-short">
            Block <code className="cta-code">*:*</code>
          </span>
        </button>
        <button type="button" className="btn cmd-desktop-only" onClick={p.onVerify} data-testid="verify-chain">
          <IconShield />
          <span className="cmd-label-wide">Verify Chain</span>
        </button>
        <button type="button" className="btn cmd-desktop-only" onClick={p.onExportZip} disabled={p.zipBusy} data-testid="export-zip">
          <IconArchive />
          <span className="cmd-label-wide">Export Signed ZIP</span>
        </button>
        <UtilityMenu {...p.utility} />
        <button
          type="button"
          className="btn btn-quiet btn-icon"
          onClick={p.onTheme}
          aria-label={p.theme === 'dark' ? 'Switch to day mode' : 'Switch to night mode'}
          aria-pressed={p.theme === 'dark'}
          data-testid="theme-toggle"
        >
          {p.theme === 'dark' ? <IconSun /> : <IconMoon />}
        </button>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Utility popover                                                      */
/* ------------------------------------------------------------------ */

export interface UtilityProps {
  onReset: () => void;
  onExportState: () => void;
  onImportState: () => void;
  onEvalStatus: () => void;
  onWalkthrough: () => void;
  onVerify: () => void;
  onExportZip: () => void;
  receipts: ReceiptsVerifyResponse | null;
  signingAlg: string;
  evalLine: string;
  storage: string;
  resetBusy: boolean;
}

const HUB_URL = 'https://mikedominic-portfolio-26.netlify.app';

export function UtilityMenu(u: UtilityProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const btn = triggerRef.current;
    const pop = popupRef.current;
    if (!btn || !pop) return;
    const tr = btn.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    if (pr.width < 1 || pr.height < 1) return;
    const dx = Math.round(tr.left + tr.width / 2 - (pr.left + pr.width));
    const dy = Math.round(tr.top + tr.height / 2 - pr.top);
    const sx = Math.max(0.16, tr.width / pr.width);
    const sy = Math.max(0.14, tr.height / pr.height);
    pop.style.setProperty('--lg-dx', `${dx}px`);
    pop.style.setProperty('--lg-dy', `${dy}px`);
    pop.style.setProperty('--lg-sx', sx.toFixed(3));
    pop.style.setProperty('--lg-sy', sy.toFixed(3));
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const receiptSummary = u.receipts
    ? u.receipts.valid
      ? `${u.receipts.count}/${u.receipts.count} ${u.signingAlg}`
      : `BROKEN · ${u.receipts.count}`
    : 'checking';

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        ref={triggerRef}
        className="btn btn-quiet btn-icon lg-trigger"
        aria-label="Utilities"
        data-glass-morphing={open ? 'true' : undefined}
        data-testid="utility-trigger"
      >
        <span className="lg-trigger-face">
          <IconMore />
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="lg-positioner" side="bottom" align="end" sideOffset={6} collisionPadding={12}>
          <Popover.Popup ref={popupRef} className="popover glass lg-popover" data-testid="utility-menu">
            <Popover.Title className="sr-only">Utilities</Popover.Title>
            <div className="lg-popover-content">
              <dl className="menu-status">
                <dt>Engine</dt>
                <dd>seed 20261207</dd>
                <dt>Receipts</dt>
                <dd>{receiptSummary}</dd>
                <dt>Golden evals</dt>
                <dd>{u.evalLine}</dd>
                <dt>Storage</dt>
                <dd>{u.storage}</dd>
              </dl>
              <div className="menu-sep" />
              <button type="button" className="menu-item menu-only-mobile" onClick={run(u.onVerify)} data-testid="menu-verify-chain">
                Verify Chain
              </button>
              <button type="button" className="menu-item menu-only-mobile" onClick={run(u.onExportZip)} data-testid="menu-export-zip">
                Export Signed ZIP
              </button>
              <button type="button" className="menu-item" onClick={run(u.onReset)} disabled={u.resetBusy} data-testid="reset-demo">
                Reset Demo
              </button>
              <button type="button" className="menu-item" onClick={run(u.onExportState)} data-testid="export-state">
                Export State (.json)
              </button>
              <button type="button" className="menu-item" onClick={run(u.onImportState)} data-testid="import-state">
                Import State (.json)
              </button>
              <div className="menu-sep" />
              <button type="button" className="menu-item" onClick={run(u.onEvalStatus)} data-testid="open-evals">
                Eval Status
              </button>
              <button type="button" className="menu-item" onClick={run(u.onWalkthrough)} data-testid="open-walkthrough">
                Guided Walkthrough
              </button>
              <div className="menu-sep" />
              <a
                className="menu-item menu-hub-link"
                href={HUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-hub-link="true"
                onClick={() => setOpen(false)}
              >
                ← Portfolio Hub (6 Systems)
              </a>
              <a
                className="menu-item menu-hub-link"
                href="https://github.com/MikeDominic92/agentic-iam-grc-control-plane"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
              >
                GitHub Repository ↗
              </a>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
