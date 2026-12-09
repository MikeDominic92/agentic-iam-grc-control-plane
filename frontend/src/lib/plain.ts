/**
 * Plain-English translations for technical scopes. The exact technical string
 * stays on screen; this sentence sits beside it for non-technical readers.
 */
export function plainScope(scope: string | null | undefined): string | null {
  if (!scope) return null;
  const s = scope.trim();
  if (s === '*' || s === '*:*' || s === 'Action:*' || s === 'Resource:*') {
    return 'Full admin keys to everything (blocked automatically)';
  }
  const m = /^([a-z0-9-]+):\*$/i.exec(s);
  if (m) return `Every action in ${m[1]} with no limits (blocked automatically)`;
  if (s.includes('*')) return 'Open ended access with no limits (blocked automatically)';
  return null;
}
