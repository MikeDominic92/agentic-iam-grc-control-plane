import { useApp } from '../state';
import { BitemporalReplay } from '../components/BitemporalReplay';
import { Claim, ClaimTable } from '../components/Claims';
import { PageHeader } from './AccessRiskLedger';

const STAGES: Array<{ name: string; body: string; code: string }> = [
  { name: 'Identity graph', body: '25 synthetic principals, 7 of them AI agents, with 60 grants across Okta, Entra ID, AWS IAM, and Drata.', code: 'backend/app/services/identity_graph.py' },
  { name: 'Policy evaluator', body: 'The AWS eight-step order runs in the browser on any IAM JSON you type; the same guardrails run server side.', code: 'frontend/src/lib/iamEvaluator.ts' },
  { name: 'Guardrails SOD-001 to SOD-006', body: 'Wildcards, durations over 4 hours, self approval, departed principals, cross-tenant tokens, and stale evidence are refused before a human sees them.', code: 'backend/app/guardrails/agentic_policy.py' },
  { name: 'Human gate', body: 'Only a named human may approve, for at most 4 hours, and revocation is scheduled when the grant is written.', code: 'backend/app/services/jit_governor.py' },
  { name: 'Receipt chain', body: 'Every evaluation, decision, export, and reset appends SHA-256(prev_hash, canonical body) from a 64-zero genesis.', code: 'backend/app/receipts.py' },
  { name: 'Evidence pack', body: 'JCS manifest, Ed25519 signature, inputs, and an offline verify.html, packed deterministically.', code: 'frontend/src/lib/evidenceZip.ts' },
];

export function AuditProof() {
  const { receipts, verifyChain, verifiedAt, freshSeq } = useApp();
  const rows = (receipts?.receipts ?? []).slice().reverse();
  return (
    <article className="folio" data-testid="view-architecture">
      <PageHeader title="Architecture & Audit Proof">
        <p className="standfirst">
          <Claim k="eval_pass" /> golden cases pass in CI with a <Claim k="wildcard_escalation_leak_rate" /> wildcard escalation leak rate, and every state change in this browser is a link in a
          SHA-256 chain you can recompute below.
        </p>
      </PageHeader>
      <BitemporalReplay />

      <section className="card section" aria-labelledby="flow-title">
        <div className="section-head">
          <h2 className="section-title" id="flow-title">
            Control flow
          </h2>
        </div>
        <ol className="flow">
          {STAGES.map((s) => (
            <li key={s.name}>
              <h3 className="sub-title">{s.name}</h3>
              <p className="prose">{s.body}</p>
              <p className="mono sub">{s.code}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="card section" aria-labelledby="claims-title">
        <div className="section-head">
          <h2 className="section-title" id="claims-title">
            Verified claims
          </h2>
          <span className="section-note">Read from claims.json; a pytest parity check fails CI if README, claims, and golden results drift.</span>
        </div>
        <div style={{ maxWidth: 560 }}>
          <ClaimTable />
        </div>
      </section>

      <section className="card section" aria-labelledby="receipts-title" data-testid="receipt-table-section">
        <div className="section-head">
          <h2 className="section-title" id="receipts-title">
            Receipt chain
          </h2>
          <div className="row">
            <span className={`vpill ${receipts?.valid ? 'word-allow' : 'word-deny'}`} data-testid="proof-chain-status">
              {receipts ? (receipts.valid ? 'VERIFIED' : 'BROKEN') : 'CHECKING'}
            </span>
            <button type="button" className="btn btn-sm" onClick={() => void verifyChain()} data-testid="proof-verify-chain">
              Recompute from genesis
            </button>
          </div>
        </div>
        {verifiedAt && receipts && (
          <p className="notice num" data-testid="proof-verify-result">
            {receipts.count} receipts recomputed from genesis at {verifiedAt.slice(11, 19)} UTC: {receipts.valid ? 'every link matches' : 'a link does not match'}. Head{' '}
            <span className="mono">{receipts.head_hash}</span>
          </p>
        )}
        <div className="table-wrap" role="region" tabIndex={0} aria-label="Receipt chain table">
          <table className="ledger" data-testid="receipt-table">
            <thead>
              <tr>
                <th className="num">Seq</th>
                <th>Event</th>
                <th className="hide-sm">Actor</th>
                <th>Previous to receipt hash</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.seq} aria-selected={r.seq === freshSeq}>
                  <td className="num">{r.seq}</td>
                  <td className="mono">{r.event_type}</td>
                  <td className="mono hide-sm">{r.actor}</td>
                  <td className="mono" style={{ overflowWrap: 'anywhere' }}>
                    {r.prev_hash.slice(0, 16)} {'->'} {r.receipt_hash.slice(0, 16)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </article>
  );
}
