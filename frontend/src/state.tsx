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
import type { TabId } from './lib/url';

export interface Focus {
  identityId?: string;
  requestId?: string;
  logId?: string;
  controlId?: string;
  /** Prefill for the JIT simulator when jumping from the entitlement inspector. */
  simulateIdentityId?: string;
  /** Monotonic token so repeated jumps to the same target still re-apply. */
  nonce: number;
}

export interface AppState {
  apiMode: ApiMode | null;
  profileId: string;
  profile: Profile | null;
  profiles: Profile[];
  loadedProfile: string | null;
  identities: IdentitiesResponse | null;
  connectors: ConnectorsResponse | null;
  crosswalk: CrosswalkResponse | null;
  evals: EvalsResponse | null;
  receipts: ReceiptsVerifyResponse | null;
  health: HealthResponse | null;
  focus: Focus;
  goTo: (tab: TabId, focus?: Omit<Focus, 'nonce'>) => void;
  /** True when rendered via ?export=card for the static executive architecture card. */
  exportCard: boolean;
  /** Increments whenever the operator asks for identity search (top bar trigger or '/'). */
  searchNonce: number;
  requestSearch: () => void;
  refresh: (parts?: Array<'identities' | 'crosswalk' | 'receipts' | 'health'>) => Promise<void>;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppContext');
  return ctx;
}
