import { useMemo } from 'react';
import { useApp } from '../state';
import { THEOREMS, proofFor } from '../lib/guardrails';

export function Standfirst({ fallback }: { fallback: string }) {
  const { profile } = useApp();
  return (
    <p className="standfirst" data-testid="standfirst">
      {profile?.headline ?? fallback}
    </p>
  );
}

export function TheoremBlocks() {
  const { identities, crosswalk, inspect } = useApp();
  return (
    <div className="theorems" data-testid="theorems">
      {THEOREMS.map((t) => {
        const proof = proofFor(t.id, identities, crosswalk);
        return (
          <button
            key={t.id}
            type="button"
            className="theorem"
            data-tripped={proof.tripped ? 'true' : 'false'}
            onClick={() => inspect({ kind: 'rule', id: t.id })}
            data-testid={`theorem-${t.id}`}
          >
            <span className="theorem-label smallcaps">Rule {t.id}</span>
            <span className="theorem-title">{t.title}</span>
            <span className="theorem-body">{t.statement}</span>
            <span className="proof">
              <span className="proof-label">{proof.tripped ? 'Counterexample.' : 'Holds.'}</span>
              <span className={proof.tripped ? 'hl' : undefined}>{proof.text}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function AccessRiskLedger() {
  const { identities, filter, inspect } = useApp();
  const rows = useMemo(() => {
    if (!identities) return [];
    const q = filter.trim().toLowerCase();
    return identities.identities
      .filter((i) => !q || `${i.display_name} ${i.email} ${i.department} ${i.title} ${i.id} ${i.status} ${i.entitlements.map((e) => e.permission).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => b.risk_score - a.risk_score || a.id.localeCompare(b.id));
  }, [identities, filter]);

  if (!identities) return <p className="notice">Opening the access ledger.</p>;
  const s = identities.summary;

  return (
    <article className="folio" data-testid="view-entitlements">
      <header className="folio-head">
        <h1 className="folio-title">Access Risk Ledger</h1>
        <Standfirst fallback="Every grant in this vault is time-boxed, approved by a named human, and written to a SHA-256 receipt chain." />
      </header>

      <dl className="ledger-summary" aria-label="Ledger totals">
        <div>
          <dt>Identities</dt>
          <dd data-testid="kpi-identities">{s.identities}</dd>
        </div>
        <div>
          <dt>AI agents</dt>
          <dd>{s.ai_agents}</dd>
        </div>
        <div>
          <dt>Grants</dt>
          <dd data-testid="kpi-entitlements">{s.entitlements}</dd>
        </div>
        <div>
          <dt>Wildcard</dt>
          <dd className={s.wildcard_grants ? 'is-hot' : ''}>{s.wildcard_grants}</dd>
        </div>
        <div>
          <dt>Standing admin</dt>
          <dd className={s.standing_admins ? 'is-hot' : ''}>{s.standing_admins}</dd>
        </div>
        <div>
          <dt>Terminated, still active</dt>
          <dd className={s.terminated_active ? 'is-hot' : ''}>{s.terminated_active}</dd>
        </div>
      </dl>

      <section className="section" aria-labelledby="inv-title">
        <div className="section-head">
          <h2 className="section-title" id="inv-title">
            Guardrail invariants
          </h2>
          <span className="section-note">Each rule is checked before any human can approve. Select one for its proof.</span>
        </div>
        <TheoremBlocks />
      </section>

      <section className="section" aria-labelledby="ledger-title">
        <div className="section-head">
          <h2 className="section-title" id="ledger-title">
            Identity ledger
          </h2>
          <span className="section-note num" data-testid="identity-count">
            {rows.length} of {identities.identities.length} shown, highest risk first
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="notice">No identity matches the filter.</p>
        ) : (
          <div className="table-wrap" role="region" tabIndex={0} aria-label="Identity ledger table">
            <table className="ledger" data-testid="identity-ledger">
              <thead>
                <tr>
                  <th>Identity</th>
                  <th className="hide-sm">Kind</th>
                  <th>Status</th>
                  <th className="num">Grants</th>
                  <th className="num">Wildcard</th>
                  <th className="num hide-sm">Standing admin</th>
                  <th className="num">Risk</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <button type="button" className="row-link" onClick={() => inspect({ kind: 'identity', id: i.id })} data-testid={`identity-${i.id}`}>
                        {i.display_name}
                      </button>
                      <span className="sub">{i.title}</span>
                    </td>
                    <td className="hide-sm">{i.principal_type === 'ai_agent' ? 'AI agent' : 'Human'}</td>
                    <td className={`word ${i.status === 'active' ? 'word-muted' : 'word-deny'}`}>{i.status}</td>
                    <td className="num">{i.entitlement_count}</td>
                    <td className={`num ${i.wildcard_count ? 'word-deny' : ''}`}>{i.wildcard_count}</td>
                    <td className="num hide-sm">{i.standing_admin_count}</td>
                    <td className="num">{i.risk_score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </article>
  );
}
