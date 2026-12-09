import { useEffect, useMemo, useState } from 'react';
import { Bot, CheckCircle2, FlaskConical, Link2, ShieldCheck, User, XCircle } from 'lucide-react';
import { useApp } from '../state';
import { api, ApiError, type ApiMode } from '../api/client';
import type { JitEvaluateBody, JitEvaluateResponse, JitRequest, Receipt, SourceSystem } from '../api/types';
import { Tag } from '../components/Tag';
import { RiskGauge } from '../components/RiskGauge';
import { PolicyDiff } from '../components/PolicyDiff';
import { decisionLabel, fmtTime, short, verdictLabel, verdictTone } from '../lib/format';
import { citationsFor, type DiffInput } from '../lib/policy';
import { plainScope } from '../lib/plain';

const SYSTEMS: SourceSystem[] = ['Okta', 'Entra ID', 'AWS IAM', 'Drata'];

type PresetBody = Omit<JitEvaluateBody, 'profile_id'>;

/**
 * `body` targets the in-browser engine's seed. `live` overrides it with the FastAPI seed's
 * equivalent principal (and scope where the SoD rule pair differs) so each preset lands on
 * the same verdict in both modes.
 */
const PRESETS: Array<{ id: string; label: string; body: PresetBody; live: Partial<PresetBody> }> = [
  {
    id: 'wildcard',
    label: 'AI agent *:* wildcard',
    body: {
      identity_id: 'ag-02',
      system: 'AWS IAM',
      resource: 'arn:aws:iam::210000000001:role/prod-bootstrap',
      scope: '*:*',
      requested_hours: 2,
      justification: 'Bootstrap every production account in one pass.',
    },
    live: { identity_id: 'id-ag-01' },
  },
  {
    id: 'duration',
    label: '8h excessive duration',
    body: {
      identity_id: 'h-08',
      system: 'AWS IAM',
      resource: 'arn:aws:iam::210000000001:role/OnCallElevated',
      scope: 'ec2:RebootInstances',
      requested_hours: 8,
      justification: 'Hold reboot rights for an entire on-call shift.',
    },
    live: { identity_id: 'id-hu-10' },
  },
  {
    id: 'sod',
    label: 'SoD conflict',
    body: {
      identity_id: 'h-05',
      system: 'Entra ID',
      resource: 'app:erp-finance',
      scope: 'finance.payment.release',
      requested_hours: 2,
      justification: 'Release vendor payments created earlier today.',
    },
    live: {
      identity_id: 'id-hu-05',
      system: 'AWS IAM',
      resource: 'pipeline:prod-release',
      scope: 'PROD_DEPLOY',
      justification: 'Ship the production release I audited this morning.',
    },
  },
  {
    id: 'clean',
    label: 'Clean 2h least privilege',
    body: {
      identity_id: 'h-12',
      system: 'AWS IAM',
      resource: 'arn:aws:s3:::billing-exports-prod',
      scope: 's3:GetObject',
      requested_hours: 2,
      justification: 'Reproduce invoice rounding bug from ticket FIN-2291.',
    },
    live: { identity_id: 'id-hu-12' },
  },
];

/** Scope quick picks for the custom request form: two wildcards, one sensitive action, one scoped read. */
const QUICK_SCOPES: Array<{ scope: string; system: SourceSystem; resource: string }> = [
  { scope: 'aws:*', system: 'AWS IAM', resource: 'arn:aws:iam::210000000001:role/prod-bootstrap' },
  { scope: 's3:*', system: 'AWS IAM', resource: 'arn:aws:s3:::billing-exports-prod' },
  { scope: 'iam:PassRole', system: 'AWS IAM', resource: 'arn:aws:iam::210000000001:role/ci-deployer' },
  { scope: 's3:GetObject', system: 'AWS IAM', resource: 'arn:aws:s3:::billing-exports-prod' },
];

const presetBody = (p: (typeof PRESETS)[number], mode: ApiMode | null): PresetBody => (mode === 'live' ? { ...p.body, ...p.live } : p.body);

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
  const ms = Math.max(0, new Date(expiresAt).getTime() - now);
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <span className="countdown tabular-nums" data-testid="revocation-countdown">
      {pad(h)}:{pad(m)}:{pad(s)}
    </span>
  );
}

function LedgerRow({ r, fresh }: { r: Receipt; fresh: boolean }) {
  return (
    <li className={`ledger-row ${fresh ? 'ledger-new' : ''}`} data-testid="ledger-row">
      <span className="ledger-seq tabular-nums">#{r.seq}</span>
      <div className="stack-sm" style={{ gap: 2 }}>
        <div className="row-meta">
          <strong className="mono small">{r.event_type}</strong>
          <span className="small ink-secondary mono">{r.actor}</span>
        </div>
        <div className="ledger-hashes" title={`${r.prev_hash} -> ${r.receipt_hash}`}>
          <span>{short(r.prev_hash, 12)}</span>
          <span aria-hidden="true">→</span>
          <span className="sr-only">links to</span>
          <span className="accent-ink">{short(r.receipt_hash, 12)}</span>
        </div>
      </div>
    </li>
  );
}

function requestDiffInput(r: JitRequest, receipts: Receipt[], profileId: string, chainHead?: string): DiffInput {
  const receipt = [...receipts].reverse().find((x) => x.subject_id === r.id) ?? null;
  return {
    subjectId: r.id,
    principal: { id: r.identity_id, name: r.requester_name, type: r.principal_type },
    system: r.system,
    resource: r.resource,
    requestedScope: r.scope,
    requestedMinutes: r.requested_hours * 60,
    decision: r.policy_decision,
    blockedRules: r.blocked_rules,
    startAt: r.created_at,
    receipt,
    chainHead,
    profileId,
  };
}

export function JitDeskView() {
  const { apiMode, identities, receipts, focus, profileId, refresh } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<PresetBody>(() => presetBody(PRESETS[0], apiMode));
  const [ttlMinutes, setTtlMinutes] = useState(() => PRESETS[0].body.requested_hours * 60);
  const [evalResult, setEvalResult] = useState<JitEvaluateResponse | null>(null);
  const [busy, setBusy] = useState<'eval' | 'approve' | 'deny' | 'verify' | null>(null);
  const [error, setError] = useState('');
  const [approver, setApprover] = useState('Avery Lin');
  const [hours, setHours] = useState(2);
  const [freshSeq, setFreshSeq] = useState<number | null>(null);
  const [verifiedAt, setVerifiedAt] = useState<string | null>(null);

  // Re-seed the simulator once the API mode resolves (declared before the focus effect so a prefill wins).
  useEffect(() => {
    setForm(presetBody(PRESETS[0], apiMode));
    setTtlMinutes(PRESETS[0].body.requested_hours * 60);
  }, [apiMode]);

  useEffect(() => {
    if (focus.requestId) setSelectedId(focus.requestId);
    if (focus.simulateIdentityId) {
      const id = focus.simulateIdentityId;
      setForm((f) => ({ ...f, identity_id: id }));
    }
  }, [focus.nonce, focus.requestId, focus.simulateIdentityId]);

  const requests = identities?.jit_requests ?? [];
  const selected: JitRequest | null = useMemo(
    () => requests.find((r) => r.id === selectedId) ?? requests[0] ?? null,
    [requests, selectedId],
  );

  useEffect(() => {
    if (selected) setHours(Math.min(4, Math.max(1, selected.requested_hours)));
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const allReceipts = receipts?.receipts;
  const gateDiff = useMemo(
    () => (selected ? requestDiffInput(selected, allReceipts ?? [], profileId, receipts?.head_hash) : null),
    [selected, allReceipts, profileId, receipts?.head_hash],
  );
  const evalRequest = evalResult ? requests.find((r) => r.id === evalResult.request_id) ?? evalResult.request : null;
  const evalDiff = useMemo(
    () => (evalRequest ? requestDiffInput(evalRequest, allReceipts ?? [], profileId, receipts?.head_hash) : null),
    [evalRequest, allReceipts, profileId, receipts?.head_hash],
  );

  if (!identities) return <p className="empty">Loading JIT approval desk.</p>;

  const runEvaluate = async () => {
    setBusy('eval');
    setError('');
    try {
      const res = await api.evaluateJit({ ...form, requested_hours: Number(ttlMinutes) / 60, profile_id: profileId });
      setEvalResult(res);
      setSelectedId(res.request_id);
      setFreshSeq(res.receipt.seq);
      await refresh(['identities', 'receipts', 'health']);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Evaluation failed.');
    } finally {
      setBusy(null);
    }
  };

  const decide = async (decision: 'approve' | 'deny') => {
    if (!selected) return;
    setBusy(decision);
    setError('');
    try {
      const res = await api.decideJit({
        request_id: selected.id,
        decision,
        approver: approver.trim(),
        approved_hours: decision === 'approve' ? hours : undefined,
        profile_id: profileId,
      });
      setFreshSeq(res.receipt.seq);
      await refresh(['identities', 'receipts', 'health']);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Decision failed.');
    } finally {
      setBusy(null);
    }
  };

  const verify = async () => {
    setBusy('verify');
    try {
      await refresh(['receipts']);
      setVerifiedAt(new Date().toISOString());
    } finally {
      setBusy(null);
    }
  };

  const blocked = selected ? selected.policy_decision !== 'READY_FOR_HUMAN_GATE' : true;
  const decided = selected ? selected.status === 'approved' || selected.status === 'denied' : false;
  const ledger = (receipts?.receipts ?? []).slice(-10).reverse();
  const people = identities.identities;

  return (
    <div className="stack" data-testid="view-jit">
      <header className="view-head">
        <h1 className="view-title">
          Safe Access Requests <span className="view-tech">JIT approval desk</span>
        </h1>
        <p className="view-lede">
          Every request passes the deterministic wildcard, SoD, duration, termination, and tenant checks before a named human may approve it for 4 hours or less.
        </p>
      </header>

      <div className="split">
        <section className="card surface-matte" aria-label="JIT request queue">
          <div className="card-head">
            <h2 className="card-title">Request queue</h2>
            <span className="card-sub tabular-nums">{requests.length} requests</span>
          </div>
          <ul className="row-list scroll-list" data-testid="jit-queue">
            {requests.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="row-btn"
                  aria-current={selected?.id === r.id}
                  onClick={() => setSelectedId(r.id)}
                  data-testid={`jit-row-${r.id}`}
                >
                  <span className="row-title">
                    {r.principal_type === 'ai_agent' ? <Bot size={15} aria-hidden="true" /> : <User size={15} aria-hidden="true" />}
                    <span className="row-name">{r.requester_name}</span>
                  </span>
                  <span className="row-side">
                    <Tag tone={verdictTone(r)}>{verdictLabel(r)}</Tag>
                  </span>
                  <span className="row-meta">
                    <span className="mono">{r.scope}</span>
                    <span className="tabular-nums">{r.requested_hours}h</span>
                    <span>{r.system}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="card surface-matte" aria-label="Human approver gate" data-testid="human-gate">
          {!selected ? (
            <p className="empty">Select a request.</p>
          ) : (
            <div className="card-pad stack-sm">
              <div className="card-head" style={{ padding: 0 }}>
                <div>
                  <h2 className="card-title">
                    Human Gate · <span className="mono tabular-nums">{selected.id}</span>
                  </h2>
                  <p className="card-sub">
                    {selected.requester_name} requests <span className="mono">{selected.scope}</span> on {selected.system}
                  </p>
                  {plainScope(selected.scope) && (
                    <p className="plain-scope" data-testid="gate-plain-scope">
                      {plainScope(selected.scope)}
                    </p>
                  )}
                </div>
                <Tag tone={verdictTone(selected)} testId="gate-verdict">
                  {verdictLabel(selected)}
                </Tag>
              </div>

              <dl className="kv">
                <div>
                  <dt>Resource</dt>
                  <dd className="mono small" style={{ overflowWrap: 'anywhere' }}>{selected.resource}</dd>
                </div>
                <div>
                  <dt>Requested duration</dt>
                  <dd className="mono">{selected.requested_hours * 60} min</dd>
                </div>
                <div>
                  <dt>Risk score</dt>
                  <dd>
                    <RiskGauge score={selected.risk_score} testId="gate-risk" />
                  </dd>
                </div>
                <div>
                  <dt>Target tenant</dt>
                  <dd className="mono">{selected.target_tenant}</dd>
                </div>
              </dl>

              <div className={`banner ${blocked ? 'banner-block' : 'banner-pass'}`} data-testid="policy-explanation">
                <strong>{blocked ? `Policy verdict: ${decisionLabel(selected.policy_decision)}` : 'Policy checks passed. Awaiting a named human approver.'}</strong>
                <ul className="reason-list">
                  {selected.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
                {selected.blocked_rules.length > 0 && (
                  <p className="small tabular-nums">Rules: {selected.blocked_rules.join(', ')}</p>
                )}
              </div>

              {gateDiff && <PolicyDiff input={gateDiff} testId="gate-diff" />}

              {selected.status === 'approved' && selected.expires_at ? (
                <div className="inset card-pad stack-sm" data-testid="revocation-panel">
                  <span className="field-label">Auto revocation in</span>
                  <Countdown expiresAt={selected.expires_at} />
                  <p className="small ink-secondary tabular-nums">
                    Approved by {selected.decided_by} for {selected.revocation_timer_minutes} min. Expires {fmtTime(selected.expires_at)}.
                  </p>
                </div>
              ) : selected.status === 'denied' ? (
                <p className="notice">Denied by {selected.decided_by}. A receipt was written to the ledger.</p>
              ) : (
                <div className="grid-2">
                  <label className="field">
                    <span className="field-label">Named approver</span>
                    <input className="input" value={approver} onChange={(e) => setApprover(e.target.value)} />
                  </label>
                  <label className="field">
                    <span className="field-label">Approved hours (max 4)</span>
                    <input
                      className="input tabular-nums"
                      type="number"
                      min={1}
                      max={4}
                      value={hours}
                      onChange={(e) => setHours(Math.min(4, Math.max(1, Number(e.target.value) || 1)))}
                    />
                  </label>
                </div>
              )}

              {!decided && (
                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={blocked || busy !== null || !approver.trim()}
                    aria-describedby="policy-explanation-note"
                    onClick={() => decide('approve')}
                    data-testid="approve-btn"
                  >
                    <CheckCircle2 size={17} aria-hidden="true" />
                    Approve (≤ 4h)
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy !== null || !approver.trim()}
                    onClick={() => decide('deny')}
                    data-testid="deny-btn"
                  >
                    <XCircle size={17} aria-hidden="true" />
                    Deny
                  </button>
                </div>
              )}
              <p id="policy-explanation-note" className="notice">
                {blocked && !decided
                  ? 'Approve is disabled: deterministic policy blocked this request, so no human can override it.'
                  : 'Approval writes a SHA-256 receipt and starts a revocation timer of 240 minutes or less.'}
              </p>
              {error && (
                <p className="banner banner-block" role="alert" data-testid="jit-error">
                  {error}
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      <div className="split-even split">
        <section className="card surface-matte" aria-label="Test custom policy request" data-testid="jit-simulator">
          <div className="card-head">
            <div>
              <h2 className="card-title">Test Custom Policy Request</h2>
              <p className="card-sub">Any principal, any scope, any TTL. The deterministic engine refuses with citations or routes to the human gate.</p>
            </div>
          </div>
          <div className="card-pad stack-sm">
            <div className="field">
              <span className="field-label" id="preset-label">
                Scenario presets
              </span>
              <div className="seg seg-wrap" role="group" aria-labelledby="preset-label">
                {PRESETS.map((p) => {
                  const preset = presetBody(p, apiMode);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="seg-btn"
                      aria-pressed={form.scope === preset.scope && form.identity_id === preset.identity_id}
                      onClick={() => {
                        setForm(preset);
                        setTtlMinutes(preset.requested_hours * 60);
                        setEvalResult(null);
                      }}
                      data-testid={`preset-${p.id}`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Principal</span>
                <select className="select" value={form.identity_id} onChange={(e) => setForm({ ...form, identity_id: e.target.value })} data-testid="sim-principal">
                  <optgroup label="AI agents">
                    {people
                      .filter((p) => p.principal_type === 'ai_agent')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.display_name}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Humans">
                    {people
                      .filter((p) => p.principal_type === 'human')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.display_name}
                          {p.status !== 'active' ? ` (${p.status})` : ''}
                        </option>
                      ))}
                  </optgroup>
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
            </div>
            <div className="field">
              <label className="field-label" htmlFor="sim-scope">
                Requested scope
              </label>
              <input
                id="sim-scope"
                className="input mono"
                value={form.scope}
                onChange={(e) => setForm({ ...form, scope: e.target.value })}
                placeholder="aws:*, s3:GetObject, iam:PassRole"
                spellCheck={false}
                autoComplete="off"
                data-testid="sim-scope"
              />
              <div className="quick-scopes" role="group" aria-label="Quick scopes">
                {QUICK_SCOPES.map((q) => (
                  <button
                    key={q.scope}
                    type="button"
                    className="scope-btn mono"
                    aria-pressed={form.scope === q.scope}
                    onClick={() => setForm({ ...form, scope: q.scope, system: q.system, resource: q.resource })}
                    data-testid={`quick-scope-${q.scope.replace(/[^a-z0-9]/gi, '')}`}
                  >
                    {q.scope}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Resource</span>
                <input className="input mono" value={form.resource} onChange={(e) => setForm({ ...form, resource: e.target.value })} spellCheck={false} />
              </label>
              <label className="field">
                <span className="field-label">TTL minutes (max 240)</span>
                <input
                  className="input mono"
                  type="number"
                  min={15}
                  step={15}
                  value={ttlMinutes}
                  onChange={(e) => setTtlMinutes(Number(e.target.value))}
                  data-testid="sim-ttl"
                />
              </label>
            </div>
            <label className="field">
              <span className="field-label">Justification</span>
              <input className="input" value={form.justification} onChange={(e) => setForm({ ...form, justification: e.target.value })} />
            </label>
            <button type="button" className="btn btn-primary" onClick={runEvaluate} disabled={busy !== null || !form.scope.trim()} data-testid="evaluate-btn">
              <FlaskConical size={16} aria-hidden="true" />
              {busy === 'eval' ? 'Evaluating' : 'Run Policy Engine'}
            </button>
            {evalResult && (
              <div
                className={`banner ${evalResult.allowed_for_human_gate ? 'banner-pass' : 'banner-block'}`}
                data-testid="eval-result"
                role="status"
              >
                <strong>
                  {decisionLabel(evalResult.policy_decision)}
                  {evalResult.allowed_for_human_gate ? ' · routed to bounded human approval' : ' · refused'}
                </strong>
                <p className="small mono">
                  risk {evalResult.risk_score} · max {evalResult.max_allowed_hours * 60} min · least privilege {evalResult.recommended_scope}
                </p>
                <ul className="reason-list">
                  {evalResult.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
                <p className="cite-line" data-testid="eval-citations">
                  {citationsFor(evalResult.policy_decision, evalResult.blocked_rules).map((c) => (
                    <span key={c.rule} className="cite">
                      <span className="cite-rule mono">{c.rule}</span>
                      {c.refs.map((r) => (
                        <span key={r} className="cite-ref mono">
                          {r}
                        </span>
                      ))}
                    </span>
                  ))}
                </p>
              </div>
            )}
            {evalDiff && <PolicyDiff input={evalDiff} testId="eval-diff" />}
          </div>
        </section>

        <section className="card surface-matte" aria-label="SHA-256 receipt chain" data-testid="receipt-ledger">
          <div className="card-head">
            <div>
              <h2 className="card-title">
                <Link2 size={16} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
                SHA-256 Receipt Chain
              </h2>
              <p className="card-sub tabular-nums">
                {receipts?.count ?? 0} receipts · head <span className="mono">{short(receipts?.head_hash ?? '', 12)}</span>
              </p>
            </div>
            <Tag tone={receipts?.valid ? 'pass' : 'block'} testId="chain-status">
              {receipts ? (receipts.valid ? 'VALID' : 'INVALID') : 'CHECKING'}
            </Tag>
          </div>
          <div className="card-pad" style={{ paddingTop: 0 }}>
            <button type="button" className="btn" onClick={verify} disabled={busy !== null} data-testid="verify-chain">
              <ShieldCheck size={17} aria-hidden="true" />
              {busy === 'verify' ? 'Verifying' : 'Verify Chain'}
            </button>
            {verifiedAt && receipts && (
              <p className="notice tabular-nums" style={{ marginTop: 8 }} data-testid="verify-result">
                Recomputed {receipts.count} links from genesis: {receipts.valid ? 'VALID' : 'INVALID'}.
              </p>
            )}
          </div>
          <ol className="ledger" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {ledger.map((r) => (
              <LedgerRow key={r.seq} r={r} fresh={r.seq === freshSeq} />
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
