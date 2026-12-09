/* Bespoke vault glyphs: hand-drawn 16 to 28px strokes, no icon library. */
import type { ReactNode, SVGProps } from 'react';

type GlyphProps = { size?: number; className?: string } & Omit<SVGProps<SVGSVGElement>, 'width' | 'height'>;

function Svg({ size = 16, className, children, ...rest }: GlyphProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Vault emblem: a chamfered door with a keyed bolt, drawn in the accent ink. */
export function VaultEmblem({ size = 26 }: { size?: number }) {
  return (
    <svg className="emblem" width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <path d="M6 2.5h16l3.5 3.5v16L22 25.5H6L2.5 22V6Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="14" cy="14" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M14 8.4v2.2M14 17.4v2.2M8.4 14h2.2M17.4 14h2.2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="12.6" y="12.6" width="2.8" height="2.8" fill="currentColor" />
      <path d="M6 7v14" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export type FolderKind = 'entitlements' | 'jit' | 'evaluator' | 'connectors' | 'crosswalk';

export function FolderGlyph({ kind, size = 16 }: { kind: FolderKind; size?: number }) {
  return (
    <Svg size={size} className="folder-glyph">
      {kind === 'entitlements' && (
        <>
          <path d="M2 3.5h12M2 8h12M2 12.5h12" />
          <path d="M5 2v13" />
        </>
      )}
      {kind === 'jit' && (
        <>
          <circle cx="5" cy="8" r="2.6" />
          <path d="M7.6 8H14M11.5 8v2.6M13.6 8v2" />
        </>
      )}
      {kind === 'evaluator' && (
        <>
          <path d="M5 2.5H3v11h2M11 2.5h2v11h-2" />
          <path d="M6.2 8.2l1.4 1.4 2.4-3" />
        </>
      )}
      {kind === 'connectors' && (
        <>
          <path d="M1.5 9.5c2-4 3.5-4 5.5 0s3.5 4 5.5 0" />
          <path d="M14.5 3v3h-3" />
        </>
      )}
      {kind === 'crosswalk' && (
        <>
          <path d="M3.5 2h9v12h-9Z" />
          <path d="M5.5 5h5M5.5 7.5h5" />
          <circle cx="10" cy="11" r="1.4" />
        </>
      )}
    </Svg>
  );
}

export function SealGlyph({ ok, size = 22 }: { ok: boolean; size?: number }) {
  return (
    <svg className="seal-glyph" width={size} height={size} viewBox="0 0 22 22" aria-hidden="true" focusable="false">
      <path d="M11 1.8l2.2 1.7 2.8-.3 1.1 2.6 2.6 1.1-.3 2.8 1.7 2.2-1.7 2.2.3 2.8-2.6 1.1-1.1 2.6-2.8-.3L11 20.2l-2.2-1.7-2.8.3-1.1-2.6-2.6-1.1.3-2.8L.9 11l1.7-2.2-.3-2.8 2.6-1.1L6 2.3l2.8.3Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
      {ok ? <path d="M7 11.2l2.6 2.6L15 8.4" fill="none" stroke="currentColor" strokeWidth="1.8" /> : <path d="M7.8 7.8l6.4 6.4M14.2 7.8l-6.4 6.4" fill="none" stroke="currentColor" strokeWidth="1.8" />}
    </svg>
  );
}

export const IconSearch = (p: GlyphProps) => (
  <Svg {...p}>
    <circle cx="7" cy="7" r="4.5" />
    <path d="M10.4 10.4L14 14" />
  </Svg>
);

export const IconMenu = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M2 4h12M2 8h12M2 12h12" />
  </Svg>
);

export const IconMore = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M3 8h.01M8 8h.01M13 8h.01" strokeWidth={2.6} strokeLinecap="round" />
  </Svg>
);

export const IconClose = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
  </Svg>
);

export const IconSun = (p: GlyphProps) => (
  <Svg {...p}>
    <circle cx="8" cy="8" r="3" />
    <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3" />
  </Svg>
);

export const IconMoon = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M13.5 9.8A5.8 5.8 0 016.2 2.5a5.8 5.8 0 107.3 7.3Z" />
  </Svg>
);

export const IconRailCollapse = (p: GlyphProps & { collapsed?: boolean }) => {
  const { collapsed, ...rest } = p;
  return (
    <Svg {...rest}>
      <path d="M2.5 2.5h11v11h-11Z" />
      <path d="M6 2.5v11" />
      {collapsed ? <path d="M8.6 6.2L10.4 8l-1.8 1.8" /> : <path d="M10.4 6.2L8.6 8l1.8 1.8" />}
    </Svg>
  );
};

export const IconShield = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M8 1.5l5.5 2v4.2c0 3.3-2.3 5.8-5.5 6.8-3.2-1-5.5-3.5-5.5-6.8V3.5Z" />
    <path d="M5.6 8.1l1.7 1.7 3.2-3.4" />
  </Svg>
);

export const IconArchive = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M2 3h12v3H2ZM3 6v7.5h10V6" />
    <path d="M6.5 8.5h3" />
  </Svg>
);

export const IconBlock = (p: GlyphProps) => (
  <Svg {...p}>
    <circle cx="8" cy="8" r="5.8" />
    <path d="M3.9 12.1l8.2-8.2" />
  </Svg>
);
