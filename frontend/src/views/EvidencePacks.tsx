import { useMemo } from 'react';
import { useApp } from '../state';
import { HONESTY_NOTICE } from '../lib/evidenceZip';
import { CodeBlock } from '../components/CodeBlock';
import { PageHeader } from './AccessRiskLedger';

export function SignedZipPanel() {
  const { exportZip, zip, zipBusy, zipError } = useApp();
  return (
    <section className="card section" aria-labelledby="zip-title" data-testid="zip-panel">
      <div className="section-head">
        <h2 className="section-title" id="zip-title">
          Signed evidence ZIP
        </h2>
        <button type="button" className="btn btn-primary" onClick={() => void exportZip()} disabled={zipBusy} data-testid="evidence-export-zip">
          {zipBusy ? 'Signing' : 'Export Signed ZIP'}
        </button>
      </div>
      <p className="prose">
        <code>manifest.json</code> is RFC 8785 canonical JSON with the SHA-256 of every input, the current verdict, the OSCAL 1.2.1 mapping, and the evidence freshness window. It is signed with an
        Ed25519 key generated in this browser (ECDSA P-256 where Ed25519 is missing) and packed with a fixed timestamp, so unchanged state exports the same bytes. <code>verify.html</code> inside the
        archive checks everything offline.
      </p>
      <p className="notice notice-strong" data-testid="honesty-notice">
        {HONESTY_NOTICE}
      </p>
      {zipError && (
        <p className="alert" role="alert" data-testid="zip-error">
          {zipError}
        </p>
      )}
      {zip && (
        <div className="section" style={{ gap: 10 }} data-testid="zip-result" data-zip-sha256={zip.zipSha256}>
          <dl className="facts">
            <div>
              <dt>Signature</dt>
              <dd className="mono">{zip.alg}</dd>
            </div>
            <div>
              <dt>Key thumbprint</dt>
              <dd className="mono">{zip.keyThumbprint.slice(0, 24)}</dd>
            </div>
            <div>
              <dt>Archive</dt>
              <dd className="mono">{zip.filename}</dd>
            </div>
          </dl>
          <CodeBlock title="ZIP SHA-256" text={zip.zipSha256} testId="zip-sha" />
          <CodeBlock title="manifest.json SHA-256" text={zip.manifestSha256} testId="manifest-sha" />
          <div className="table-wrap" role="region" tabIndex={0} aria-label="Bundle input hashes">
            <table className="ledger" data-testid="zip-files">
              <thead>
                <tr>
                  <th>Input</th>
                  <th className="num">Bytes</th>
                  <th>SHA-256</th>
                </tr>
              </thead>
              <tbody>
                {zip.files.map((f) => (
                  <tr key={f.path}>
                    <td className="mono">{f.path}</td>
                    <td className="num">{f.bytes}</td>
                    <td className="mono" style={{ overflowWrap: 'anywhere' }}>
                      {f.sha256}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export function EvidencePacks() {
  const { crosswalk, filter, inspect } = useApp();
  const controls = useMemo(() => {
    const all = crosswalk?.controls ?? [];
    const q = filter.trim().toLowerCase();
    return q ? all.filter((c) => `${c.control_id} ${c.title} ${c.family} ${c.status} ${c.evidence.freshness}`.toLowerCase().includes(q)) : all;
  }, [crosswalk, filter]);
  if (!crosswalk) return <p className="notice">Opening the OSCAL crosswalk.</p>;
  const { summary, frameworks } = crosswalk;
  const blocked = summary.questionnaire_claim_status === 'BLOCKED';
  return (
    <article className="folio" data-testid="view-crosswalk">
      <PageHeader title="OSCAL Evidence Packs" fallback="Fifteen NIST SP 800-53 controls mapped across six frameworks, with freshness gating every claim." />

      <div className="statstrip" aria-label="Evidence freshness">
        {[
          { label: 'Fresh evidence', n: summary.fresh, tone: 'emerald' },
          { label: 'Expiring soon', n: summary.expiring, tone: 'amber' },
          { label: 'Expired, claims blocked', n: summary.expired, tone: 'crimson' },
          { label: 'Framework mappings', n: summary.mappings, tone: 'accent' },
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

      <div className="verdict" data-verdict={blocked ? 'EXPLICIT_DENY' : 'ALLOW'} data-testid="claim-banner">
        <span className="verdict-word">Questionnaire claims {summary.questionnaire_claim_status}</span>
        <p className="num">
          {blocked ? `Expired evidence on ${summary.blocked_control_ids.join(', ')} blocks affirmative answers until it is re-collected. ` : 'All mapped evidence is inside its window. '}
          {summary.fresh} fresh, {summary.expiring} expiring, {summary.expired} expired, as of {summary.as_of.slice(0, 10)}.
        </p>
      </div>

      <SignedZipPanel />

      <section className="card section" aria-labelledby="cw-title">
        <div className="section-head">
          <h2 className="section-title" id="cw-title">
            Control crosswalk
          </h2>
          <span className="section-note num">
            {controls.length} controls, {frameworks.length} frameworks, {summary.mappings} mappings
          </span>
        </div>
        <div className="table-wrap" role="region" tabIndex={0} aria-label="Control crosswalk table">
          <table className="ledger" data-testid="crosswalk-table">
            <thead>
              <tr>
                <th>Control</th>
                <th>Status</th>
                <th>Evidence</th>
                {frameworks
                  .filter((f) => f.id !== 'NIST 800-53')
                  .map((f) => (
                    <th key={f.id} className="hide-sm" title={`${f.name} ${f.version}`}>
                      {f.id}
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {controls.map((c) => (
                <tr key={c.control_id}>
                  <td>
                    <button type="button" className="row-link" onClick={() => inspect({ kind: 'control', id: c.control_id })} data-testid={`control-${c.control_id}`}>
                      {c.control_id}
                    </button>
                    <span className="sub">{c.title}</span>
                  </td>
                  <td>
                    <span className="status-pill" data-status={`ctl-${c.status}`}>
                      {c.status.toUpperCase()}
                    </span>
                  </td>
                  <td>
                    <span className="status-pill" data-status={`ev-${c.evidence.freshness}`}>
                      {c.evidence.freshness}
                    </span>{' '}
                    <span className="sub num">{c.evidence.age_days}d</span>
                  </td>
                  {frameworks
                    .filter((f) => f.id !== 'NIST 800-53')
                    .map((f) => (
                      <td key={f.id} className="mono hide-sm">
                        {(c.mappings[f.id] ?? c.mappings[f.name] ?? []).join(', ') || 'n/a'}
                      </td>
                    ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </article>
  );
}
