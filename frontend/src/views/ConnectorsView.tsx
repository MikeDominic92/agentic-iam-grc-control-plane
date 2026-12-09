import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Play, ShieldAlert, Stethoscope, Terminal } from 'lucide-react';
import { useApp } from '../state';
import { api, ApiError } from '../api/client';
import type { ConnectorDebugResponse, ConnectorLog } from '../api/types';
import { Tag } from '../components/Tag';
import { httpTone, severityTone } from '../lib/format';
import { evidenceSummary, fixCommand } from '../lib/connectorFix';
import { CopyButton } from '../components/CopyButton';

export function ConnectorsView() {
  const { connectors, focus, profileId, receipts } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [payloadText, setPayloadText] = useState('');
  const [result, setResult] = useState<ConnectorDebugResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const logs = connectors?.connectors ?? [];

  const run = useCallback(
    async (log: ConnectorLog | null, payload?: Record<string, unknown>) => {
      setBusy(true);
      setError('');
      try {
        const res = await api.debugConnector({ log_id: log?.id, payload, profile_id: profileId });
        setResult(res);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Diagnostics failed.');
      } finally {
        setBusy(false);
      }
    },
    [profileId],
  );

  const select = useCallback(
    (log: ConnectorLog) => {
      setSelectedId(log.id);
      setPayloadText(JSON.stringify(log.payload, null, 2));
      void run(log);
    },
    [run],
  );

  useEffect(() => {
    if (!logs.length) return;
    const target = logs.find((l) => l.id === focus.logId) ?? logs[0];
    select(target);
    // Re-run only when the profile data or focus target changes.
  }, [connectors, focus.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!connectors) return <p className="empty">Loading connector logs.</p>;
  const selected = logs.find((l) => l.id === selectedId) ?? null;

  const runPasted = () => {
    try {
      const parsed: unknown = JSON.parse(payloadText);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        setError('Payload must be a JSON object.');
        return;
      }
      void run(selected, parsed as Record<string, unknown>);
    } catch {
      setError('Payload is not valid JSON. Fix the syntax and run diagnostics again.');
    }
  };

  return (
    <div className="stack" data-testid="view-connectors">
      <header className="view-head">
        <h1 className="view-title">
          App Connections <span className="view-tech">Connector debugger</span>
        </h1>
        <p className="view-lede">
          Fourteen synthetic Okta SCIM, Entra ID, AWS IAM, and Drata sync payloads. Select one to isolate the fault, or paste a payload and run diagnostics.
        </p>
      </header>

      <div className="split">
        <section className="card surface-matte" aria-label="Connector sync logs">
          <div className="card-head">
            <h2 className="card-title">Sync payloads</h2>
            <span className="card-sub tabular-nums">{logs.length} logs</span>
          </div>
          <ul className="row-list scroll-list" data-testid="connector-list">
            {logs.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  className="row-btn"
                  aria-current={selectedId === l.id}
                  onClick={() => select(l)}
                  data-testid={`connector-${l.id}`}
                >
                  <span className="row-title">{l.connector_name}</span>
                  <span className="row-side">
                    <Tag tone={httpTone(l.http_status)} mono>
                      HTTP {l.http_status}
                    </Tag>
                  </span>
                  <span className="row-meta">
                    <Tag tone={severityTone(l.severity)}>{l.severity}</Tag>
                    <span>{l.headline}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="stack">
          <section className="card surface-matte" aria-label="Payload editor">
            <div className="card-head">
              <div>
                <h2 className="card-title">Payload</h2>
                {selected && (
                  <p className="card-sub mono" style={{ overflowWrap: 'anywhere' }}>
                    {selected.method} {selected.endpoint}
                  </p>
                )}
              </div>
            </div>
            <div className="card-pad stack-sm" style={{ paddingTop: 0 }}>
              <label className="field">
                <span className="sr-only">Connector payload JSON</span>
                <textarea
                  className="textarea mono"
                  rows={8}
                  spellCheck={false}
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  aria-label="Connector payload JSON"
                  data-testid="payload-editor"
                />
              </label>
              <button type="button" className="btn btn-primary" onClick={runPasted} disabled={busy} data-testid="run-diagnostics">
                <Play size={17} aria-hidden="true" />
                {busy ? 'Running' : 'Run Diagnostics'}
              </button>
              {error && (
                <p className="banner banner-block" role="alert">
                  {error}
                </p>
              )}
            </div>
          </section>

          <section className="card surface-matte" aria-label="Diagnosis" data-testid="diagnosis">
            {!result ? (
              <p className="empty">Select a payload to run diagnostics.</p>
            ) : (
              <div className="card-pad stack-sm">
                <div className="card-head" style={{ padding: 0 }}>
                  <div>
                    <h2 className="card-title">
                      <Stethoscope size={16} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
                      Fault category
                    </h2>
                    <p className="mono accent-ink" style={{ fontWeight: 700, fontSize: 16 }} data-testid="fault-category">
                      {result.fault_category}
                    </p>
                  </div>
                  <div className="row-meta">
                    <Tag tone={severityTone(result.severity)}>{result.severity}</Tag>
                    <Tag tone={httpTone(result.http_status)} mono>
                      HTTP {result.http_status}
                    </Tag>
                  </div>
                </div>
                <p className="prose">{result.summary}</p>
                <div className="fix-panel" data-testid="fix-panel">
                  <div className="fix-head">
                    <h3 className="field-label">Fix command / API check</h3>
                    <div className="action-row">
                      <CopyButton getText={() => fixCommand(result, selected)} testId="copy-fix-command" icon={<Terminal size={15} aria-hidden="true" />}>
                        Copy Fix Command / API Check
                      </CopyButton>
                      <CopyButton
                        getText={() => evidenceSummary(result, selected, receipts?.head_hash)}
                        testId="copy-evidence-summary"
                        icon={<ClipboardList size={15} aria-hidden="true" />}
                      >
                        Copy Evidence Summary
                      </CopyButton>
                    </div>
                  </div>
                  <pre className="code-block" data-testid="fix-command">
                    {fixCommand(result, selected)}
                  </pre>
                </div>
                <div>
                  <h3 className="field-label">Root cause</h3>
                  <p className="prose small">{result.root_cause}</p>
                </div>
                <div>
                  <h3 className="field-label">Extracted evidence fields</h3>
                  <dl className="kv inset card-pad">
                    {result.evidence_fields.map((f) => (
                      <div key={f.field}>
                        <dt className="mono">{f.field}</dt>
                        <dd className="mono small tabular-nums" style={{ overflowWrap: 'anywhere' }}>
                          {f.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <div>
                  <h3 className="field-label">Remediation checklist</h3>
                  <ol className="steps" data-testid="remediation-steps">
                    {result.remediation_steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </div>
                <div className="row-meta">
                  <span className="field-label">Mapped NIST controls</span>
                  {result.mapped_controls.map((c) => (
                    <Tag key={c} tone="outline" mono>
                      {c}
                    </Tag>
                  ))}
                </div>
                <div className="banner banner-warn" data-testid="human-gate-note">
                  <strong>
                    <ShieldAlert size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
                    Human Gate Notice {result.safe_for_auto_fix ? '(read only re-sync eligible)' : ''}
                  </strong>
                  <p className="small">{result.human_gate_note}</p>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
