import { useState, type RefObject } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Dialog } from '@base-ui/react/dialog';
import type { Profile, ReceiptsVerifyResponse } from '../api/types';
import { FOLDERS, FOLDER_LABEL, type FolderId, type Theme, type ViewId } from '../lib/url';
import {
  FolderGlyph,
  IconArchive,
  IconClose,
  IconMenu,
  IconMoon,
  IconMore,
  IconRailCollapse,
  IconSearch,
  IconShield,
  IconSun,
  SealGlyph,
  VaultEmblem,
} from './Glyphs';

/* ------------------------------------------------------------------ */
/* Folder rail                                                          */
/* ------------------------------------------------------------------ */

export interface RailProps {
  view: ViewId;
  onView: (v: ViewId) => void;
  profiles: Profile[];
  profileId: string;
  onProfile: (id: string) => void;
  receipts: ReceiptsVerifyResponse | null;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  idPrefix: string;
}

export function RailContent({ view, onView, profiles, profileId, onProfile, receipts, collapsed, onToggleCollapse, idPrefix }: RailProps) {
  const valid = receipts?.valid ?? true;
  return (
    <div className="rail-inner">
      <div className="rail-head">
        <VaultEmblem />
        <span className="rail-title">AegisJIT</span>
        {onToggleCollapse && (
          <button
            type="button"
            className="btn btn-quiet btn-icon rail-toggle"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand folder rail' : 'Collapse folder rail'}
            aria-expanded={!collapsed}
            data-testid="rail-toggle"
          >
            <IconRailCollapse collapsed={collapsed} />
          </button>
        )}
      </div>

      <label className="workspace" htmlFor={`${idPrefix}-profile`}>
        <span className="workspace-label">Workspace profile</span>
        <select
          id={`${idPrefix}-profile`}
          className="select"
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
      </label>

      <nav aria-label="Vault folders">
        <ul className="folders">
          {FOLDERS.map((f: FolderId) => (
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
              </button>
            </li>
          ))}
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
        aria-label={collapsed ? `Audit Receipts ${receipts ? (valid ? 'VERIFIED' : 'BROKEN') : ''}` : undefined}
      >
        <SealGlyph ok={valid} />
        <span className="seal-text seal-title">Audit Receipts</span>
        <span className="seal-text seal-state" data-testid={`${idPrefix}-seal-state`}>
          {receipts ? (valid ? 'VERIFIED' : 'BROKEN') : 'CHECKING'}
        </span>
        <span className="seal-text seal-head mono" data-testid={`${idPrefix}-seal-head`}>
          {receipts ? `${receipts.count} links · ${receipts.head_hash.slice(0, 10)}` : 'genesis 0x00'}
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
          <Dialog.Title className="sr-only">Vault navigation</Dialog.Title>
          <div className="row" style={{ justifyContent: 'flex-end', padding: '8px 8px 0' }}>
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
    <header className="cmdbar glass" data-testid="command-bar">
      <button type="button" className="btn btn-quiet btn-icon cmd-menu" onClick={p.onMenu} aria-label="Open folders" data-testid="nav-menu">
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
          placeholder="Filter"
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
          <span className="cta-long">Block Wildcard *:* -&gt; Scope 1h JIT</span>
          <span className="cta-short">Block *:*</span>
        </button>
        <button type="button" className="btn cmd-desktop-only" onClick={p.onVerify} data-testid="verify-chain">
          <IconShield />
          <span className="cmd-label-wide">Verify Chain</span>
          <span className="sr-only">Verify Chain</span>
        </button>
        <button type="button" className="btn cmd-desktop-only" onClick={p.onExportZip} disabled={p.zipBusy} data-testid="export-zip">
          <IconArchive />
          <span className="cmd-label-wide">Export Signed ZIP</span>
          <span className="sr-only">Export Signed ZIP</span>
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
  evalLine: string;
  storage: string;
  resetBusy: boolean;
}

export function UtilityMenu(u: UtilityProps) {
  const [open, setOpen] = useState(false);
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="btn btn-quiet btn-icon" aria-label="Utilities" data-testid="utility-trigger">
        <IconMore />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={8}>
          <Popover.Popup className="popover glass" data-testid="utility-menu">
            <Popover.Title className="sr-only">Utilities</Popover.Title>
            <dl className="menu-status">
              <dt>Engine</dt>
              <dd>browser, seed 20261207</dd>
              <dt>Receipts</dt>
              <dd>{u.receipts ? `${u.receipts.valid ? 'VERIFIED' : 'BROKEN'} · ${u.receipts.count}` : 'checking'}</dd>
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
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
