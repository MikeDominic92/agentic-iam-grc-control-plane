import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state';
import { api, ApiError } from '../api/client';
import type { JitEvaluateBody, JitEvaluateResponse, JitRequest, SourceSystem } from '../api/types';
import { rulesForRequest } from '../lib/guardrails';
import { fmtTime } from '../lib/format';
import { PageHeader } from './AccessRiskLedger';

const SYSTEMS: SourceSystem[] = ['AWS IAM', 'Okta', 'Entra ID', 'Drata'];
type Form = Omit<JitEvaluateBody, 'profile_id' | 'requested_hours'> & { hours: string };

const PRESETS: Array<{ id: string; label: string; form: Form }> = [
  { id: 'wildcard', label: 'Agent asks for *:*', form: { identity_id: 'ag-02', system: 'AWS IAM', resource: 'arn:aws:iam::210000000001:role/prod-bootstrap', scope: '*:*', hours: '2', justification: 'Bootstrap every production account in one pass.' } },
  { id: 'duration', label: '8 hour elevation', form: { identity_id: 'h-08', system: 'AWS IAM', resource: 'arn:aws:iam::210000000001:role/OnCallElevated', scope: 'ec2:RebootInstances', hours: '8', justification: 'Hold reboot rights for a full on-call shift.' } },
  { id: 'sod', label: 'Toxic pair', form: { identity_id: 'h-05', system: 'Entra ID', resource: 'app:erp-finance', scope: 'finance.payment.release', hours: '2', justification: 'Release payments for vendors I created.' } },
  { id: 'clean', label: 'Clean 2h read', form: { identity_id: 'h-12', system: 'AWS IAM', resource: 'arn:aws:s3:::billing-exports-prod', scope: 's3:GetObject', hours: '2', justification: 'Reproduce invoice rounding bug from ticket FIN-2291.' } },
];

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  return now;
}

function Countdown({ expiresAt }: { expiresAt: string }) {
  const now = useNow(true);
  const total = Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <span className="countdown" data-testid="revocation-countdown" role="timer" aria-label="Time until automatic revocation">
      {pad(Math.floor(total / 3600))}:{pad(Math.floor((total % 3600) / 60))}:{pad(total % 60)}
    </span>
  );
}

function verdictWord(r: JitRequest): { text: string; cls: string } {
  if (r.status === 'approved') return { text: 'APPROVED', cls: 'word-allow' };
  if (r.status === 'denied') return { text: 'DENIED', cls: 'word-muted' };
  if (r.policy_decision === 'READY_FOR_HUMAN_GATE') return { text: 'AWAITING HUMAN', cls: 'word-accent' };
  return { text: r.policy_decision.replace(/_/g, ' '), cls: 'word-deny' };
}

export function JitDesk() {
  const { identities, receipts, focus, profileId, refresh, inspect, filter, freshSeq, setFreshSeq, verifyChain, verifiedAt, say } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [approver, setApprover] = useState('Avery Lin');
  const [hours, setHours] = useState('2');
  const [busy, setBusy] = useState<'approve' | 'deny' | 'eval' | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Form>(PRESETS[0].form);
  const [evalRes, setEvalRes] = useState<JitEvaluateResponse | null>(null);

  useEffect(() => {
    if (focus.requestId) setSelectedId(focus.requestId);
    if (focus.simulateIdentityId) {
      const id = focus.simulateIdentityId;
      setForm((f) => ({ ...f, identity_id: id }));
    }
  }, [focus.nonce, focus.requestId, focus.simulateIdentityId]);

  const requests = useMemo(() => {
    const all = identities?.jit_requests ?? [];
    const q = filter.trim().toLowerCase();
    return q ? all.filter((r) => `${r.id} ${r.requester_name} ${r.scope} ${r.system} ${r.policy_decision} ${r.status}`.toLowerCase().includes(q)) : all;
  }, [identities, filter]);
  const selected = identities?.jit_requests.find((r) => r.id === selectedId) ?? requests.find((r) => r.status === 'pending') ?? requests[0] ?? null;

  useEffect(() => {
    if (selected) setHours(String(Math.min(4, Math.max(1, selected.requested_hours))));
    setError('');
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!identities) return <p className="notice">Opening the approval desk.</p>;

  const decide = async (decision: 'approve' | 'deny') => {
    if (!selected) return;
    setBusy(decision);
    setError('');
    try {
      const h = Number(hours);
      const res = await api.decideJit({ request_id: selected.id, decision, approver: approver.trim(), approved_hours: decision === 'approve' ? h : undefined, profile_id: profileId });
      setFreshSeq(res.receipt.seq);
      await refresh(['identities', 'receipts', 'health']);
      say(`${selected.id} ${res.status} by ${approver.trim()}. Receipt #${res.receipt.seq} ${res.receipt.receipt_hash.slice(0, 12)} appended.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Decision failed.');
    } finally {
      setBusy(null);
    }
  };

  const evaluate = async () => {
    setBusy('eval');
    setError('');
    try {
      const h = Number(form.hours);
      const res = await api.evaluateJit({ identity_id: form.identity_id, system: form.system, resource: form.resource, scope: form.scope, justification: form.justification, requested_hours: Number.isFinite(h) ? h : 0, profile_id: profileId });
      setEvalRes(res);
      setSelectedId(res.request_id);
      setFreshSeq(res.receipt.seq);
      await refresh(['identities', 'receipts', 'health']);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Evaluation failed.');
    } finally {
      setBusy(null);
    }
  };

  const ready = !!selected && selected.policy_decision === 'READY_FOR_HUMAN_GATE';
  const decided = !!selected && (selected.status === 'approved' || selected.status === 'denied');
  const hoursNum = Number(hours);
  const hoursOk = Number.isFinite(hoursNum) && hoursNum > 0 && hoursNum <= 4;
  const ledger = (receipts?.receipts ?? []).slice(-8).reverse();
  const all = identities.jit_requests;
  const tally = {
    awaiting: all.filter((r) => r.status === 'pending' && r.policy_decision === 'READY_FOR_HUMAN_GATE').length,
    blocked: all.filter((r) => r.status === 'blocked').length,
    approved: all.filter((r) => r.status === 'approved').length,
    denied: all.filter((r) => r.status === 'denied').length,
  };

  return (
    <article className="folio" data-testid="view-jit">
      <PageHeader title="JIT Approval Desk" fallback="Requests pass every guardrail before a named human may approve them for four hours or less." />

      <div className="statstrip" aria-label="Request queue totals">
        {[
          { label: 'Awaiting human', n: tally.awaiting, tone: 'accent' },
          { label: 'Blocked by guardrail', n: tally.blocked, tone: 'crimson' },
          { label: 'Approved, auto-revoking', n: tally.approved, tone: 'emerald' },
          { label: 'Denied', n: tally.denied, tone: 'neutral' },
        ].map((x) => (
          <div key={x.label} className="statbox" data-tone={x.tone}>
            <span className="statbox-n num">{x.n}</span>
            <span className="statbox-l">
              <span className="status-dot" data-tone={x.tone} aria-hidden="true" />
              {x.label}
            </span>
          </div>
        ))}
      </div>

      <section className="card section" aria-labelledby="queue-title">
        <div className="section-head">
          <h2 className="section-title" id="queue-title">
            Request ledger
          </h2>
          <span className="section-note num">{requests.length} requests</span>
        </div>
        <div className="table-wrap" role="region" tabIndex={0} aria-label="Request ledger table">
          <table className="ledger" data-testid="jit-ledger">
            <thead>
              <tr>
                <th>Request</th>
                <th>Scope</th>
                <th className="num">Hours</th>
                <th>Verdict</th>
                <th className="hide-sm">Rules</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => {
                const v = verdictWord(r);
                return (
                  <tr key={r.id} aria-selected={selected?.id === r.id}>
                    <td>
                      <button
                        type="button"
                        className="row-link"
                        onClick={() => {
                          setSelectedId(r.id);
                          inspect({ kind: 'request', id: r.id });
                        }}
                        data-testid={`jit-row-${r.id}`}
                      >
                        {r.id}
                      </button>
                      <span className="sub">{r.requester_name}</span>
                    </td>
                    <td>
                      <code className={`scope-code ${/\*/.test(r.scope) ? 'is-wild' : ''}`}>{r.scope}</code>
                    </td>
                    <td className="num">{r.requested_hours}</td>
                    <td>
                      <span className={`vpill ${v.cls}`} data-testid={`jit-verdict-${r.id}`}>
                        {v.text}
                      </span>
                    </td>
                    <td className="hide-sm">
                      <span className="chips">
                        {rulesForRequest(r.blocked_rules).map((x) => (
                          <span key={x} className="chip mono" data-tone="crimson">
                            {x}
                          </span>
                        ))}
                        {rulesForRequest(r.blocked_rules).length === 0 && <span className="sub">none</span>}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <section className="card section" aria-labelledby="gate-title">
          <div className="section-head">
            <h2 className="section-title" id="gate-title">
              Human gate for <span className="mono">{selected.id}</span>
            </h2>
            <button type="button" className="btn btn-sm" onClick={() => inspect({ kind: 'request', id: selected.id })}>
              Inspect delta
            </button>
          </div>
          <div className="gate" data-ready={ready && !decided ? 'true' : 'false'} data-testid="human-gate">
            <p>
              {selected.requester_name} requests <span className="mono">{selected.scope}</span> on <span className="mono">{selected.resource}</span> for{' '}
              <span className="num">{selected.requested_hours}h</span>.
            </p>
            <p className={`vpill ${verdictWord(selected).cls}`} data-testid="gate-verdict">
              {verdictWord(selected).text}
            </p>
            <ul className="prose" style={{ margin: 0, paddingLeft: 18 }}>
              {selected.reasons.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            {selected.status === 'approved' && selected.expires_at ? (
              <div data-testid="revocation-panel">
                <span className="field-label">Automatic revocation in</span>
                <div>
                  <Countdown expiresAt={selected.expires_at} />
                </div>
                <p className="notice num">
                  Approved by {selected.decided_by} for {selected.revocation_timer_minutes} minutes, expires {fmtTime(selected.expires_at)}.
                </p>
              </div>
            ) : selected.status === 'denied' ? (
              <p className="notice">Denied by {selected.decided_by}. The decision is in the receipt chain.</p>
            ) : (
              <>
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Named human approver</span>
                    <input className="input" value={approver} onInput={(e) => setApprover(e.currentTarget.value)} onChange={() => undefined} autoComplete="off" data-testid="approver-input" />
                  </label>
                  <label className="field">
                    <span className="field-label">Approved hours (1 to 4)</span>
                    <input className="input num" inputMode="decimal" value={hours} onInput={(e) => setHours(e.currentTarget.value)} onChange={() => undefined} autoComplete="off" aria-invalid={!hoursOk} data-testid="approve-hours" />
                  </label>
                </div>
                <div className="row">
                  <button type="button" className="btn btn-primary" disabled={!ready || busy !== null || !approver.trim() || !hoursOk} onClick={() => decide('approve')} data-testid="approve-btn">
                    Approve for {hoursOk ? `${hoursNum}h` : 'at most 4h'}
                  </button>
                  <button type="button" className="btn btn-deny" disabled={busy !== null || !approver.trim()} onClick={() => decide('deny')} data-testid="deny-btn">
                    Deny
                  </button>
                </div>
                <p className="notice">
                  {ready ? 'Approval writes a SHA-256 receipt and starts a revocation timer of 240 minutes or less.' : 'Approve is disabled: a guardrail refused this request, and no human can override it.'}
                </p>
              </>
            )}
            {error && (
              <p className="alert" role="alert" data-testid="jit-error">
                {error}
              </p>
            )}
          </div>
        </section>
      )}

      <div className="two-col">
        <section className="card section" aria-labelledby="sim-title" data-testid="jit-simulator">
          <div className="section-head">
            <h2 className="section-title" id="sim-title">
              Evaluate a new request
            </h2>
          </div>
          <div className="row" role="group" aria-label="Scenario presets">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="btn btn-sm"
                aria-pressed={form.scope === p.form.scope && form.identity_id === p.form.identity_id}
                onClick={() => {
                  setForm(p.form);
                  setEvalRes(null);
                }}
                data-testid={`preset-${p.id}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Principal</span>
              <select className="select" value={form.identity_id} onChange={(e) => setForm({ ...form, identity_id: e.target.value })} data-testid="sim-principal">
                {identities.identities.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name}
                    {p.principal_type === 'ai_agent' ? ' (agent)' : ''}
                    {p.status !== 'active' ? ` (${p.status})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">System</span>
              <select className="select" value={form.system} onChange={(e) => setForm({ ...form, system: e.target.value as SourceSystem })}>
                {SYSTEMS.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Scope</span>
              <input className="input mono" value={form.scope} onInput={(e) => setForm({ ...form, scope: e.currentTarget.value })} onChange={() => undefined} spellCheck={false} autoComplete="off" data-testid="sim-scope" />
            </label>
            <label className="field">
              <span className="field-label">Hours</span>
              <input className="input num" inputMode="decimal" value={form.hours} onInput={(e) => setForm({ ...form, hours: e.currentTarget.value })} onChange={() => undefined} autoComplete="off" data-testid="sim-hours" />
            </label>
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span className="field-label">Resource</span>
              <input className="input mono" value={form.resource} onInput={(e) => setForm({ ...form, resource: e.currentTarget.value })} onChange={() => undefined} spellCheck={false} autoComplete="off" />
            </label>
          </div>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={evaluate} disabled={busy !== null || !form.scope.trim()} data-testid="evaluate-btn">
              Run guardrails and write receipt
            </button>
          </div>
          <div aria-live="polite">
            {evalRes && (
              <p className={`word ${evalRes.allowed_for_human_gate ? 'word-accent' : 'word-deny'}`} data-testid="eval-result">
                {evalRes.policy_decision} {evalRes.blocked_rules.length ? `(${rulesForRequest(evalRes.blocked_rules).join(', ')})` : ''}, receipt #{evalRes.receipt.seq}
              </p>
            )}
          </div>
        </section>

        <section className="card section" aria-labelledby="chain-title" data-testid="receipt-ledger">
          <div className="section-head">
            <h2 className="section-title" id="chain-title">
              SHA-256 receipt chain
            </h2>
            <span className={`vpill ${receipts?.valid ? 'word-allow' : 'word-deny'}`} data-testid="chain-status">
              {receipts ? (receipts.valid ? 'VERIFIED' : 'BROKEN') : 'CHECKING'}
            </span>
          </div>
          <div className="row">
            <button type="button" className="btn btn-sm" onClick={() => void verifyChain()} data-testid="desk-verify-chain">
              Recompute from genesis
            </button>
            {verifiedAt && receipts && (
              <span className="notice num" data-testid="verify-result">
                {receipts.count} links recomputed: {receipts.valid ? 'VERIFIED' : 'BROKEN'}
              </span>
            )}
          </div>
          <ol className="receipts" aria-label="Latest receipts">
            {ledger.map((r) => (
              <li key={r.seq} data-fresh={r.seq === freshSeq ? 'true' : 'false'} data-testid="receipt-row">
                <span className="mono">#{r.seq}</span>
                <span>
                  <span className="mono">{r.event_type}</span> <span className="sub">{r.actor}</span>
                  <span className="hashes" data-testid={r.seq === freshSeq ? 'fresh-receipt-hash' : undefined}>
                    {r.prev_hash.slice(0, 12)} {'->'} {r.receipt_hash.slice(0, 12)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </article>
  );
}
