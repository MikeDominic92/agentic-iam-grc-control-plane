/**
 * REST client. Calls the live FastAPI `/api/*` endpoints first. When no backend is attached
 * (for example a static draft preview), it silently falls back to the deterministic in-browser
 * mock engine, which serves identical contract shapes. Never logs to the console.
 */
import { ApiError, mockRequest } from './mockEngine';
import type {
  ConnectorDebugBody,
  ConnectorDebugResponse,
  ConnectorsResponse,
  CrosswalkResponse,
  EvalsResponse,
  EvidenceExportBody,
  EvidenceExportResponse,
  HealthResponse,
  IdentitiesResponse,
  JitDecideBody,
  JitDecideResponse,
  JitEvaluateBody,
  JitEvaluateResponse,
  ProfilesResponse,
  ReceiptsVerifyResponse,
  ResetResponse,
} from './types';

export { ApiError };
export type ApiMode = 'live' | 'mock';

const PROBE_TIMEOUT_MS = 1500;
const CALL_TIMEOUT_MS = 6000;

type Guard = (v: unknown) => boolean;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const hasArray = (key: string): Guard => (v) => isObj(v) && Array.isArray(v[key]);
const hasKeys = (...keys: string[]): Guard => (v) => isObj(v) && keys.every((k) => k in v);

/** Minimal shape guards: a live response that does not match the frozen contract falls back to mock. */
const GUARDS: Record<string, Guard> = {
  '/api/health': hasKeys('status', 'receipt_chain'),
  '/api/profiles': hasArray('profiles'),
  '/api/demo/reset': hasKeys('status'),
  '/api/identities': (v) => hasArray('identities')(v) && hasArray('jit_requests')(v) && hasKeys('summary')(v),
  '/api/jit/evaluate': hasKeys('policy_decision', 'request'),
  '/api/jit/decide': hasKeys('request', 'status'),
  '/api/connectors': hasArray('connectors'),
  '/api/connectors/debug': (v) => hasKeys('fault_category')(v) && hasArray('remediation_steps')(v),
  '/api/crosswalk': (v) => hasArray('controls')(v) && hasArray('frameworks')(v),
  '/api/evidence/export': hasKeys('bundle_sha256', 'markdown_report'),
  '/api/evals/latest': hasKeys('metrics', 'categories'),
  '/api/receipts/verify': (v) => hasKeys('valid', 'head_hash')(v) && hasArray('receipts')(v),
};

let modePromise: Promise<ApiMode> | null = null;
let resolvedMode: ApiMode | null = null;

function forcedMode(): ApiMode | null {
  if (typeof window === 'undefined') return 'mock';
  const q = new URLSearchParams(window.location.search).get('api');
  if (q === 'mock' || q === 'live') return q;
  const env = (import.meta.env.VITE_AEGIS_API_MODE as string | undefined)?.toLowerCase();
  if (env === 'mock' || env === 'live') return env;
  // Static draft previews have no backend; skip the probe so nothing 404s.
  if (/\.netlify\.app$/i.test(window.location.hostname)) return 'mock';
  return null;
}

async function fetchJson(method: string, path: string, body: unknown, timeoutMs: number): Promise<{ status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      method,
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
    const type = res.headers.get('content-type') ?? '';
    const data: unknown = type.includes('json') ? await res.json() : null;
    return { status: res.status, data };
  } finally {
    window.clearTimeout(timer);
  }
}

async function probe(): Promise<ApiMode> {
  const forced = forcedMode();
  if (forced) return forced;
  try {
    const { status, data } = await fetchJson('GET', '/api/health', undefined, PROBE_TIMEOUT_MS);
    return status === 200 && GUARDS['/api/health'](data) ? 'live' : 'mock';
  } catch {
    return 'mock';
  }
}

export function detectApiMode(): Promise<ApiMode> {
  if (!modePromise) {
    modePromise = probe().then((m) => {
      resolvedMode = m;
      return m;
    });
  }
  return modePromise;
}

export function currentApiMode(): ApiMode | null {
  return resolvedMode;
}

function detailOf(data: unknown, status: number): string {
  if (isObj(data)) {
    const d = data.detail;
    if (typeof d === 'string') return d;
    if (isObj(d) && typeof d.message === 'string') return d.message;
    if (Array.isArray(d)) return d.map((x) => (isObj(x) && typeof x.msg === 'string' ? x.msg : String(x))).join('; ');
  }
  return `Request failed with HTTP ${status}`;
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const mode = await detectApiMode();
  const route = path.split('?')[0];
  if (mode === 'live') {
    try {
      const { status, data } = await fetchJson(method, path, body, CALL_TIMEOUT_MS);
      if (status >= 200 && status < 300 && (GUARDS[route]?.(data) ?? true)) return data as T;
      // Contract errors (409 policy block, 422 validation) are real answers: surface them.
      if (status >= 400 && status < 500 && status !== 404 && isObj(data)) throw new ApiError(status, detailOf(data, status));
    } catch (err) {
      if (err instanceof ApiError) throw err;
      // Network failure or timeout: fall through to the deterministic mock silently.
    }
  }
  return mockRequest(method, path, body) as T;
}

const q = (profile: string) => `?profile=${encodeURIComponent(profile)}`;

export const api = {
  health: () => request<HealthResponse>('GET', '/api/health'),
  profiles: () => request<ProfilesResponse>('GET', '/api/profiles'),
  reset: () => request<ResetResponse>('POST', '/api/demo/reset', {}),
  identities: (profile: string) => request<IdentitiesResponse>('GET', `/api/identities${q(profile)}`),
  evaluateJit: (body: JitEvaluateBody) => request<JitEvaluateResponse>('POST', '/api/jit/evaluate', body),
  decideJit: (body: JitDecideBody) => request<JitDecideResponse>('POST', '/api/jit/decide', body),
  connectors: (profile: string) => request<ConnectorsResponse>('GET', `/api/connectors${q(profile)}`),
  debugConnector: (body: ConnectorDebugBody) => request<ConnectorDebugResponse>('POST', '/api/connectors/debug', body),
  crosswalk: (profile: string) => request<CrosswalkResponse>('GET', `/api/crosswalk${q(profile)}`),
  exportEvidence: (body: EvidenceExportBody) => request<EvidenceExportResponse>('POST', '/api/evidence/export', body),
  evals: () => request<EvalsResponse>('GET', '/api/evals/latest'),
  verifyReceipts: () => request<ReceiptsVerifyResponse>('GET', '/api/receipts/verify'),
};
