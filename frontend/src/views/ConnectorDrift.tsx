import { useEffect, useMemo, useState } from 'react';
import { useApp, type RemediationState } from '../state';
import { mockApi } from '../api/mockEngine';
import type { ConnectorDebugResponse } from '../api/types';
import { PageHeader } from './AccessRiskLedger';

const PROVIDER_LABEL: Record<string, string> = { okta: 'Okta', entra: 'Entra ID', aws: 'AWS IAM', drata: 'Drata' };

const REMEDIATION_LABEL: Record<RemediationState, string> = {
  open: 'Open',
  'fix-applied': 'Fix applied',
  'risk-accepted': 'Risk accepted',
};

type Diagnosis = { ok: true; res: ConnectorDebugResponse } | { ok: false; error: string };

/** Pure, synchronous diagnosis of pasted payloads so every keystroke updates without a round trip. */
function diagnosePayload(text: string, logId: string | null): Diagnosis {
  if (!text.trim()) return { ok: false, error: 'Payload is empty. Paste a connector response body as a JSON object.' };
  if (text.length > 50_000) return { ok: false, error: `Payload is ${text.length.toLocaleString('en-US')} characters; the limit is 50,000.` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `Not valid JSON: ${(e as Error).message}` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ok: false, error: 'Payload must be a JSON object.' };
  try {
    return { ok: true, res: mockApi.debug({ log_id: logId ?? undefined, payload: parsed as Record<string, unknown> }) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function ConnectorDrift() {
  const { connectors, focus, inspect, filter, remediation, setRemediation } = useApp();
  const logs = useMemo(() => {
    const all = connectors?.connectors ?? [];
    const q = filter.trim().toLowerCase();
    return q ? all.filter((l) => `${l.id} ${l.connector_name} ${l.headline} ${l.http_status} ${l.provider}`.toLowerCase().includes(q)) : all;
  }, [connectors, filter]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [text, setText] = useState('');

  const selected = connectors?.connectors.find((l) => l.id === selectedId) ?? null;

  useEffect(() => {
    const all = connectors?.connectors ?? [];
    if (!all.length) return;
    const target = all.find((l) => l.id === focus.logId) ?? all[0];
    setSelectedId(target.id);
    setText(JSON.stringify(target.payload, null, 2));
  }, [connectors, focus.nonce, focus.logId]);

  const diag = useMemo(() => diagnosePayload(text, selectedId), [text, selectedId]);

  if (!connectors) return <p className="notice">Opening connector logs.</p>;

  return (
    <article className="folio" data-testid="view-connectors">
      <PageHeader title="Connector Drift" fallback="Fourteen synthetic Okta, Entra ID, AWS IAM, and Drata sync responses, each diagnosed deterministically." />

      <div className="statstrip" aria-label="Connector health by provider" data-testid="connector-health">
        {(['okta', 'entra', 'aws', 'drata'] as const).map((prov) => {
          const mine = connectors.connectors.filter((c) => c.provider === prov);
          const failing = mine.filter((c) => c.http_status >= 400).length;
          const tone = failing === 0 ? 'emerald' : failing === mine.length ? 'crimson' : 'amber';
          return (
            <div key={prov} className="statbox" data-tone={tone}>
              <span className="statbox-top">
                <span className="statbox-name">{PROVIDER_LABEL[prov]}</span>
                <span className="badge" data-tone={tone}>
                  <span className="status-dot" data-tone={tone} aria-hidden="true" />
                  {failing === 0 ? 'Healthy' : failing === mine.length ? 'Failing' : 'Degraded'}
                </span>
              </span>
              <span className="statbox-n num">
                {mine.length - failing}/{mine.length}
              </span>
              <span className="statbox-l">syncs healthy</span>
            </div>
          );
        })}
      </div>

      <section className="card section" aria-labelledby="logs-title">
        <div className="section-head">
          <h2 className="section-title" id="logs-title">
            Sync log ledger
          </h2>
          <span className="section-note num">{logs.length} logs</span>
        </div>
        <div className="table-wrap" role="region" tabIndex={0} aria-label="Sync log ledger table">
          <table className="ledger" data-testid="connector-ledger">
            <thead>
              <tr>
                <th>Connector</th>
                <th className="num">HTTP</th>
                <th className="hide-sm">Severity</th>
                <th>Remediation</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} aria-selected={selectedId === l.id}>
                  <td>
                    <button
                      type="button"
                      className="row-link"
                      onClick={() => {
                        setSelectedId(l.id);
                        setText(JSON.stringify(l.payload, null, 2));
                        inspect({ kind: 'connector', id: l.id });
                      }}
                      data-testid={`connector-${l.id}`}
                    >
                      {l.connector_name}
                    </button>
                    <span className="sub">{l.headline}</span>
                  </td>
                  <td className="num">
                    <span className="http-badge num" data-ok={l.http_status < 400 ? 'true' : 'false'}>
                      {l.http_status}
                    </span>
                  </td>
                  <td className="hide-sm">
                    <span className="status-pill" data-status={`sev-${l.severity}`}>
                      {l.severity}
                    </span>
                  </td>
                  <td>
                    <label className="sr-only" htmlFor={`rem-${l.id}`}>
                      Remediation state for {l.connector_name}
                    </label>
                    <select
                      id={`rem-${l.id}`}
                      className="select"
                      value={remediation[l.id] ?? 'open'}
                      onChange={(e) => setRemediation(l.id, e.target.value as RemediationState)}
                      data-testid={`remediation-${l.id}`}
                    >
                      {(Object.keys(REMEDIATION_LABEL) as RemediationState[]).map((k) => (
                        <option key={k} value={k}>
                          {REMEDIATION_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="two-col">
        <section className="card section" aria-labelledby="payload-title">
          <div className="section-head">
            <h2 className="section-title" id="payload-title">
              Payload
            </h2>
            {selected && <span className="section-note mono">{selected.method} {selected.endpoint.slice(0, 64)}</span>}
          </div>
          <label className="sr-only" htmlFor="payload-editor">
            Connector payload JSON
          </label>
          <textarea
            id="payload-editor"
            className="textarea"
            rows={16}
            value={text}
            onInput={(e) => setText(e.currentTarget.value)}
            onChange={() => undefined}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!diag.ok}
            data-testid="payload-editor"
          />
        </section>
        <section className="card section" aria-labelledby="diag-title" aria-live="polite" data-testid="diagnosis">
          <div className="section-head">
            <h2 className="section-title" id="diag-title">
              Diagnosis
            </h2>
          </div>
          {diag.ok ? (
            <div className="verdict" data-verdict={diag.res.fault_category === 'healthy' ? 'ALLOW' : 'IMPLICIT_DENY'}>
              <span className="verdict-word" data-testid="fault-category">
                {diag.res.fault_category}
              </span>
              <p>{diag.res.summary}</p>
              <p className="notice">{diag.res.root_cause}</p>
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                {diag.res.remediation_steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <p className="notice">Mapped controls: {diag.res.mapped_controls.join(', ')}</p>
            </div>
          ) : (
            <p className="alert" role="alert" data-testid="payload-error">
              {diag.error}
            </p>
          )}
        </section>
      </div>
    </article>
  );
}
