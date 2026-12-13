import { createContext, useContext } from 'react';
import type {
  ConnectorsResponse,
  CrosswalkResponse,
  EvalsResponse,
  HealthResponse,
  IdentitiesResponse,
  Profile,
  ReceiptsVerifyResponse,
} from './api/types';
import type { ApiMode } from './api/client';
import type { ViewId } from './lib/url';
import type { EvaluationResult, IamWorkbench, Provenance, RuleId } from './lib/iamEvaluator';
import type { SodResult } from './lib/oktaSod';
import type { EvidenceBundle } from './lib/evidenceZip';
import type { DetailLevel } from './lib/storage';

export interface Focus {
  identityId?: string;
  requestId?: string;
  logId?: string;
  controlId?: string;
  simulateIdentityId?: string;
  nonce: number;
}

export interface OktaWorkbench {
  directory: string;
  pairs: string;
}

export interface Workbench {
  iam: IamWorkbench;
  okta: OktaWorkbench;
  savedAt: number;
}

export type RemediationState = 'open' | 'fix-applied' | 'risk-accepted';

export type InspectorSubject =
  | { kind: 'evaluation' }
  | { kind: 'identity'; id: string }
  | { kind: 'request'; id: string }
  | { kind: 'connector'; id: string }
  | { kind: 'rule'; id: RuleId }
  | { kind: 'control'; id: string };

export interface AppState {
  detailLevel: DetailLevel;
  setDetailLevel: (level: DetailLevel) => void;
  apiMode: ApiMode | null;
  profileId: string;
  profile: Profile | null;
  profiles: Profile[];
  identities: IdentitiesResponse | null;
  connectors: ConnectorsResponse | null;
  crosswalk: CrosswalkResponse | null;
  evals: EvalsResponse | null;
  receipts: ReceiptsVerifyResponse | null;
  health: HealthResponse | null;
  view: ViewId;
  goTo: (view: ViewId, focus?: Omit<Focus, 'nonce'>) => void;
  focus: Focus;
  filter: string;
  setFilter: (q: string) => void;
  inspect: (s: InspectorSubject | null) => void;
  workbench: Workbench;
  updateIam: (fn: (w: IamWorkbench) => IamWorkbench) => void;
  updateOkta: (patch: Partial<OktaWorkbench>) => void;
  evaluation: EvaluationResult;
  sod: SodResult;
  remediation: Record<string, RemediationState>;
  setRemediation: (logId: string, state: RemediationState) => void;
  refresh: (parts?: Array<'identities' | 'crosswalk' | 'receipts' | 'health'>) => Promise<void>;
  verifyChain: () => Promise<void>;
  verifiedAt: string | null;
  exportZip: () => Promise<EvidenceBundle | null>;
  zip: EvidenceBundle | null;
  zipBusy: boolean;
  zipError: string;
  signingAlg: string;
  freshSeq: number | null;
  setFreshSeq: (seq: number | null) => void;
  say: (msg: string) => void;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppContext');
  return ctx;
}

export function provenanceText(p: Provenance | null): string | null {
  if (!p) return null;
  return `${p.policy} -> ${p.sid} -> ${p.pattern}`;
}
