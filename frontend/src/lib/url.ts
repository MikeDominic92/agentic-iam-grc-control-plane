export const FOLDERS = ['entitlements', 'jit', 'evaluator', 'connectors', 'crosswalk'] as const;
export const VIEWS = [...FOLDERS, 'architecture'] as const;
export type FolderId = (typeof FOLDERS)[number];
export type ViewId = (typeof VIEWS)[number];
export type Theme = 'light' | 'dark';

export const FOLDER_LABEL: Record<ViewId, string> = {
  entitlements: 'Access Risk Ledger',
  jit: 'JIT Approval Desk',
  evaluator: 'Policy and SoD Evaluator',
  connectors: 'Connector Drift',
  crosswalk: 'OSCAL Evidence Packs',
  architecture: 'Architecture and Audit Proof',
};

export function readParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

export function initialView(): ViewId {
  const t = readParam('tab') ?? readParam('folder');
  return (VIEWS as readonly string[]).includes(t ?? '') ? (t as ViewId) : 'entitlements';
}

export function initialTheme(): Theme {
  const q = readParam('theme') ?? readParam('mode');
  if (q === 'light' || q === 'dark') return q;
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

/** Merge query params into the current URL without adding history entries. */
export function writeParams(updates: Record<string, string | null>): void {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(updates)) {
    if (v === null) url.searchParams.delete(k);
    else url.searchParams.set(k, v);
  }
  if (updates.theme !== undefined) url.searchParams.delete('mode');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}
