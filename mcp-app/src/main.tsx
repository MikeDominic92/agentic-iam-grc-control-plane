import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  FolderGlyph, IconChain, IconScope, SealGlyph, VaultEmblem,
} from '../../frontend/src/components/Glyphs';
import type { JitDecideBody } from '../../frontend/src/api/types';
import {
  decide, evaluate, openWorkspace, PROFILES, verify, views,
  type Evaluation, type PolicyInput, type View, type Workspace,
} from './workspace';
import { app, call, message, startHost, type Session } from './host';
import { Policy } from './Policy';
import { Blast } from './Blast';
import { JitDesk, Chain } from './Ledger';
import './theme.css';
import './style.css';

const labels = { policy: 'Policy', blast: 'Blast', jit: 'JIT', chain: 'Chain' };
const icons = {
  policy: <FolderGlyph kind="evaluator" />, blast: <IconScope />,
  jit: <FolderGlyph kind="jit" />, chain: <IconChain />,
};

function Navigation({ state, busy, select, changeProfile }: {
  state: Workspace; busy: boolean; select: (view: View) => void; changeProfile: (profile: string) => void;
}) {
  const { chain, blast_radius: radius } = state;
  const counts = {
    policy: state.evaluation.guardrails.length,
    blast: radius.simulated ? radius.simulation.afterTargets : radius.simulation.beforeTargets,
    jit: state.jit_requests.filter(r => r.status === 'pending').length, chain: chain.count,
  };
  return <header>
    <h1 aria-label="AegisJIT"><VaultEmblem size={20} /><span>AegisJIT</span></h1>
    <select className="profile" aria-label="Workspace profile" value={state.profile} disabled={busy}
      title={PROFILES.find(p => p.id === state.profile)?.label}
      onChange={e => changeProfile(e.target.value)}>
      {PROFILES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
    </select>
    <nav aria-label="Workspace views">
      <div className="segments">
        {views.map(view => <button key={view} aria-current={state.view === view ? 'page' : undefined}
          onClick={() => select(view)}>
          {icons[view]}{labels[view]}<span aria-hidden="true">{counts[view]}</span>
        </button>)}
      </div>
    </nav>
    <div className="rail-seal">
      <strong className={chain.valid ? 'good' : 'bad'}>
        <SealGlyph ok={chain.valid} />{chain.valid ? 'VERIFIED' : 'INVALID'}
      </strong>
      <span>SHA-256 · {chain.count} links</span>
      <code>{chain.head_hash}</code>
    </div>
  </header>;
}

function Conversation({ state, session, run, busy }: {
  state: Workspace; session: Session; run: (fn: () => Promise<string>) => void; busy: boolean;
}) {
  const { capabilities, surface } = session;
  if (!capabilities.message && !capabilities.updateModelContext) return null;
  const { evaluation, chain } = state;
  const summary = [evaluation.input.principal_id, evaluation.verdict, evaluation.rule, evaluation.headline].filter(Boolean).join(' · ');
  async function attach() {
    const payload = {
      _meta: { 'com.google.antigravity/ui': { label: 'AegisJIT verdict' } },
      content: [{ type: 'text' as const, text: `${summary}\nSHA-256 head ${chain.head_hash} (${chain.count} links).` }],
      structuredContent: {
        verdict: evaluation.verdict, guardrails: evaluation.guardrails, provenance: evaluation.provenance,
        request: evaluation.input, head_hash: chain.head_hash, valid: chain.valid,
        principal_id: evaluation.input.principal_id,
        blast: { principal_id: state.blast_radius.principal_id, ...state.blast_radius.simulation },
      },
    };
    await app.updateModelContext(payload);
    return 'Proof attached to the next message.';
  }
  async function send() {
    const fix = evaluation.synthesis?.diff.map(line => line.sign + ' ' + line.text).join('\n');
    const result = await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: `Please review this AegisJIT verdict and propose a 1h scope for human approval.\n${summary}\n${fix ?? evaluation.input.action}` }],
    });
    if (result.isError) throw new Error('The host declined the message.');
    return 'Sent to chat.';
  }
  return <footer>
    {capabilities.updateModelContext && <button disabled={busy} onClick={() => run(attach)}>
      Attach proof{surface === 'aux_pane' && <span> to next message</span>}
    </button>}
    {capabilities.message && <button disabled={busy} onClick={() => run(send)}>
      <span className="short">Send fix to chat</span>
      {surface === 'aux_pane' && <span className="long">Ask agent to apply 1h scope</span>}
    </button>}
  </footer>;
}

function Widget({ initial, session }: { initial: Workspace; session: Session }) {
  const [state, setState] = useState(initial);
  const [original, setOriginal] = useState<Evaluation | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const remote = !!session.capabilities.serverTools;
  const writable = remote || session.standalone;
  const patch = (change: Partial<Workspace>) => setState(prev => ({ ...prev, ...change }));

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try { setNotice(await action()); }
    catch (error) { setNotice(message(error)); }
    finally { setBusy(false); }
  }

  function edit(input: PolicyInput, undo: Evaluation | null = null) {
    setOriginal(undo);
    setNotice('');
    const current = ++revision.current;
    patch({ evaluation: evaluate(input) });
    if (remote) {
      call<Evaluation>('app_evaluate_workbench', { ...input }).then(evaluation => {
        if (revision.current === current) patch({ evaluation });
      }).catch(error => {
        if (revision.current === current) setNotice(`Local evaluation only. ${message(error)}`);
      });
    }
  }

  function changeProfile(profile: string) {
    run(async () => {
      const next = remote ? await call<Workspace>('app_switch_profile', { profile }) : openWorkspace({ profile });
      revision.current++;
      setOriginal(null);
      setState(prev => ({
        ...next, view: prev.view,
        ...(!writable && { chain: prev.chain, jit_requests: prev.jit_requests }),
      }));
      return '';
    });
  }

  function decideRequest(request: JitDecideBody) {
    run(async () => {
      const args = { ...request, profile_id: state.profile };
      const result = remote ? await call<ReturnType<typeof decide>>('app_decide_jit', args) : decide(args);
      patch({ jit_requests: result.jit_requests, chain: result.chain });
      return `${request.request_id} ${result.status} by ${result.request.decided_by}. Receipt #${result.receipt.seq}.`;
    });
  }

  function recompute() {
    run(async () => {
      const chain = remote ? await call<Workspace['chain']>('app_verify_chain') : verify();
      patch({ chain });
      return chain.valid ? `Verified all ${chain.count} links from genesis.` : 'The receipt chain failed verification.';
    });
  }

  return <div className="frame">
    <Navigation state={state} busy={busy} changeProfile={changeProfile}
      select={view => { patch({ view }); setNotice(''); }} />
    <div className="workspace">
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')}>Dismiss</button></div>}
      <main key={state.view} aria-label={labels[state.view]}>
        {state.view === 'policy' && <Policy result={state.evaluation} original={original} edit={edit} />}
        {state.view === 'blast' && <Blast graph={state.blast_radius} change={blast_radius => patch({ blast_radius })} />}
        {state.view === 'jit' && <JitDesk key={state.profile} state={state} busy={busy} writable={writable} decide={decideRequest} />}
        {state.view === 'chain' && <Chain chain={state.chain} busy={busy} writable={writable} recompute={recompute} />}
      </main>
      <Conversation state={state} session={session} run={run} busy={busy} />
    </div>
  </div>;
}

const root = createRoot(document.getElementById('root')!);
let session: Session | undefined;
let launch: Workspace | undefined;
let status = '';
let serial = 0;
function render() {
  if (!session) return;
  const { surface, maxHeight, maxWidth } = session;
  root.render(<div className="mcp-app" data-surface={surface} style={{ maxWidth, maxHeight }}>
    {status && <div className="notice" role="status">{status}</div>}
    {launch ? <Widget initial={launch} session={session} key={serial} /> :
      !status && <p role="status">Opening AegisJIT…</p>}
  </div>);
}

void startHost({
  session: next => {
    if (session?.standalone && !next.standalone) launch = undefined;
    session = next;
    render();
  },
  launch: state => { launch = state; serial++; status = ''; render(); },
  status: text => { status = text; render(); },
  teardown: () => root.unmount(),
});
