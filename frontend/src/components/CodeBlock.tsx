import { useEffect, useRef, useState } from 'react';

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea path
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

/**
 * Code block whose copy action prints a small-caps COPIED proof annotation in the right margin
 * beside the block instead of a floating toast.
 */
export function CodeBlock({ title, text, testId, copyLabel }: { title: string; text: string; testId?: string; copyLabel?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    const ok = await writeClipboard(text);
    setState(ok ? 'copied' : 'failed');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 2400);
  };
  return (
    <div className="codeblock" data-testid={testId}>
      <div className="codeblock-head">
        <span className="codeblock-title">{title}</span>
        <button type="button" className="btn btn-sm" onClick={copy} data-testid={testId ? `${testId}-copy` : undefined}>
          {copyLabel ?? 'Copy'}
          <span className="sr-only"> {title}</span>
        </button>
      </div>
      <pre tabIndex={0} aria-label={title}>
        <code>{text}</code>
      </pre>
      <span className="margin-note" aria-live="polite">
        {state === 'copied' && (
          <span className="copied" data-testid="copied-note">
            Copied
          </span>
        )}
        {state === 'failed' && <span className="copied word-deny">Select</span>}
      </span>
    </div>
  );
}

export function Diff({ lines, testId }: { lines: Array<{ sign: '-' | '+' | ' '; text: string }>; testId?: string }) {
  return (
    <ul className="diff" data-testid={testId} aria-label="Policy delta">
      {lines.map((l, i) => (
        <li key={`${i}-${l.text}`} data-sign={l.sign}>
          <span className="sign" aria-hidden="true">
            {l.sign}
          </span>
          <span>
            <span className="sr-only">{l.sign === '-' ? 'removed ' : l.sign === '+' ? 'added ' : ''}</span>
            {l.text}
          </span>
        </li>
      ))}
    </ul>
  );
}
