import { useRef, useState } from 'react';
import { IconBlock, IconScope, IconShield } from '../../frontend/src/components/Glyphs';
import { identities, scenarios, scopedInput, type Evaluation, type PolicyInput } from './workspace';

type Props = {
  result: Evaluation;
  original: Evaluation | null;
  edit: (input: PolicyInput, undo?: Evaluation) => void;
};

function Editor({ result, edit }: Pick<Props, 'result' | 'edit'>) {
  const { input, errors } = result;
  const gutter = useRef<HTMLPreElement>(null);
  const who = identities.find(i => i.id === input.principal_id)!;
  const change = (patch: PolicyInput) => edit({ ...input, ...patch });
  const lines = input.policy_text.split('\n').length;
  return <section className="editor">
    <div className="row heading">
      <h2>{input.mode === 'iam' ? 'Identity policy' : 'Cedar policy'}</h2>
      <span className="meta">{who.display_name} · {who.id}</span>
    </div>
    <div className="code-well">
      <pre aria-hidden="true" ref={gutter}>{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre>
      <textarea aria-label={input.mode === 'iam' ? 'IAM JSON' : 'Cedar policy'} value={input.policy_text}
        aria-invalid={!!errors.length} spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off"
        onScroll={e => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
        onChange={e => change({ policy_text: e.target.value })} />
    </div>
    {errors.map((error, index) => <p key={index} className="bad error" role="alert">{error}</p>)}
    <div className="fields">
      <label>Action<input value={input.action} onChange={e => change({ action: e.target.value })} /></label>
      <label>Hours<input type="number" step="1" value={input.duration_hours} onChange={e => change({ duration_hours: Number(e.target.value) })} /></label>
      <label className="wide">Resource<input value={input.resource} onChange={e => change({ resource: e.target.value })} /></label>
    </div>
    <details>
      <summary>Approval and account status</summary>
      <div className="fields peer">
        <label>Approver ID<input value={input.approver_id} onChange={e => change({ approver_id: e.target.value })} /></label>
        <label>Status<select value={input.principal_status}
          onChange={e => change({ principal_status: e.target.value as PolicyInput['principal_status'] })}>
          {['active', 'suspended', 'terminated'].map(status => <option key={status}>{status}</option>)}
        </select></label>
      </div>
    </details>
  </section>;
}

function CopyControls({ synthesis }: { synthesis: NonNullable<Evaluation['synthesis']> }) {
  const [outcome, setOutcome] = useState('');
  const [manual, setManual] = useState('');
  async function copy(format: 'Terraform' | 'CLI') {
    const text = format === 'Terraform' ? synthesis.terraform : synthesis.cli;
    try {
      await navigator.clipboard.writeText(text);
      setManual('');
      setOutcome(`${format} copied.`);
    } catch {
      setManual(text);
      setOutcome('Clipboard unavailable. Select and copy the text below.');
    }
  }
  return <>
    <div className="row copy">
      <button onClick={() => copy('Terraform')}>Copy Terraform</button>
      <button onClick={() => copy('CLI')}>Copy CLI</button>
    </div>
    <span role="status" className="meta">{outcome}</span>
    {manual && <textarea aria-label="Copy policy export" rows={5} readOnly value={manual} onFocus={e => e.target.select()} />}
  </>;
}

export function Policy({ result, original, edit }: Props) {
  const { input, verdict, guardrails, provenance } = result;
  const proposal = original ?? result;
  const synthesis = proposal.synthesis;
  const allowed = verdict === 'ALLOW';
  const source = provenance && ('sid' in provenance ? `${provenance.sid} · ${provenance.field} = ${provenance.pattern}`
    : 'effect' in provenance ? `Statement ${provenance.index + 1} · ${provenance.effect}` : provenance.title);
  function preset(mode: PolicyInput['mode'], scenario: string) {
    edit({ mode, scenario, principal_id: input.principal_id });
  }
  return <>
    <div className="toolbar">
      <div className="segments" role="group" aria-label="Policy language">
        <button aria-pressed={input.mode === 'iam'} onClick={() => preset('iam', input.scenario)}>AWS IAM JSON</button>
        <button aria-pressed={input.mode === 'cedar'} onClick={() => preset('cedar', input.scenario)}>Cedar</button>
      </div>
      <label>Scenario<select value={input.scenario} onChange={e => preset(input.mode, e.target.value)}>
        {scenarios.map(p => <option key={p.id} value={p.id}>
          {p.id === 'agent-wildcard' ? 'Wildcard grant (*:*)' : p.label}
        </option>)}
      </select></label>
    </div>
    <div className="split policy">
      <Editor result={result} edit={edit} />
      <section className="analysis">
        <div aria-live="polite" className={`verdict ${allowed ? 'pass' : verdict === 'INDETERMINATE' ? 'warn' : 'fail'}`}>
          <div className="row">
            <h2>{allowed ? <IconShield size={20} /> : <IconBlock size={20} />}{verdict}</h2>
            <code>{guardrails.map(g => g.rule).join(' · ')}</code>
          </div>
          {guardrails.length ? guardrails.map(g => <p key={g.rule}>{g.detail}</p>) : <p>{result.headline}</p>}
          {source && <code>{source}</code>}
        </div>
        {synthesis && <div className="proposal">
          <h2><IconScope size={18} />{input.mode === 'iam' ? '1h scoped policy' : '1h scoped request'}</h2>
          <div className="diff">
            {synthesis.diff.map((line, i) => <code key={i} className={line.sign === '+' ? 'add' : 'remove'}>
              <span>{line.sign}</span>{line.text}
            </code>)}
          </div>
          <div className="actions">
            <button className="primary" aria-pressed={!!original} disabled={!original && !!result.errors.length}
              onClick={() => original ? edit(original.input) : edit(scopedInput(result), result)}>
              {original ? 'Restore original policy' : 'Apply 1h scoped policy'}
            </button>
            <CopyControls key={JSON.stringify(proposal.input)} synthesis={synthesis} />
            {input.mode === 'cedar' ?
              <span className="meta">Terraform and CLI export the matching AWS billing read.</span> :
              original && <span className="meta">The preview limits session hours. Exports use the UTC window above.</span>}
          </div>
        </div>}
        <details open={!synthesis}>
          <summary>Evaluation trace · {result.trace.length} steps</summary>
          <ol className="trace">{result.trace.map((step, i) => <li key={i}>
            {'note' in step ? step.note : <><strong>{step.effect}</strong> · {step.reason}</>}
          </li>)}</ol>
        </details>
      </section>
    </div>
  </>;
}
