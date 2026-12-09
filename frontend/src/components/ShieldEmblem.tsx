/** Inline emerald shield with a keyhole check, drawn entirely with semantic tokens. */
export function ShieldEmblem({ size = 32, className = 'brand-mark' }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path
        d="M16 2.5 4.5 6.8v8.4c0 7.1 4.8 12.6 11.5 14.3 6.7-1.7 11.5-7.2 11.5-14.3V6.8L16 2.5Z"
        style={{ fill: 'var(--accent-primary)', stroke: 'var(--accent-primary-hover)', strokeWidth: 1 }}
      />
      <path
        d="M16 6.2 8 9.2v6c0 5 3.3 9 8 10.4 4.7-1.4 8-5.4 8-10.4v-6l-8-3Z"
        style={{ fill: 'none', stroke: 'var(--ink-on-accent)', strokeOpacity: 0.35, strokeWidth: 1 }}
      />
      <path
        d="m11.2 16.1 3.3 3.3 6.4-6.6"
        style={{ fill: 'none', stroke: 'var(--ink-on-accent)', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}
      />
    </svg>
  );
}
