import type { ReactNode } from 'react';

export type Tone = 'pass' | 'warn' | 'block' | 'accent' | 'neutral' | 'outline';

/** 2px square-cornered status tag. Never fully rounded. */
export function Tag({ tone = 'neutral', mono = false, children, testId, title }: { tone?: Tone; mono?: boolean; children: ReactNode; testId?: string; title?: string }) {
  const cls = ['tag', tone === 'neutral' ? '' : `tag-${tone}`, mono ? 'tag-mono' : ''].filter(Boolean).join(' ');
  return (
    <span className={cls} data-testid={testId} title={title}>
      {children}
    </span>
  );
}
