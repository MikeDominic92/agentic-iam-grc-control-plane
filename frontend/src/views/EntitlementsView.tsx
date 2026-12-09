import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Toggle } from '@base-ui/react/toggle';
import { AlertTriangle, Bot, KeyRound, Search, User, X } from 'lucide-react';
import { useApp } from '../state';
import type { Entitlement, Identity } from '../api/types';
import { Tag } from '../components/Tag';
import { RiskGauge } from '../components/RiskGauge';
import { PolicyDiff } from '../components/PolicyDiff';
import { fmtDate } from '../lib/format';
import { plainScope } from '../lib/plain';
import type { DiffInput } from '../lib/policy';

type Principal = 'all' | 'ai' | 'human';
type Risk = 'wildcard' | 'admin' | 'terminated' | 'drift';

const PRINCIPALS: Array<{ id: Principal; label: string; test: (i: Identity) => boolean }> = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'ai', label: 'AI Agents', test: (i) => i.principal_type === 'ai_agent' },
  { id: 'human', label: 'Humans', test: (i) => i.principal_type === 'human' },
];

const RISKS: Record<Risk, { label: string; test: (i: Identity) => boolean }> = {
  wildcard: { label: 'Wildcard grants', test: (i) => i.wildcard_count > 0 },
  admin: { label: 'Standing admins', test: (i) => i.standing_admin_count > 0 },
  terminated: { label: 'Terminated active', test: (i) => i.status === 'terminated' && i.entitlements.length > 0 },
  drift: { label: 'Drift findings', test: (i) => i.entitlements.some((e) => e.drift_reason) },
};

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

function WildcardDiff({ identity, ent, profileId, chainHead }: { identity: Identity; ent: Entitlement; profileId: string; chainHead?: string }) {
  const input = useMemo<DiffInput>(
    () => ({
      subjectId: ent.id,
      principal: { id: identity.id, name: identity.display_name, type: identity.principal_type },
      system: ent.system,
      resource: ent.resource,
      requestedScope: ent.permission,
      requestedMinutes: 0,
      decision: 'BLOCKED_WILDCARD',
      blockedRules: ['SOD-001'],
      chainHead,
      profileId,
    }),
    [identity, ent, profileId, chainHead],
  );
  return <PolicyDiff input={input} testId={`wildcard-diff-${ent.id}`} title="Wildcard refusal: requested vs least privilege" />;
}

export function EntitlementsView() {
  const { identities, focus, goTo, searchNonce, profileId, receipts } = useApp();
  const [principal, setPrincipal] = useState<Principal>('all');
  const [risk, setRisk] = useState<Risk | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    if (focus.identityId) setSelectedId(focus.identityId);
  }, [focus.nonce, focus.identityId]);

  useEffect(() => {
    if (searchNonce > 0) {
      searchRef.current?.focus();
      searchRef.current?.select();
    }
  }, [searchNonce]);

  const list = useMemo(() => {
    if (!identities) return [];
    const p = PRINCIPALS.find((x) => x.id === principal)!;
    const q = query.trim().toLowerCase();
    return identities.identities
      .filter(p.test)
      .filter((i) => !risk || RISKS[risk].test(i))
      .filter((i) => !q || `${i.display_name} ${i.email} ${i.department} ${i.title} ${i.id}`.toLowerCase().includes(q))
      .sort((a, b) => b.risk_score - a.risk_score);
  }, [identities, principal, risk, query]);

  const selected = identities?.identities.find((i) => i.id === selectedId) ?? list[0] ?? null;

  /* j / k step through the visible identity list when the operator is not typing. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'j' && e.key !== 'k') || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (document.querySelector('[role="dialog"]') || !list.length) return;
      e.preventDefault();
      const idx = list.findIndex((i) => i.id === selected?.id);
      const step = e.key === 'j' ? 1 : -1;
      const next = list[idx < 0 ? 0 : Math.min(list.length - 1, Math.max(0, idx + step))];
      setSelectedId(next.id);
      rowRefs.current.get(next.id)?.scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list, selected?.id]);

  if (!identities) return <p className="empty">Loading entitlement graph.</p>;
  const s = identities.summary;

  const posture: Array<{ key: string; label: string; value: number; note: string; risk?: Risk; tone?: 'block' | 'warn'; testId?: string }> = [
    { key: 'identities', label: 'Identities', value: s.identities, note: `${s.humans} human · ${s.ai_agents} AI agent`, testId: 'kpi-identities' },
    { key: 'entitlements', label: 'Entitlements', value: s.entitlements, note: 'Okta · Entra ID · AWS IAM · Drata', testId: 'kpi-entitlements' },
    { key: 'wildcard', label: 'Wildcard Grants', value: s.wildcard_grants, note: 'Unlimited access keys', risk: 'wildcard', tone: 'block' },
    { key: 'admin', label: 'Standing Admins', value: s.standing_admins, note: 'Admin with no expiry', risk: 'admin', tone: 'warn' },
    { key: 'terminated', label: 'Terminated Active', value: s.terminated_active, note: 'Former staff still with access', risk: 'terminated', tone: 'block' },
    { key: 'drift', label: 'Drift Findings', value: s.drift_findings, note: 'Grants with drift reason', risk: 'drift', tone: 'warn' },
  ];

  return (
    <div className="stack" data-testid="view-entitlements">
      <header className="view-head">
        <h1 className="view-title">
          Access Risk Map <span className="view-tech">Entitlement graph</span>
        </h1>
        <p className="view-lede">{identities.profile.headline}</p>
      </header>

      <section className="posture surface-matte" aria-label="Security posture ledger" data-testid="posture-ledger">
        {posture.map((c) => {
          const active = c.risk ? risk === c.risk : c.key === 'identities' && !risk && principal === 'all';
          const hot = !!c.tone && c.value > 0;
          return (
            <button
              key={c.key}
              type="button"
              className={`posture-cell ${hot ? `is-${c.tone}` : ''}`}
              aria-pressed={active}
              data-testid={`posture-${c.key}`}
              onClick={() => {
                if (c.risk) setRisk(risk === c.risk ? null : c.risk);
                else {
                  setRisk(null);
                  setPrincipal('all');
                }
              }}
            >
              <span className="posture-label">{c.label}</span>
              <span className={`posture-value tabular-nums ${hot ? `ink-${c.tone}` : c.tone ? 'ink-pass' : ''}`} data-testid={c.testId}>
                {c.value}
              </span>
              <span className="posture-note">{c.note}</span>
            </button>
          );
        })}
      </section>

      <div className="toolbar">
        <ToggleGroup className="seg" aria-label="Principal type" value={[principal]} onValueChange={(v) => v[0] && setPrincipal(v[0] as Principal)}>
          {PRINCIPALS.map((p) => (
            <Toggle key={p.id} value={p.id} className="seg-btn" data-testid={`filter-${p.id}`}>
              {p.label}
              <span className="seg-count tabular-nums">{identities.identities.filter(p.test).length}</span>
            </Toggle>
          ))}
        </ToggleGroup>
        {risk && (
          <button type="button" className="filter-token" onClick={() => setRisk(null)} data-testid="active-risk-filter">
            <span className="filter-token-key">Filter</span>
            {RISKS[risk].label}
            <X size={14} aria-hidden="true" />
            <span className="sr-only">Clear filter</span>
          </button>
        )}
        <label className="search-field">
          <Search size={16} aria-hidden="true" className="search-icon" />
          <span className="sr-only">Search identities</span>
          <input
            ref={searchRef}
            className="input search-input"
            type="search"
            placeholder="Search name, email, department"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
            aria-label="Search identities"
            data-testid="identity-search"
          />
          <kbd className="kbd search-kbd" aria-hidden="true">
            /
          </kbd>
        </label>
      </div>

      <div className="split">
        <section className="card surface-matte" aria-label="Identities">
          <div className="card-head">
            <h2 className="card-title">Identities</h2>
            <span className="card-sub tabular-nums">
              {list.length} shown<span className="key-hint"> · j k to step</span>
            </span>
          </div>
          {list.length === 0 ? (
            <p className="empty">No identities match this filter.</p>
          ) : (
            <ul className="row-list scroll-list" data-testid="identity-list">
              {list.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    ref={(el) => {
                      if (el) rowRefs.current.set(i.id, el);
                      else rowRefs.current.delete(i.id);
                    }}
                    className="row-btn"
                    aria-current={selected?.id === i.id}
                    onClick={() => setSelectedId(i.id)}
                    data-testid={`identity-${i.id}`}
                  >
                    <span className="row-title">
                      {i.principal_type === 'ai_agent' ? <Bot size={15} aria-hidden="true" /> : <User size={15} aria-hidden="true" />}
                      <span className="row-name">{i.display_name}</span>
                    </span>
                    <span className="row-side">
                      <RiskGauge score={i.risk_score} compact />
                    </span>
                    <span className="row-meta">
                      <Tag tone={i.principal_type === 'ai_agent' ? 'accent' : 'outline'}>{i.principal_type === 'ai_agent' ? 'AI Agent' : 'Human'}</Tag>
                      <Tag tone={i.status === 'active' ? 'pass' : i.status === 'terminated' ? 'block' : 'warn'}>{i.status}</Tag>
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
              <div className="inspector-head">
                <div className="inspector-id">
                  <h2 className="card-title" data-testid="inspector-name">
                    {selected.display_name}
                  </h2>
                  <p className="card-sub">
                    <span className="mono">{selected.email}</span>
                    <span aria-hidden="true"> · </span>
                    {selected.title}, {selected.department}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => goTo('jit', { simulateIdentityId: selected.id })}
                  data-testid="open-jit-from-inspector"
                >
                  <KeyRound size={16} aria-hidden="true" />
                  Test in JIT Desk
                </button>
              </div>
              <dl className="facts">
                <div className="fact-risk">
                  <dt>Risk score</dt>
                  <dd>
                    <RiskGauge score={selected.risk_score} testId="inspector-risk" />
                  </dd>
                </div>
                <div>
                  <dt>Principal</dt>
                  <dd className="tag-row">
                    <Tag tone={selected.principal_type === 'ai_agent' ? 'accent' : 'outline'}>{selected.principal_type === 'ai_agent' ? 'AI Agent' : 'Human'}</Tag>
                    <Tag tone={selected.status === 'active' ? 'pass' : selected.status === 'terminated' ? 'block' : 'warn'}>{selected.status}</Tag>
                  </dd>
                </div>
                <div>
                  <dt>Tenant</dt>
                  <dd className="mono">{selected.tenant}</dd>
                </div>
                <div>
                  <dt>Last activity</dt>
                  <dd className="mono">{fmtDate(selected.last_activity_at)}</dd>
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
                  <li key={e.id} className={`ent-card ${e.is_wildcard ? 'is-wildcard' : ''}`} data-testid="entitlement-card">
                    <div className="ent-top">
                      <div className="ent-perm mono">{e.permission}</div>
                      <div className="tag-row">
                        <Tag tone="outline">{e.system}</Tag>
                        <Tag tone={e.grant_type === 'standing' ? 'warn' : 'pass'}>{e.grant_type}</Tag>
                        <Tag tone={e.privilege === 'admin' ? 'block' : 'neutral'}>{e.privilege}</Tag>
                        {e.is_wildcard && <Tag tone="block">wildcard</Tag>}
                      </div>
                    </div>
                    {e.is_wildcard && plainScope(e.permission) && (
                      <p className="plain-scope" data-testid="plain-scope">
                        {plainScope(e.permission)}
                      </p>
                    )}
                    <div className="ent-res mono">{e.resource}</div>
                    <div className="ent-dates mono">
                      granted {fmtDate(e.granted_at)} · {e.expires_at ? `expires ${fmtDate(e.expires_at)}` : 'no expiry'}
                    </div>
                    {e.drift_reason && (
                      <p className="drift-note">
                        <AlertTriangle size={14} aria-hidden="true" />
                        {e.drift_reason}
                      </p>
                    )}
                    {e.is_wildcard && <WildcardDiff identity={selected} ent={e} profileId={profileId} chainHead={receipts?.head_hash} />}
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
