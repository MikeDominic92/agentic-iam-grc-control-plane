/* Bespoke control plane glyphs: hand-drawn 16 to 28px strokes, no icon library. */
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
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      {children}
    </svg>
  );
}

export function VaultEmblem({ size = 30 }: { size?: number }) {
  return (
    <svg className="emblem" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill="var(--btn-primary-bg, #2563eb)" />
      <g fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M27 16A11 11 0 1 1 16 5m-2.5-2.5L16 5l-2.5 2.5" />
        <path d="M14.25 22H13l1.1-4.2a4 4 0 1 1 3.8 0L19 22h-1.25" />
      </g>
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

export const IconHuman = (p: GlyphProps) => (
  <Svg {...p}>
    <circle cx="8" cy="5.4" r="2.6" />
    <path d="M3 13.8c.6-2.6 2.6-4 5-4s4.4 1.4 5 4" />
  </Svg>
);

export const IconAgent = (p: GlyphProps) => (
  <Svg {...p}>
    <rect x="2.8" y="4.8" width="10.4" height="8.4" rx="2.2" />
    <path d="M8 2.2v2.6M6 8.6v.8M10 8.6v.8M1.2 8.4v1.6M14.8 8.4v1.6" />
  </Svg>
);

export const IconCloud = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M4 12.5a3 3 0 0 1-.6-5.94A4.6 4.6 0 0 1 12.48 7 2.76 2.76 0 0 1 12 12.5Z" />
  </Svg>
);

export const IconPlay = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M4 2.5 13 8l-9 5.5Z" fill="currentColor" strokeWidth="1" />
  </Svg>
);

export const IconSort = ({ dir, ...p }: GlyphProps & { dir: 'ascending' | 'descending' | 'none' }) => (
  <Svg {...p}>
    <path d="M5 6.5L8 3.5l3 3" opacity={dir === 'descending' ? 0.3 : 1} />
    <path d="M5 9.5l3 3 3-3" opacity={dir === 'ascending' ? 0.3 : 1} />
  </Svg>
);

export const IconChevron = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M4.5 6.5L8 10l3.5-3.5" />
  </Svg>
);

export const IconArrow = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M2.5 8h10.5M9.5 4.5L13 8l-3.5 3.5" />
  </Svg>
);

export const IconScope = (p: GlyphProps) => (
  <Svg {...p}>
    <circle cx="7" cy="7" r="4.5" />
    <path d="M10.4 10.4L14 14M5 7h4M7 5v4" />
  </Svg>
);

export const IconChain = (p: GlyphProps) => (
  <Svg {...p}>
    <path d="M6.6 9.4l2.8-2.8" />
    <path d="M7.4 4.6l1.3-1.3a2.6 2.6 0 013.7 3.7l-1.3 1.3M8.6 11.4l-1.3 1.3a2.6 2.6 0 01-3.7-3.7l1.3-1.3" />
  </Svg>
);
