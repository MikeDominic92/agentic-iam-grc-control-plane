import type { MouseEvent } from 'react';

export function consoleRoute(): boolean {
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  return pathname.replace(/\/+$/, '') === '/console'
    || (pathname === '/' && ['profile', 'tab', 'folder'].some((key) => params.has(key)));
}

export function navigate(path: string) {
  const url = new URL(path, window.location.href);
  const theme = document.documentElement.dataset.theme;
  if (theme && !url.searchParams.has('theme')) url.searchParams.set('theme', theme);
  window.history.pushState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

/** Keep native link behavior for new tabs, downloads and modified clicks. */
export function followRoute(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.currentTarget;
  if (link.origin !== window.location.origin || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
  event.preventDefault();
  navigate(link.href);
}
