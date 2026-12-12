import { useState } from 'react';
import type { JitDecideBody, JitRequest } from '../../frontend/src/api/types';
import { IconChain, SealGlyph } from '../../frontend/src/components/Glyphs';
import { MAX_JIT_HOURS, peers, refusal, type Workspace } from './workspace';

type DeskProps = {
  state: Workspace;
  busy: boolean;
  writable: boolean;
  decide: (args: JitDecideBody) => void;
};

function Review({ request, state, busy, writable, decide }: DeskProps & { request: JitRequest }) {
  const candidates = peers(request);
  const [approver, setApprover] = useState(candidates[0]?.display_name ?? '');
  const [hours, setHours] = useState(1);
  const blocked = refusal(request, state.expired_control);
  const submit = (decision: JitDecideBody['decision']) =>
    decide({ request_id: request.id, decision, approver, approved_hours: hours });

  return <section className="review" id="review" aria-label={`Review ${request.id}`}>
    <div className="row"><h2>{request.requester_name}</h2><code>{request.id}</code></div>
    <p>{request.justification}</p>
    <dl>
      <dt>Access</dt><dd><code>{request.scope}</code></dd>
      <dt>Resource</dt><dd><code>{request.resource}</code></dd>
      <dt>Requested</dt><dd>{request.requested_hours}h · {request.system}</dd>
      <dt>Risk score</dt><dd>{request.risk_score}</dd>
      {request.decided_by && <><dt>Reviewed by</dt><dd>{request.decided_by}</dd></>}
      {request.expires_at && <><dt>Expires</dt><dd>{request.expires_at}</dd></>}
    </dl>
    {blocked && <p className="bad">{blocked}</p>}
    {request.status === 'pending' && (writable ? <>
      <div className="fields">
        <label>Human approver<select value={approver} onChange={e => setApprover(e.target.value)}>
          {candidates.map(i => <option key={i.id}>{i.display_name}</option>)}
        </select></label>
        {!blocked && <label>Hours<select value={hours} onChange={e => setHours(Number(e.target.value))}>
          {Array.from({ length: Math.min(request.requested_hours, MAX_JIT_HOURS) }, (_, i) => <option key={i}>{i + 1}</option>)}
        </select></label>}
      </div>
      <div className="row buttons">
        {!blocked && <button disabled={busy || !approver} className="primary" onClick={() => submit('approve')}>Approve {hours}h</button>}
        <button disabled={busy || !approver} onClick={() => submit('deny')}>Deny</button>
      </div>
    </> : <p>The host has opened this queue for reading only.</p>)}
  </section>;
}

export function JitDesk(props: DeskProps) {
  const { jit_requests: queue, chain } = props.state;
  const pending = queue.filter(r => r.status === 'pending');
  const [selected, setSelected] = useState((pending[0] ?? queue[0]).id);
  const ordered = [...queue.filter(r => r.status !== 'blocked'), ...queue.filter(r => r.status === 'blocked')];
  return <>
    <div className="heading row">
      <h2>JIT approval desk</h2>
      <span className="meta">{pending.length} pending · {chain.count} receipts</span>
    </div>
    <div className="queue">
      {ordered.map(request => <div className="queue-item" key={request.id}>
        <button className="request" aria-expanded={request.id === selected} onClick={() => setSelected(request.id)}>
          <span>{request.requester_name}<code>{request.id} · {request.scope}</code></span>
          <span className={request.status === 'blocked' ? 'bad' : ''}>{request.status}</span>
        </button>
        {request.id === selected && <Review {...props} request={request} />}
      </div>)}
    </div>
  </>;
}

export function Chain({ chain, busy, writable, recompute }: {
  chain: Workspace['chain']; busy: boolean; writable: boolean; recompute: () => void;
}) {
  return <>
    <div className="heading row">
      <h2><IconChain size={18} />SHA-256 receipts</h2>
      {writable && <button onClick={recompute} disabled={busy}>Recompute from genesis</button>}
    </div>
    <div className="proof">
      <strong aria-live="polite" className={chain.valid ? 'good' : 'bad'}>
        <SealGlyph ok={chain.valid} />{chain.valid ? 'VERIFIED' : 'INVALID'} · {chain.count} links
      </strong>
      <dl>
        <dt>Genesis</dt><dd><code>{chain.genesis_hash}</code></dd>
        <dt>Head</dt><dd><code>{chain.head_hash}</code></dd>
      </dl>
    </div>
    <table aria-label="Receipt ledger">
      <thead><tr><th>Link</th><th>Event</th><th>Subject</th><th>Receipt hash</th></tr></thead>
      <tbody>{chain.receipts.map(r => <tr key={r.seq}>
        <td>#{r.seq}</td>
        <td>{r.event_type}<span className="meta">{r.actor}</span></td>
        <td>{r.subject_id}<span className="meta">{r.created_at}</span></td>
        <td><details>
          <summary><code>{r.receipt_hash.slice(0, 10)}…</code></summary>
          <code>{r.receipt_hash}</code>
          <span className="meta">Previous</span><code>{r.prev_hash}</code>
          <span className="meta">Payload</span><code>{r.payload_sha256}</code>
        </details></td>
      </tr>)}</tbody>
    </table>
  </>;
}
