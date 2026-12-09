import { useMemo } from 'react';
import { FileJson, Terminal } from 'lucide-react';
import { buildDiff, cliTerraformScope, evidenceBundle, iamPolicyJson, scopeTokens, type DiffInput } from '../lib/policy';
import { downloadText, fmtTime } from '../lib/format';
import { CopyButton } from './CopyButton';
import { Tag } from './Tag';

const fmtTtl = (min: number) => (min % 60 === 0 ? `${min / 60}h` : min > 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`);

function Line({ sign, children, testId }: { sign: 'del' | 'add' | 'ctx'; children: React.ReactNode; testId?: string }) {
  return (
    <li className={`diff-line diff-${sign}`} data-testid={testId}>
      <span className="sr-only">{sign === 'del' ? 'Removed: ' : sign === 'add' ? 'Added: ' : 'Unchanged: '}</span>
      {children}
    </li>
  );
}

/**
 * Side by side requested vs least-privilege policy diff with copyable artifacts.
 * Used by the entitlement inspector (wildcard grants) and the JIT desk (every request).
 */
export function PolicyDiff({ input, testId = 'policy-diff', title = 'Requested vs least privilege' }: { input: DiffInput; testId?: string; title?: string }) {
  const m = useMemo(() => buildDiff(input), [input]);
  const requested = scopeTokens(input.requestedScope);
  const reqTtl = Math.round(input.requestedMinutes);
  const fileStem = `aegisjit-${input.subjectId}`;

  return (
    <section className="diff" aria-label={title} data-testid={testId}>
      <header className="diff-head">
        <h3 className="diff-title">{title}</h3>
        <div className="diff-cites" data-testid={`${testId}-citations`}>
          {m.citations.map((c) => (
            <span key={c.rule} className="cite" title={c.title}>
              <span className="cite-rule mono">{c.rule}</span>
              {c.refs.map((r) => (
                <span key={r} className="cite-ref mono">
                  {r}
                </span>
              ))}
            </span>
          ))}
        </div>
      </header>

      <div className="diff-grid">
        <div className="diff-col">
          <div className="diff-col-head">
            <span>Requested</span>
            {m.removed.length > 0 && <Tag tone="block">{m.removed.length} removed</Tag>}
          </div>
          <ul className="diff-lines" data-testid={`${testId}-removed`}>
            {requested.map((t) =>
              m.kept.includes(t) ? (
                <Line key={t} sign="ctx">
                  {t}
                </Line>
              ) : (
                <Line key={t} sign="del">
                  {t}
                </Line>
              ),
            )}
            <Line sign={m.resourceChanged ? 'del' : 'ctx'}>resource {input.resource}</Line>
            <Line sign={m.ttlChanged ? 'del' : 'ctx'}>ttl {reqTtl > 0 ? fmtTtl(reqTtl) : 'unbounded'}</Line>
          </ul>
        </div>
        <div className="diff-col">
          <div className="diff-col-head">
            <span>Least privilege</span>
            <Tag tone="pass">{fmtTtl(m.ttlMinutes)} bounded</Tag>
          </div>
          <ul className="diff-lines" data-testid={`${testId}-added`}>
            {m.kept.map((t) => (
              <Line key={t} sign="ctx">
                {t}
              </Line>
            ))}
            {m.added.map((t) => (
              <Line key={t} sign="add">
                {t}
              </Line>
            ))}
            <Line sign={m.resourceChanged ? 'add' : 'ctx'}>resource {m.resource}</Line>
            <Line sign={m.ttlChanged ? 'add' : 'ctx'}>
              ttl {fmtTtl(m.ttlMinutes)} · expires {fmtTime(m.expiresAt)}
            </Line>
          </ul>
        </div>
      </div>

      <div className="diff-actions">
        <CopyButton getText={() => iamPolicyJson(input, m)} testId={`${testId}-copy-iam`} icon={<FileJson size={15} aria-hidden="true" />}>
          Copy Least-Privilege IAM JSON
        </CopyButton>
        <CopyButton getText={() => cliTerraformScope(input, m)} testId={`${testId}-copy-cli`} icon={<Terminal size={15} aria-hidden="true" />}>
          Copy AWS CLI / Terraform Scope
        </CopyButton>
        <button
          type="button"
          className="btn btn-sm"
          data-testid={`${testId}-export`}
          onClick={() => {
            const b = evidenceBundle(input, m);
            downloadText(`${fileStem}-evidence.json`, b.json, 'application/json');
          }}
        >
          <FileJson size={15} aria-hidden="true" />
          Export Evidence Bundle JSON
        </button>
      </div>
    </section>
  );
}
