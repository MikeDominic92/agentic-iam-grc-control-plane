import { useEffect, useState } from 'react';
import { Database, Download, FileSignature, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useApp } from '../state';
import { api, ApiError } from '../api/client';
import type { EvidenceExportResponse } from '../api/types';
import { Tag } from '../components/Tag';
import { downloadText, fmtDate, freshnessTone, short } from '../lib/format';

export function CrosswalkView() {
  const { crosswalk, focus, profileId, goTo, refresh } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bundle, setBundle] = useState<EvidenceExportResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (focus.controlId) setSelectedId(focus.controlId);
  }, [focus.nonce, focus.controlId]);

  useEffect(() => {
    setBundle(null);
  }, [profileId]);

  if (!crosswalk) return <p className="empty">Loading control crosswalk.</p>;
  const { summary, frameworks, controls } = crosswalk;
  const selected = controls.find((c) => c.control_id === selectedId) ?? controls.find((c) => c.status !== 'pass') ?? controls[0];

  const exportPack = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.exportEvidence({ profile_id: profileId, approver: 'grc-reviewer' });
      setBundle(res);
      await refresh(['receipts', 'health']);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const blocked = summary.questionnaire_claim_status === 'BLOCKED';

  return (
    <div className="stack" data-testid="view-crosswalk">
      <header className="view-head">
        <h1 className="view-title">
          Audit Proof <span className="view-tech">Crosswalk and evidence</span>
        </h1>
        <p className="view-lede">
          Fifteen NIST 800-53 anchored OSCAL controls mapped across six frameworks, with evidence freshness gating every customer questionnaire claim.
        </p>
      </header>

      <div className={`banner ${blocked ? 'banner-block' : 'banner-pass'}`} data-testid="claim-banner" role="status">
        <strong>
          {blocked ? (
            <>
              <ShieldAlert size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
              Questionnaire claims BLOCKED by stale evidence
            </>
          ) : (
            <>
              <ShieldCheck size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
              Questionnaire claims CLEAR
            </>
          )}
        </strong>
        <p className="small tabular-nums">
          {blocked
            ? `Expired evidence on ${summary.blocked_control_ids.join(', ')} automatically blocks affirmative answers until it is re-collected.`
            : 'All mapped evidence is inside its freshness window.'}{' '}
          {summary.fresh} fresh · {summary.expiring} expiring · {summary.expired} expired · as of {fmtDate(summary.as_of)}
        </p>
      </div>

      <section className="card surface-matte" aria-label="Control crosswalk matrix">
        <div className="card-head">
          <h2 className="card-title">6-Framework OSCAL Crosswalk</h2>
          <span className="card-sub tabular-nums">
            {summary.controls} controls · {summary.mappings} mappings · {summary.failing} failing
          </span>
        </div>
        <div className="table-wrap">
          <table className="data-table" data-testid="crosswalk-table">
            <thead>
              <tr>
                <th scope="col">Control</th>
                {frameworks.map((f) => (
                  <th key={f.id} scope="col">
                    {f.name}
                  </th>
                ))}
                <th scope="col">Evidence</th>
                <th scope="col">Check</th>
              </tr>
            </thead>
            <tbody>
              {controls.map((c) => (
                <tr key={c.control_id} className={selected?.control_id === c.control_id ? 'is-selected' : ''}>
                  <th scope="row">
                    <button
                      type="button"
                      className="cell-btn"
                      onClick={() => setSelectedId(c.control_id)}
                      aria-pressed={selected?.control_id === c.control_id}
                      data-testid={`control-${c.control_id}`}
                    >
                      <span className="mono">{c.control_id}</span>
                      <span className="xsmall ink-secondary" style={{ display: 'block', fontWeight: 400 }}>
                        {c.title}
                      </span>
                    </button>
                  </th>
                  {frameworks.map((f) => {
                    const codes = c.mappings[f.id] ?? [];
                    return (
                      <td key={f.id}>
                        {codes.length ? (
                          <span className="map-codes">
                            {codes.map((code) => (
                              <span key={code} className="map-code mono">
                                {code}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="map-none">Not mapped</span>
                        )}
                      </td>
                    );
                  })}
                  <td>
                    <Tag tone={freshnessTone(c.evidence.freshness)}>
                      {c.evidence.freshness[0].toUpperCase() + c.evidence.freshness.slice(1)}
                    </Tag>
                    <span className="xsmall ink-secondary tabular-nums" style={{ display: 'block', marginTop: 4 }}>
                      {c.evidence.age_days}d · {c.evidence.drata_status}
                    </span>
                  </td>
                  <td>
                    <Tag tone={c.status === 'pass' ? 'pass' : c.status === 'warn' ? 'warn' : 'block'}>{c.status.toUpperCase()}</Tag>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="split-even split">
        <section className="card surface-matte" aria-label="CCM SQL check and KRI drill-down" data-testid="ccm-panel">
          {selected && (
            <div className="card-pad stack-sm">
              <div className="card-head" style={{ padding: 0 }}>
                <div>
                  <h2 className="card-title">
                    <Database size={16} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
                    CCM Check · <span className="mono">{selected.control_id}</span>
                  </h2>
                  <p className="card-sub">
                    {selected.title} · OSCAL <span className="mono">{selected.oscal_id}</span>
                  </p>
                </div>
                <Tag tone={selected.status === 'pass' ? 'pass' : selected.status === 'warn' ? 'warn' : 'block'}>{selected.status.toUpperCase()}</Tag>
              </div>
              <dl className="kv">
                <div>
                  <dt>KRI</dt>
                  <dd>{selected.check.kri_name}</dd>
                </div>
                <div>
                  <dt>Value / threshold</dt>
                  <dd className="tabular-nums">
                    {selected.check.kri_value} / {selected.check.threshold}
                  </dd>
                </div>
                <div>
                  <dt>Evidence source</dt>
                  <dd>{selected.evidence.source}</dd>
                </div>
                <div>
                  <dt>Evidence expires</dt>
                  <dd className="tabular-nums">{fmtDate(selected.evidence.expires_at)}</dd>
                </div>
              </dl>
              <pre className="code-block" data-testid="ccm-sql">
                <code>{selected.check.sql}</code>
              </pre>
              <h3 className="field-label">Failing source rows</h3>
              {selected.check.failing_rows.length === 0 ? (
                <p className="notice">No failing rows. The control check passes.</p>
              ) : (
                <ul className="row-list inset" data-testid="failing-rows">
                  {selected.check.failing_rows.map((r) => (
                    <li key={`${r.identity_id}-${r.system}-${r.detail}`}>
                      <button
                        type="button"
                        className="row-btn"
                        onClick={() => goTo('entitlements', { identityId: r.identity_id })}
                      >
                        <span className="row-title">{r.display_name}</span>
                        <span className="row-side mono small">{r.identity_id}</span>
                        <span className="row-meta">
                          <span>{r.system}</span>
                          <span>{r.detail}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <section className="card surface-matte" aria-label="Signed auditor evidence pack" data-testid="evidence-panel">
          <div className="card-pad stack-sm">
            <h2 className="card-title">
              <FileSignature size={16} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
              Signed Auditor Evidence Pack
            </h2>
            <p className="prose small ink-secondary">
              Bundles every control, mapping, freshness verdict, and the receipt chain head into a SHA-256 signed JSON and Markdown pack.
            </p>
            <button type="button" className="btn btn-primary" onClick={exportPack} disabled={busy} data-testid="export-evidence">
              <FileSignature size={17} aria-hidden="true" />
              {busy ? 'Signing' : 'Export Signed Auditor Evidence Pack'}
            </button>
            {error && (
              <p className="banner banner-block" role="alert">
                {error}
              </p>
            )}
            {bundle && (
              <div className="stack-sm" data-testid="evidence-result">
                <dl className="kv">
                  <div>
                    <dt>Bundle</dt>
                    <dd className="mono small">{bundle.bundle_id}</dd>
                  </div>
                  <div>
                    <dt>Claim status</dt>
                    <dd>
                      <Tag tone={bundle.questionnaire_claim_status === 'CLEAR' ? 'pass' : 'block'} testId="bundle-claim-status">
                        {bundle.questionnaire_claim_status}
                      </Tag>
                    </dd>
                  </div>
                  <div>
                    <dt>Controls included</dt>
                    <dd className="tabular-nums">{bundle.controls_included}</dd>
                  </div>
                  <div>
                    <dt>Receipt</dt>
                    <dd className="mono small tabular-nums">
                      #{bundle.receipt.seq} {short(bundle.receipt.receipt_hash, 12)}
                    </dd>
                  </div>
                </dl>
                <div>
                  <span className="field-label">bundle_sha256</span>
                  <p className="hash tabular-nums" style={{ overflowWrap: 'anywhere' }} data-testid="bundle-sha">
                    {bundle.bundle_sha256}
                  </p>
                </div>
                <pre className="code-block" style={{ maxHeight: 180 }} data-testid="bundle-json-preview">
                  <code>{JSON.stringify(bundle.json_bundle, null, 2).slice(0, 1600)}</code>
                </pre>
                <pre className="code-block" style={{ maxHeight: 160 }}>
                  <code>{bundle.markdown_report.slice(0, 1200)}</code>
                </pre>
                <div className="action-row">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => downloadText(`${bundle.bundle_id}.json`, JSON.stringify(bundle.json_bundle, null, 2), 'application/json')}
                    data-testid="download-json"
                  >
                    <Download size={17} aria-hidden="true" />
                    Download .json
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => downloadText(`${bundle.bundle_id}.md`, bundle.markdown_report, 'text/markdown')}
                    data-testid="download-md"
                  >
                    <Download size={17} aria-hidden="true" />
                    Download .md
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
