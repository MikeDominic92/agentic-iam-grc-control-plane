import type { PolicyDecision, JitRequest, Severity, Freshness } from '../api/types';

export const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;
export const short = (hash: string, n = 10) => (hash ? `${hash.slice(0, n)}` : '');
export const fmtTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toISOString().replace('T', ' ').replace(/:\d{2}(\.\d+)?Z$/, ' UTC') : 'n/a';
export const fmtDate = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : 'n/a');

export function verdictLabel(r: Pick<JitRequest, 'status' | 'policy_decision'>): string {
  if (r.status === 'approved') return 'APPROVED';
  if (r.status === 'denied') return 'DENIED';
  return decisionLabel(r.policy_decision);
}

export function decisionLabel(d: PolicyDecision): string {
  return d.replace(/_/g, ' ');
}

export function verdictTone(r: Pick<JitRequest, 'status' | 'policy_decision'>): 'pass' | 'warn' | 'block' | 'accent' | 'neutral' {
  if (r.status === 'approved') return 'pass';
  if (r.status === 'denied') return 'neutral';
  return r.policy_decision === 'READY_FOR_HUMAN_GATE' ? 'accent' : 'block';
}

export function severityTone(s: Severity): 'block' | 'warn' | 'neutral' {
  return s === 'critical' || s === 'high' ? 'block' : s === 'medium' ? 'warn' : 'neutral';
}

export function freshnessTone(f: Freshness): 'pass' | 'warn' | 'block' {
  return f === 'fresh' ? 'pass' : f === 'expiring' ? 'warn' : 'block';
}

export function riskClass(score: number): string {
  return score >= 60 ? 'risk-high' : score >= 30 ? 'risk-med' : 'risk-low';
}

export function httpTone(status: number): 'pass' | 'warn' | 'block' {
  return status >= 200 && status < 300 ? 'warn' : status === 429 || status === 400 ? 'warn' : 'block';
}

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
