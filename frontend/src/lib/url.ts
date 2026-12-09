export const TABS = ['entitlements', 'jit', 'connectors', 'crosswalk', 'architecture'] as const;
export type TabId = (typeof TABS)[number];
export type Theme = 'light' | 'dark';

export function readParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

export function initialTab(): TabId {
  const t = readParam('tab');
  return (TABS as readonly string[]).includes(t ?? '') ? (t as TabId) : 'entitlements';
}

export function initialTheme(): Theme {
  const attr = document.documentElement.getAttribute('data-theme');
  const q = readParam('theme') ?? readParam('mode');
  if (q === 'light' || q === 'dark') return q;
  return attr === 'dark' ? 'dark' : 'light';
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
