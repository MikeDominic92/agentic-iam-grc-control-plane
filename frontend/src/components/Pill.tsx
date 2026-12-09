import type { ReactNode } from 'react';

export type Tone = 'pass' | 'warn' | 'block' | 'accent' | 'neutral' | 'outline';

export function Pill({ tone = 'neutral', mono = false, children, testId, title }: { tone?: Tone; mono?: boolean; children: ReactNode; testId?: string; title?: string }) {
  const cls = ['pill', tone === 'neutral' ? '' : `pill-${tone}`, mono ? 'pill-mono' : ''].filter(Boolean).join(' ');
  return (
    <span className={cls} data-testid={testId} title={title}>
      {children}
    </span>
  );
}
