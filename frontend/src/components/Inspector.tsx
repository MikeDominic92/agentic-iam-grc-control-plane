import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { useApp, provenanceText, type InspectorSubject } from '../state';
import { api, ApiError } from '../api/client';
import type { ConnectorDebugResponse, Identity, JitRequest } from '../api/types';
import { PRIMARY_TENANT } from '../api/seedData';
import { EVIDENCE_TTL_DAYS, SEED_AS_OF, isWild, parseContext, statementSource, synthesize, type Provenance, type Synthesis } from '../lib/iamEvaluator';
import { SEED_CEDAR_POLICIES, evaluateCedar } from '../lib/cedarEvaluator';
import { THEOREMS, proofFor, ruleLabels, rulesForRequest } from '../lib/guardrails';
import { citationsFor } from '../lib/policy';
import { fixCommand } from '../lib/connectorFix';
import { HONESTY_NOTICE } from '../lib/evidenceZip';
import { ruleTallies } from '../lib/posture';
import { CodeBlock, Diff } from './CodeBlock';
import { IconClose, IconShield } from './Glyphs';
import { Avatar, RiskMeter } from './IdentityBits';

export function ProvenanceLine({ p, label, testId }: { p: Provenance | null; label: string; testId?: string }) {
  if (!p) return null;
  return (
    <p className="provenance" data-testid={testId}>
      <span className="sr-only">{label} provenance: </span>
      <mark>{p.policy}</mark>
      <span className="arrow" aria-hidden="true">
        {'->'}
      </span>
      <mark>{p.sid}</mark>
      <span className="arrow" aria-hidden="true">
        {'->'}
      </span>
      <mark data-testid={testId ? `${testId}-pattern` : undefined}>{p.pattern}</mark>
    </p>
  );
}

function SynthesisBlock({ s, prefix }: { s: Synthesis; prefix: string }) {
  return (
    <>
      <section className="drawer-section">
        <h3>Policy delta, scoped to 1 hour</h3>
        <Diff lines={s.diff} testId={`${prefix}-diff`} />
      </section>
      <section className="drawer-section">
        <CodeBlock title="Least-privilege IAM policy JSON" text={s.policyJson} testId={`${prefix}-policy`} />
        <CodeBlock title="AWS CLI" text={s.cli} testId={`${prefix}-cli`} />
        <CodeBlock title="Terraform" text={s.terraform} testId={`${prefix}-terraform`} />
      </section>
    </>
  );
}

export function SigningDetails({ testId }: { testId: string }) {
  const { detailLevel, receipts, zip, signingAlg } = useApp();
  const more = detailLevel === 'more';
  return (
    <>
      {more && receipts && (
        <p className="card-sub">
          head <span className="mono">{receipts.head_hash.slice(0, 12)}</span> · <span className="nowrap">genesis 0x00</span>
        </p>
      )}
      <p className="sign-line" data-testid={testId}>
        <IconShield size={14} />
        {!more ? <span>Tamper-evident proof ready for offline verification</span> : zip ? (
          <span>{zip.alg} signed · <span className="mono">{zip.zipSha256.slice(0, 12)}</span></span>
        ) : (
          <span>{signingAlg} key ready · P-256 fallback</span>
        )}
      </p>
      {more && <p className="card-sub">{HONESTY_NOTICE}</p>}
    </>
  );
}

function EvidenceSection() {
  const { detailLevel, exportZip, zip, zipBusy, zipError, verifyChain, verifiedAt, receipts } = useApp();
  const more = detailLevel === 'more';
  return (
    <section className="drawer-section" aria-label="Signed evidence">
      <h3>{more ? 'Signed evidence ZIP' : 'Signed audit pack'}</h3>
      <SigningDetails testId="inspector-signing" />
      <div className="row">
        <button type="button" className="btn" onClick={() => void verifyChain()} data-testid="inspector-verify-chain">
          Verify
        </button>
        <button type="button" className="btn" onClick={() => void exportZip()} disabled={zipBusy} data-testid="inspector-export-zip">
          {zipBusy ? 'Signing' : 'Export Signed ZIP'}
        </button>
      </div>
      {verifiedAt && receipts && (
        <p className="notice" role="status">
          {receipts.valid ? `Verified all ${receipts.count} receipts` : 'Verification failed'} at {verifiedAt.slice(11, 19)} UTC
        </p>
      )}
      {zipError && (
        <p className="alert" role="alert">
          {zipError}
        </p>
      )}
      {more && zip && <CodeBlock title={`ZIP SHA-256 (${zip.alg})`} text={zip.zipSha256} testId="inspector-zip-sha" />}
    </section>
  );
}

function verdictTone(v: string): 'emerald' | 'crimson' | 'amber' {
  return v === 'ALLOW' ? 'emerald' : v === 'EXPLICIT_DENY' ? 'crimson' : 'amber';
}

function SummaryCard({ title, tone, children }: { title: string; tone: string; children: ReactNode }) {
  return (
    <div className="lin-issue-summary">
      <div className="lin-issue-state">
        <span className="status-dot" data-tone={tone} aria-hidden="true" />
        <strong className="lin-issue-verdict">{title}</strong>
      </div>
      <p className="lin-issue-headline">{children}</p>
    </div>
  );
}

function Properties({ rows, headline = 'Properties' }: { rows: [string, ReactNode, string?][]; headline?: string }) {
  return (
    <div className="lin-props-panel">
      <span className="lin-props-head">{headline}</span>
      <dl className="lin-props" aria-label="Properties">
        {rows.map(([label, value, tone]) => (
          <div key={label} className="lin-prop">
            <dt className="lin-prop-k">{label}</dt>
            <dd className="lin-prop-v">
              {tone && <span className="status-dot" data-tone={tone} aria-hidden="true" />}
              <span>{value}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function readOnly(s: Synthesis) {
  return s.actions.every((action) => /:(Get|List|Describe|Filter)/i.test(action));
}

function EvaluationSummary({ requester }: { requester: string }) {
  const { evaluation: ev, workbench, identities } = useApp();
  const { verdict, guardrails, synthesis } = ev;
  const name = identities?.identities.find((i) => i.email.split('@')[0] === requester)?.display_name ?? requester;
  const hours = Number(workbench.iam.tuple.durationHours);
  const decision = verdict === 'ALLOW' ? (hours === 1 ? 'Allowed for 1 hour' : `Allowed for ${hours} hours`)
    : verdict === 'INDETERMINATE' ? 'Needs review' : 'Blocked before human review';
  const fullAccess = guardrails[0]?.rule === 'SOD-001' && ev.winning?.pattern === '*:*';
  const reason = fullAccess ? 'The request would give full admin access to every resource.'
    : guardrails.length ? THEOREMS.find((t) => t.id === guardrails[0].rule)!.summary
    : verdict === 'ALLOW' ? 'The request passed the safety checks. A teammate still needs to approve it.'
    : verdict === 'INDETERMINATE' ? 'AegisJIT could not check the request. Review the policy and request details before trying again.'
    : verdict === 'IMPLICIT_DENY' ? 'No permission covers this request.' : 'A cloud policy blocks this request.';
  const invoice = synthesis?.actions.includes('s3:GetObject') && synthesis.resource.includes('/invoices/');
  return (
    <>
      <section className="drawer-section" data-testid="inspector-verdict">
        <SummaryCard title={decision} tone={verdictTone(verdict)}>
          {reason} {synthesis && 'AegisJIT prepared a narrower request for one hour. No access was granted.'}
        </SummaryCard>
        <Properties rows={[
          ['Decision', decision],
          ['Safety check', guardrails.map((g) => ruleLabels[g.rule]).join(', ') || (verdict === 'ALLOW' ? 'All passed' : 'Cloud permission check')],
          ['Replacement window', synthesis ? (readOnly(synthesis) ? '1-hour read-only' : '1 hour') : 'No replacement'],
          ['Requester', name],
          ['Approval', 'Teammate sign-off required'],
        ]} />
      </section>
      {synthesis && (
        <section className="lin-issue-summary">
          <h3 className="lin-issue-verdict">Safe replacement summary</h3>
          <ul className="lin-scope-list">
            <li>{fullAccess ? 'Remove wildcard admin access.' : 'Keep only the named permissions.'}</li>
            <li>{invoice ? `Allow read-only access to invoice file ${synthesis.resource.split('/').pop()}.`
              : synthesis.resource.includes('REPLACE_WITH_NAMED_RESOURCE') ? 'Select a specific resource before approval.'
              : `Limit the request to ${synthesis.resource}.`}</li>
            <li>End access automatically after 1 hour.</li>
          </ul>
        </section>
      )}
    </>
  );
}

function EvaluationBody() {
  const { evaluation: ev, workbench, detailLevel, identities, receipts, signingAlg } = useApp();
  const { principalArn, action, resource, durationHours, principalStatus, approverId, contextJson } = workbench.iam.tuple;
  const principalLabel = principalArn.split('/').pop() || principalArn;
  if (detailLevel === 'less') return <EvaluationSummary requester={principalLabel} />;

  const { ctx, error } = parseContext(contextJson);
  const handle = ctx.values['aws:username']?.[0] ?? principalLabel;
  const who = identities?.identities.find((i) => i.email.split('@')[0] === handle);
  const tenant = ctx.values['aegis:TokenTenant']?.[0] ?? who?.tenant ?? PRIMARY_TENANT;
  const collected = ctx.values['aegis:EvidenceCollectedAt']?.[0];
  const age = collected ? (Date.parse(SEED_AS_OF) - Date.parse(collected)) / 86_400_000 : 0;
  // Check the grant that tripped the guardrail. Keep the concrete IAM tuple for synthesis.
  const wildcard = ev.winning && isWild(ev.winning.pattern) ? ev.winning.pattern : null;
  const principalType = who?.principal_type ?? 'ai_agent';
  const cedar = evaluateCedar(SEED_CEDAR_POLICIES, {
    principal: principalArn, action: wildcard ?? action, resource,
    context: {
      principalType, principalStatus, durationHours: Number(durationHours),
      approverId: approverId === handle ? principalArn : approverId,
      tenant, targetTenant: ctx.values['aegis:TargetTenant']?.[0] ?? tenant,
      evidenceExpired: !Number.isFinite(age) || age > EVIDENCE_TTL_DAYS,
    },
  });
  const forbidden = cedar.matchedForbids.length > 0;
  const cedarVerdict = forbidden ? 'FORBID matched' : cedar.verdict;
  const matches = forbidden ? cedar.matchedForbids : cedar.matchedPermits;
  const explanation = forbidden && wildcard && principalType === 'ai_agent'
    ? `Cedar forbid rule matched wildcard ${wildcard} for AI agent.`
    : cedar.plainSummary;
  const rules = ev.guardrails.map(g => g.rule).join(', ');
  const overridden = ev.awsVerdict === 'ALLOW' && ev.verdict !== 'ALLOW';
  const headline = overridden && wildcard && ev.winning
    ? `Refused by ${rules}: ${ev.winning.sid} grants ${wildcard}, overriding AWS baseline.`
    : ev.headline;
  const statementLabel = ev.verdict === 'ALLOW' ? 'Winning statement' : 'Offending statement';
  const src = statementSource(workbench.iam, ev.winning);
  const quoted = src?.match.startsWith('"') && src.match.endsWith('"');
  return (
    <>
      <section className="drawer-section evaluation-matrix" data-testid="inspector-verdict">
        <Properties headline={headline} rows={[
          ['AWS IAM baseline', <>{ev.awsVerdict}{overridden && wildcard && <span className="lin-issue-note"> grants {wildcard}</span>}</>, overridden ? 'amber' : verdictTone(ev.awsVerdict)],
          ['AegisJIT guardrail', rules ? `${ev.verdict} (${rules})` : ev.verdict, verdictTone(ev.verdict)],
          ['Cedar policy', cedarVerdict, cedar.verdict === 'ALLOW' ? 'emerald' : 'crimson'],
          ['Safe replacement', ev.synthesis ? (readOnly(ev.synthesis) ? '1h read-only' : '1h scoped') : 'None', 'neutral'],
          ['Principal', principalLabel],
        ]} />
      </section>
      {ev.winning && (
        <section className="drawer-section">
          <h3>{statementLabel}</h3>
          <ProvenanceLine p={ev.winning} label={statementLabel} testId="inspector-provenance" />
          {src && (
            <pre className="codeblock-pre" tabIndex={0} aria-label={`${statementLabel} source`}>
              <code>
                {src.before}{quoted && '"'}
                <mark>{quoted ? src.match.slice(1, -1) : src.match}</mark>
                {quoted && '"'}{src.after}
              </code>
            </pre>
          )}
        </section>
      )}
      <section className="drawer-section inspector-cedar" data-testid="inspector-cedar">
        <div className="lin-issue-state">
          <h3>Cedar policy</h3>
          <strong className={cedar.verdict === 'ALLOW' ? 'word-allow mono' : 'word-deny mono'}>{cedarVerdict}</strong>
        </div>
        <p className="lin-issue-note">{error || cedar.errors[0] || explanation}</p>
        <CodeBlock title={matches.length ? 'Matched Cedar policy source' : 'Cedar policy source'}
          text={matches.map(statement => statement.source).join('\n\n') || SEED_CEDAR_POLICIES} testId="inspector-cedar-source" />
      </section>
      <section className="drawer-section receipt-proof" data-testid="inspector-ed25519-proof">
        <h3>{signingAlg} receipt proof</h3>
        <p className="mono">
          {receipts ? <><span className="status-dot" data-tone={receipts.valid ? 'emerald' : 'crimson'} aria-hidden="true" />
            {signingAlg} · {receipts.valid ? `${receipts.count}/${receipts.count} SHA-256 links verified` : 'SHA-256 verification failed'} · head {receipts.head_hash.slice(0, 12)}
          </> : 'Checking receipts'}
        </p>
        <p className="lin-issue-note">Hashes link the receipts. The browser signs the ZIP on export.</p>
      </section>
      {ev.synthesis ? (
        <SynthesisBlock s={ev.synthesis} prefix="inspector" />
      ) : (
        <p className="notice">No wildcard to scope: the current identity policy already names concrete actions.</p>
      )}
    </>
  );
}

function IdentityBody({ id }: { id: string }) {
  const { identities, goTo, inspect, detailLevel } = useApp();
  const more = detailLevel === 'more';
  const who = identities?.identities.find((i) => i.id === id);
  const wild = who?.entitlements.find((e) => e.is_wildcard);
  const synth = useMemo(() => {
    if (!more || !who || !wild) return null;
    const handle = who.email.split('@')[0];
    return synthesize(
      { principalArn: `arn:aws:iam::210000000001:role/${handle}`, action: '', resource: wild.resource, contextJson: '', durationHours: '1', approverId: '', principalStatus: 'active' },
      wild.permission,
    );
  }, [more, who, wild]);
  if (!who) return <p className="notice">Identity not found in this workspace.</p>;
  const statusTone = who.status === 'active' ? 'emerald' : who.status === 'terminated' ? 'crimson' : 'amber';
  const riskTone = who.risk_score >= 70 ? 'crimson' : who.risk_score >= 40 ? 'amber' : 'emerald';
  return (
    <>
      <div className="id-hero lin-id-hero">
        <Avatar who={who} />
        <div className="id-hero-text">
          <span className="id-hero-name">{who.display_name}</span>
          <span className="sub">
            {who.title} · {who.department}
          </span>
        </div>
        <RiskMeter score={who.risk_score} />
      </div>
      {!more && (
        <SummaryCard title={wild ? 'Wildcard access needs review' : 'Access summary'} tone={wild ? 'crimson' : statusTone}>
          {who.display_name} has {who.entitlement_count} active {who.entitlement_count === 1 ? 'grant' : 'grants'}.{' '}
          {who.status !== 'active' ? 'This account is inactive. Review any access that remains.'
            : wild ? 'Replace unrestricted permissions with named actions that expire after one hour.'
            : who.standing_admin_count ? 'Consider a time limit for ongoing admin access.' : 'Each grant names specific actions.'}
        </SummaryCard>
      )}
      {more && !wild && (
        <p className="notice" data-testid="inspector-no-wildcard">
          No wildcard grant to scope. {who.standing_admin_count ? `${who.standing_admin_count} standing admin grant${who.standing_admin_count === 1 ? '' : 's'} could move to time-boxed JIT.` : 'Every grant already names concrete actions.'}
        </p>
      )}
      <div className="lin-props-panel">
        <span className="lin-props-head">Properties</span>
        <dl className="lin-props">
          <div className="lin-prop">
            <dt className="lin-prop-k">{more ? 'Principal' : 'Account type'}</dt>
            <dd className="lin-prop-v">
              <span className="status-dot" data-tone={who.principal_type === 'ai_agent' ? 'accent' : 'neutral'} aria-hidden="true" />
              <span>{who.principal_type === 'ai_agent' ? 'AI agent' : 'Human'}</span>
            </dd>
          </div>
          <div className="lin-prop">
            <dt className="lin-prop-k">Status</dt>
            <dd className="lin-prop-v">
              <span className="status-dot" data-tone={statusTone} aria-hidden="true" />
              <span className="mono">{who.status}</span>
            </dd>
          </div>
          <div className="lin-prop">
            <dt className="lin-prop-k">Email</dt>
            <dd className="lin-prop-v">
              <span className="mono">{who.email}</span>
            </dd>
          </div>
          <div className="lin-prop">
            <dt className="lin-prop-k">{more ? 'Tenant' : 'Organization'}</dt>
            <dd className="lin-prop-v">
              <span className="mono">{who.tenant}</span>
            </dd>
          </div>
          <div className="lin-prop">
            <dt className="lin-prop-k">Risk score</dt>
            <dd className="lin-prop-v">
              <span className="status-dot" data-tone={riskTone} aria-hidden="true" />
              <span className="mono num">{who.risk_score}/100</span>
            </dd>
          </div>
          <div className="lin-prop">
            <dt className="lin-prop-k">Owner</dt>
            <dd className="lin-prop-v">
              <span className="mono">{who.owner_id ?? 'self'}</span>
            </dd>
          </div>
        </dl>
      </div>
      <Grants who={who} />
      {wild && synth && (
        <>
          <section className="drawer-section">
            <h3>Winning grant</h3>
            <ProvenanceLine label="Winning grant" p={{ layer: 'identity', policy: `${wild.system} grant ${wild.id}`, sid: wild.resource.split(/[:/]/).pop() || wild.id, index: 0, field: 'Action', pattern: wild.permission }} testId="inspector-provenance" />
          </section>
          <SynthesisBlock s={synth} prefix="inspector" />
        </>
      )}
      <div className="row">
        <button
          type="button"
          className="btn"
          onClick={() => {
            inspect(null);
            goTo('jit', { simulateIdentityId: who.id });
          }}
        >
          Test a request for {who.display_name}
        </button>
      </div>
    </>
  );
}

function Grants({ who }: { who: Identity }) {
  const more = useApp().detailLevel === 'more';
  return (
    <section className="drawer-section">
      <h3>Grants</h3>
      <div className="table-wrap" role="region" tabIndex={0} aria-label={`Current grants for ${who.display_name}`}>
        <table className="ledger">
          <thead>
            <tr>
              <th>Permission</th>
              <th>System</th>
              <th>Grant</th>
            </tr>
          </thead>
          <tbody>
            {who.entitlements.map((e) => (
              <tr key={e.id}>
                <td>
                  {more ? (
                    <>
                      <span className={`mono ${e.is_wildcard ? 'word-deny' : ''}`}>{e.permission}</span>
                      <span className="sub mono">{e.resource}</span>
                      {e.drift_reason && <span className="sub">{e.drift_reason}</span>}
                    </>
                  ) : e.is_wildcard ? 'Wildcard access' : `${e.privilege} access`}
                </td>
                <td>{e.system}</td>
                <td>
                  <span className="status-pill" data-status={e.grant_type}>
                    {more ? e.grant_type : e.grant_type === 'standing' ? 'Ongoing' : 'Temporary'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RequestProof({ request: r }: { request: JitRequest }) {
  const synth = useMemo(() => {
    if (!isWild(r.scope)) return null;
    return synthesize({ principalArn: `arn:aws:iam::210000000001:role/${r.identity_id}`, action: '', resource: r.resource, contextJson: '', durationHours: '1', approverId: '', principalStatus: 'active' }, r.scope);
  }, [r]);
  const cites = citationsFor(r.policy_decision, r.blocked_rules);
  const rules = rulesForRequest(r.blocked_rules);
  return (
    <>
      <div className="verdict" data-verdict={r.policy_decision === 'READY_FOR_HUMAN_GATE' ? 'ALLOW' : 'EXPLICIT_DENY'}>
        <span className="verdict-word">{r.status === 'approved' ? 'APPROVED' : r.status === 'denied' ? 'DENIED' : r.policy_decision}</span>
        <ul className="prose" style={{ margin: 0, paddingLeft: 18 }}>
          {r.reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
      <dl className="facts">
        <div>
          <dt>Scope</dt>
          <dd className="mono">{r.scope}</dd>
        </div>
        <div>
          <dt>Resource</dt>
          <dd className="mono">{r.resource}</dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd className="num">{r.requested_hours}h</dd>
        </div>
        <div>
          <dt>Rules</dt>
          <dd className="mono">{rules.length ? rules.join(', ') : 'none tripped'}</dd>
        </div>
      </dl>
      <p className="notice">
        Citations: {cites.map((c) => `${c.rule} (${c.refs.join(', ')})`).join('; ')}
      </p>
      {synth && (
        <>
          <section className="drawer-section">
            <h3>Offending statement</h3>
            <ProvenanceLine label="Offending statement" p={{ layer: 'identity', policy: `${r.system} request ${r.id}`, sid: r.requester_name, index: 0, field: 'Action', pattern: r.scope }} testId="inspector-provenance" />
          </section>
          <SynthesisBlock s={synth} prefix="inspector" />
        </>
      )}
    </>
  );
}

function RequestBody({ id }: { id: string }) {
  const { identities, goTo, inspect, detailLevel } = useApp();
  const r = identities?.jit_requests.find((x) => x.id === id);
  if (!r) return <p className="notice">Request not found.</p>;
  const who = identities?.identities.find((i) => i.id === r.identity_id);
  const rules = rulesForRequest(r.blocked_rules);
  const decision = {
    blocked: 'Blocked before human review', denied: 'Denied by reviewer',
    pending: 'Awaiting teammate approval', approved: 'Approved',
  }[r.status];
  return (
    <>
      {detailLevel === 'more' ? <RequestProof request={r} /> : (
        <>
          <SummaryCard title={decision} tone={r.status === 'approved' ? 'emerald' : r.status === 'pending' ? 'amber' : 'crimson'}>
            {r.justification} {rules.length > 0 && THEOREMS.find((t) => t.id === rules[0])?.summary}
          </SummaryCard>
          <Properties rows={[
            ['Requester', r.requester_name],
            ['System', r.system],
            ['Requested access', isWild(r.scope) ? 'Wildcard access' : r.scope],
            ['Duration', `${r.requested_hours} ${r.requested_hours === 1 ? 'hour' : 'hours'}`],
            ['Safety check', rules.map((rule) => ruleLabels[rule]).join(', ') || 'All passed'],
          ]} />
          {who && <Grants who={who} />}
        </>
      )}
      <div className="row">
        <button
          type="button"
          className="btn"
          onClick={() => {
            inspect(null);
            goTo('jit', { requestId: r.id });
          }}
        >
          Open at the human gate
        </button>
      </div>
    </>
  );
}

function ConnectorBody({ id }: { id: string }) {
  const { connectors, profileId } = useApp();
  const log = connectors?.connectors.find((c) => c.id === id) ?? null;
  const [res, setRes] = useState<ConnectorDebugResponse | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    api
      .debugConnector({ log_id: id, profile_id: profileId })
      .then((r) => alive && setRes(r))
      .catch((e) => alive && setErr(e instanceof ApiError ? e.message : 'Diagnosis failed.'));
    return () => {
      alive = false;
    };
  }, [id, profileId]);
  if (!log) return <p className="notice">Connector log not found.</p>;
  return (
    <>
      <dl className="facts">
        <div>
          <dt>Request</dt>
          <dd className="mono">
            {log.method} {log.endpoint}
          </dd>
        </div>
        <div>
          <dt>HTTP</dt>
          <dd className="num">{log.http_status}</dd>
        </div>
        <div>
          <dt>Observed</dt>
          <dd className="mono">{log.observed_at}</dd>
        </div>
      </dl>
      {err && (
        <p className="alert" role="alert">
          {err}
        </p>
      )}
      {res && (
        <>
          <div className="verdict" data-verdict={res.fault_category === 'healthy' ? 'ALLOW' : 'IMPLICIT_DENY'}>
            <span className="verdict-word">{res.fault_category}</span>
            <p>{res.summary}</p>
            <p className="notice">{res.root_cause}</p>
          </div>
          <section className="drawer-section">
            <h3>Remediation</h3>
            <ol style={{ margin: 0, paddingLeft: 20 }}>
              {res.remediation_steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="notice">{res.human_gate_note}</p>
          </section>
          <CodeBlock title="Read-only check" text={fixCommand(res, log)} testId="inspector-fix" />
        </>
      )}
    </>
  );
}

function RuleBody({ id }: { id: (typeof THEOREMS)[number]['id'] }) {
  const { identities, crosswalk, goTo, inspect, detailLevel } = useApp();
  const more = detailLevel === 'more';
  const t = THEOREMS.find((x) => x.id === id)!;
  const proof = proofFor(id, identities, crosswalk, detailLevel);
  const tally = ruleTallies(identities, crosswalk).find((x) => x.id === id)!;
  return (
    <>
      <div className="rule-stats">
        <div className="rule-stat" data-tone={tally.blocked ? 'crimson' : 'neutral'}>
          <span className="rule-stat-n num">{tally.blocked}</span>
          <span className="rule-stat-l">requests blocked</span>
        </div>
        <div className="rule-stat" data-tone={tally.drift ? 'amber' : 'neutral'}>
          <span className="rule-stat-n num">{tally.drift}</span>
          <span className="rule-stat-l">{more ? 'standing drift' : 'need review'}</span>
        </div>
        <div className="rule-stat" data-tone="emerald">
          <span className="rule-stat-n">Active</span>
          <span className="rule-stat-l">{more ? 'enforced pre-approval' : 'before approval'}</span>
        </div>
      </div>
      {more ? (
        <section className="drawer-section">
          <h3>{t.title}</h3>
          <p className="rule-spec" data-testid="rule-statement">
            {t.statement}
          </p>
        </section>
      ) : (
        <SummaryCard title="What this check does" tone="emerald">{t.summary}</SummaryCard>
      )}
      <section className="drawer-section">
        <h3>{more ? (proof.tripped ? 'Counterexample' : 'Invariant holds') : 'Workspace example'}</h3>
        <div className="proof-card" data-tripped={proof.tripped ? 'true' : 'false'} data-testid="rule-proof">
          {more && <span className="proof-label">{proof.tripped ? 'Counterexample.' : 'Holds.'} </span>}{proof.text}
        </div>
        {more && proof.subjects.length > 0 && (
          <div className="chips" aria-label="Refused requests">
            {proof.subjects.map((sid) => (
              <button key={sid} type="button" className="chip chip-btn mono" data-tone="crimson" onClick={() => inspect({ kind: 'request', id: sid })}>
                {sid}
              </button>
            ))}
          </div>
        )}
      </section>
      {more && (
        <section className="drawer-section">
          <h3>Framework references</h3>
          <div className="chips">
            {t.refs.map((r) => (
              <span key={r} className="chip" data-tone="accent">
                {r}
              </span>
            ))}
          </div>
        </section>
      )}
      <div className="row">
        <button
          type="button"
          className="btn"
          onClick={() => {
            inspect(null);
            goTo('evaluator');
          }}
        >
          Test this rule in the evaluator
        </button>
      </div>
    </>
  );
}

function ControlBody({ id }: { id: string }) {
  const { crosswalk } = useApp();
  const c = crosswalk?.controls.find((x) => x.control_id === id);
  if (!c) return <p className="notice">Control not found.</p>;
  return (
    <>
      <dl className="facts">
        <div>
          <dt>OSCAL id</dt>
          <dd className="mono">{c.oscal_id}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd className={`word ${c.status === 'pass' ? 'word-allow' : c.status === 'warn' ? 'word-warn' : 'word-deny'}`}>{c.status.toUpperCase()}</dd>
        </div>
        <div>
          <dt>Evidence</dt>
          <dd>
            {c.evidence.freshness}, {c.evidence.age_days} days old, expires {c.evidence.expires_at.slice(0, 10)}
          </dd>
        </div>
        <div>
          <dt>KRI</dt>
          <dd className="num">
            {c.check.kri_name}: {c.check.kri_value} (threshold {c.check.threshold})
          </dd>
        </div>
      </dl>
      <section className="drawer-section">
        <h3>Framework mappings</h3>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {Object.entries(c.mappings).map(([fw, ids]) => (
            <li key={fw}>
              {fw}: <span className="mono">{ids.join(', ') || 'n/a'}</span>
            </li>
          ))}
        </ul>
      </section>
      <CodeBlock title="Control check SQL" text={c.check.sql} testId="inspector-sql" />
      {c.check.failing_rows.length > 0 && (
        <section className="drawer-section">
          <h3>Failing rows</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {c.check.failing_rows.map((r) => (
              <li key={`${r.identity_id}-${r.detail}`}>
                <span className="mono">{r.identity_id}</span> {r.display_name}: {r.detail}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function titleFor(s: InspectorSubject, ctx: ReturnType<typeof useApp>): { kicker: string; title: string } {
  switch (s.kind) {
    case 'evaluation':
      if (ctx.detailLevel === 'less') return { kicker: 'Access request', title: 'Decision summary' };
      return { kicker: 'Policy evaluation', title: `${ctx.evaluation.verdict} ${ctx.evaluation.guardrails.length ? `(${ctx.evaluation.guardrails.map((g) => g.rule).join(', ')})` : ''}`.trim() };
    case 'identity':
      return { kicker: 'Identity', title: ctx.identities?.identities.find((i) => i.id === s.id)?.display_name ?? s.id };
    case 'request':
      return { kicker: ctx.detailLevel === 'more' ? 'JIT request' : 'Access request', title: s.id };
    case 'connector':
      return { kicker: 'Connector log', title: ctx.connectors?.connectors.find((c) => c.id === s.id)?.connector_name ?? s.id };
    case 'rule':
      if (ctx.detailLevel === 'less') return { kicker: 'Safety check', title: ruleLabels[s.id] };
      return { kicker: 'Guardrail invariant', title: `Rule ${s.id}` };
    case 'control':
      return { kicker: 'OSCAL control', title: `${s.id} ${ctx.crosswalk?.controls.find((c) => c.control_id === s.id)?.title ?? ''}`.trim() };
  }
}

export function Inspector({ subject, onClose }: { subject: InspectorSubject | null; onClose: () => void }) {
  const ctx = useApp();
  const { detailLevel, setDetailLevel } = ctx;
  const [last, setLast] = useState<InspectorSubject | null>(subject);
  useEffect(() => {
    if (subject) setLast(subject);
  }, [subject]);
  const shown = subject ?? last;
  let body: ReactNode = null;
  let head = { kicker: '', title: '' };
  if (shown) {
    head = titleFor(shown, ctx);
    body =
      shown.kind === 'evaluation' ? (
        <EvaluationBody />
      ) : shown.kind === 'identity' ? (
        <IdentityBody id={shown.id} />
      ) : shown.kind === 'request' ? (
        <RequestBody id={shown.id} />
      ) : shown.kind === 'connector' ? (
        <ConnectorBody id={shown.id} />
      ) : shown.kind === 'rule' ? (
        <RuleBody id={shown.id} />
      ) : (
        <ControlBody id={shown.id} />
      );
  }
  return (
    <Dialog.Root open={!!subject} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="drawer" data-testid="inspector" aria-describedby={undefined}>
          <header className="drawer-head glass">
            <div className="drawer-head-text">
              <span className="drawer-kicker">{head.kicker}</span>
              <Dialog.Title className="drawer-title" data-testid="inspector-title">
                {head.title}
              </Dialog.Title>
            </div>
            <Dialog.Close className="btn btn-quiet btn-icon" aria-label="Close inspector" data-testid="inspector-close">
              <IconClose />
            </Dialog.Close>
          </header>
          <div className="drawer-body" data-evaluation={shown?.kind === 'evaluation' && detailLevel === 'more'}>
            <button
              type="button"
              className="btn btn-accent-soft inspector-detail-toggle"
              data-testid="inspector-detail-toggle"
              onClick={() => setDetailLevel(detailLevel === 'less' ? 'more' : 'less')}
            >
              {detailLevel === 'less' ? 'Show technical proof' : 'Switch to plain-English summary'}
            </button>
            {body}
            {shown && <EvidenceSection />}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export { provenanceText };
