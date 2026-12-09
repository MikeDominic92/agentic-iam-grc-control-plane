import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Permission denied or insecure context: fall through to the textarea path. */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Copies `getText()` to the clipboard and confirms inline. Mirrors the payload on `data-copied` for audits. */
export function CopyButton({
  getText,
  children,
  testId,
  icon,
  className = 'btn btn-sm',
}: {
  getText: () => string;
  children: ReactNode;
  testId?: string;
  icon?: ReactNode;
  className?: string;
}) {
  const [state, setState] = useState<'idle' | 'done' | 'fail'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const text = getText();
    e.currentTarget.dataset.copied = text;
    const ok = await writeClipboard(text);
    setState(ok ? 'done' : 'fail');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 1800);
  };

  return (
    <button type="button" className={className} onClick={onClick} data-testid={testId} data-state={state}>
      {state === 'done' ? <Check size={15} aria-hidden="true" /> : (icon ?? <Copy size={15} aria-hidden="true" />)}
      <span>{children}</span>
      <span className="sr-only" role="status" aria-live="polite">
        {state === 'done' ? 'Copied to clipboard' : state === 'fail' ? 'Copy unavailable in this browser' : ''}
      </span>
    </button>
  );
}
