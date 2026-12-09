import { Fragment, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bot, Search, User, KeyRound } from 'lucide-react';
import { useApp } from '../state';
import type { Identity } from '../api/types';
import { Pill } from '../components/Pill';
import { fmtDate, riskClass } from '../lib/format';

type Filter = 'all' | 'ai' | 'human' | 'drift' | 'terminated';

const FILTERS: Array<{ id: Filter; label: string; test: (i: Identity) => boolean }> = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'ai', label: 'AI Agents', test: (i) => i.principal_type === 'ai_agent' },
  { id: 'human', label: 'Humans', test: (i) => i.principal_type === 'human' },
  {
    id: 'drift',
    label: 'Wildcard / Drift',
    test: (i) => i.wildcard_count > 0 || i.entitlements.some((e) => e.drift_reason),
  },
  {
    id: 'terminated',
    label: 'Terminated Active',
    test: (i) => i.status === 'terminated' && i.entitlements.length > 0,
  },
];

export function EntitlementsView() {
  const { identities, focus, goTo } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (focus.identityId) setSelectedId(focus.identityId);
  }, [focus.nonce, focus.identityId]);

  const list = useMemo(() => {
    if (!identities) return [];
    const f = FILTERS.find((x) => x.id === filter)!;
    const q = query.trim().toLowerCase();
    return identities.identities
      .filter(f.test)
      .filter((i) => !q || `${i.display_name} ${i.email} ${i.department} ${i.title} ${i.id}`.toLowerCase().includes(q))
      .sort((a, b) => b.risk_score - a.risk_score);
  }, [identities, filter, query]);

  if (!identities) return <p className="empty">Loading entitlement graph.</p>;
  const s = identities.summary;
  const selected = identities.identities.find((i) => i.id === selectedId) ?? list[0] ?? null;

  return (
    <div className="stack" data-testid="view-entitlements">
      <header className="view-head">
        <h1 className="view-title">Entitlement Graph</h1>
        <p className="view-lede">{identities.profile.headline}</p>
      </header>

      <section className="kpi-ribbon" aria-label="Entitlement summary">
        <div className="kpi surface-matte">
          <span className="kpi-label">Identities</span>
          <span className="kpi-value tabular-nums" data-testid="kpi-identities">{s.identities}</span>
          <span className="kpi-note tabular-nums">
            {s.humans} Human / {s.ai_agents} AI Agents
          </span>
        </div>
        <div className="kpi surface-matte">
          <span className="kpi-label">Entitlements</span>
          <span className="kpi-value tabular-nums" data-testid="kpi-entitlements">{s.entitlements}</span>
          <span className="kpi-note">Okta, Entra ID, AWS IAM, Drata</span>
        </div>
        <div className="kpi surface-matte">
          <span className="kpi-label">Wildcard Grants</span>
          <span className={`kpi-value tabular-nums ${s.wildcard_grants ? 'is-alert' : 'is-pass'}`}>{s.wildcard_grants}</span>
          <span className="kpi-note">Scopes matching *</span>
        </div>
        <div className="kpi surface-matte">
          <span className="kpi-label">Standing Admins</span>
          <span className={`kpi-value tabular-nums ${s.standing_admins ? 'is-warn' : 'is-pass'}`}>{s.standing_admins}</span>
          <span className="kpi-note">Admin without expiry</span>
        </div>
        <div className="kpi surface-matte">
          <span className="kpi-label">Terminated Active</span>
          <span className={`kpi-value tabular-nums ${s.terminated_active ? 'is-alert' : 'is-pass'}`}>{s.terminated_active}</span>
          <span className="kpi-note">Leavers holding access</span>
        </div>
        <div className="kpi surface-matte">
          <span className="kpi-label">Drift Findings</span>
          <span className={`kpi-value tabular-nums ${s.drift_findings ? 'is-warn' : 'is-pass'}`}>{s.drift_findings}</span>
          <span className="kpi-note">Grants with a drift reason</span>
        </div>
      </section>

      <div className="filter-bar" role="group" aria-label="Identity filters">
        {FILTERS.map((f) => {
          const count = identities.identities.filter(f.test).length;
          return (
            <button
              key={f.id}
              type="button"
              className="chip"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              data-testid={`filter-${f.id}`}
            >
              {f.label}
              <span className="chip-count tabular-nums">{count}</span>
            </button>
          );
        })}
        <label className="field" style={{ flex: '1 1 220px', minWidth: 0 }}>
          <span className="sr-only">Search identities</span>
          <span className="select-wrap">
            <input
              className="input"
              type="search"
              placeholder="Search name, email, department"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search identities"
            />
            <Search className="select-chevron" size={16} aria-hidden="true" />
          </span>
        </label>
      </div>

      <div className="split">
        <section className="card surface-matte" aria-label="Identities">
          <div className="card-head card-pad">
            <h2 className="card-title">Identities</h2>
            <span className="card-sub tabular-nums">{list.length} shown</span>
          </div>
          {list.length === 0 ? (
            <p className="empty">No identities match this filter.</p>
          ) : (
            <ul className="row-list scroll-list" data-testid="identity-list">
              {list.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    className="row-btn"
                    aria-current={selected?.id === i.id}
                    onClick={() => setSelectedId(i.id)}
                    data-testid={`identity-${i.id}`}
                  >
                    <span className="row-title">
                      {i.principal_type === 'ai_agent' ? <Bot size={15} aria-hidden="true" /> : <User size={15} aria-hidden="true" />}
                      <span className="row-name">{i.display_name}</span>
                    </span>
                    <span className={`row-side risk ${riskClass(i.risk_score)} tabular-nums`} aria-label={`Risk score ${i.risk_score}`}>
                      {i.risk_score}
                    </span>
                    <span className="row-meta">
                      <Pill tone={i.principal_type === 'ai_agent' ? 'accent' : 'outline'}>{i.principal_type === 'ai_agent' ? 'AI Agent' : 'Human'}</Pill>
                      <Pill tone={i.status === 'active' ? 'pass' : i.status === 'terminated' ? 'block' : 'warn'}>{i.status}</Pill>
                      <span className="tabular-nums">{i.entitlement_count} grants</span>
                      {i.wildcard_count > 0 && <span className="tabular-nums meta-block">{i.wildcard_count} wildcard</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card surface-matte" aria-label="Entitlement inspector" data-testid="entitlement-inspector">
          {!selected ? (
            <p className="empty">Select an identity to inspect its grants.</p>
          ) : (
            <>
              <div className="card-head card-pad">
                <div>
                  <h2 className="card-title">{selected.display_name}</h2>
                  <p className="card-sub">
                    <span className="mono">{selected.email}</span> · {selected.title}, {selected.department}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => goTo('jit', { simulateIdentityId: selected.id })}
                  data-testid="open-jit-from-inspector"
                >
                  <KeyRound size={17} aria-hidden="true" />
                  Open JIT Approval Desk
                </button>
              </div>
              <dl className="kv card-pad">
                <div>
                  <dt>Risk score</dt>
                  <dd className={`risk ${riskClass(selected.risk_score)} tabular-nums`}>{selected.risk_score} / 100</dd>
                </div>
                <div>
                  <dt>Tenant</dt>
                  <dd className="mono">{selected.tenant}</dd>
                </div>
                <div>
                  <dt>Last activity</dt>
                  <dd className="tabular-nums">{fmtDate(selected.last_activity_at)}</dd>
                </div>
                <div>
                  <dt>Owner</dt>
                  <dd className="mono">{selected.owner_id ?? 'Self'}</dd>
                </div>
              </dl>
              {selected.flags.length > 0 && (
                <p className="flag-line" data-testid="identity-flags">
                  <span className="sr-only">Identity flags: </span>
                  {selected.flags.map((f, idx) => (
                    <Fragment key={f}>
                      {idx > 0 && (
                        <span className="flag-sep" aria-hidden="true">
                          ·
                        </span>
                      )}
                      <span className={f === 'wildcard' ? 'flag-hot' : undefined}>{f.replace(/_/g, ' ')}</span>
                    </Fragment>
                  ))}
                </p>
              )}
              <ul className="row-list">
                {selected.entitlements.map((e) => (
                  <li key={e.id} className="ent-card" data-testid="entitlement-card">
                    <div className="row-meta">
                      <Pill tone="outline">{e.system}</Pill>
                      <Pill tone={e.grant_type === 'standing' ? 'warn' : 'pass'}>{e.grant_type}</Pill>
                      <Pill tone={e.privilege === 'admin' ? 'block' : 'neutral'}>{e.privilege}</Pill>
                      {e.is_wildcard && <Pill tone="block">wildcard</Pill>}
                    </div>
                    <div className="ent-perm mono">{e.permission}</div>
                    <div className="ent-res mono">{e.resource}</div>
                    <div className="xsmall ink-secondary tabular-nums">
                      Granted {fmtDate(e.granted_at)} · {e.expires_at ? `expires ${fmtDate(e.expires_at)}` : 'no expiry'}
                    </div>
                    {e.drift_reason && (
                      <p className="drift-note">
                        <AlertTriangle size={14} aria-hidden="true" />
                        {e.drift_reason}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
