/**
 * Two-tier versioned persistence.
 *
 * Layer one, localStorage `aegisjit:v1:state`: small preferences plus a mirror of the editable
 * workbench so the first paint already shows the reviewer's edits. Validated on read; any parse or
 * schema error falls back to the seed. Every write is wrapped so QuotaExceededError or
 * SecurityError degrades to an in-memory session with a visible notice.
 *
 * Layer two, IndexedDB `aegisjit-vault-v1` via idb: the JIT queue and SHA-256 receipt chain snapshot,
 * the workbench, connector remediation states, and the non-extractable signing keypair. Writes use
 * `{ durability: 'strict' }`. Reset closes this tab's connection, deletes the database (other tabs
 * close theirs on `versionchange`), then broadcasts on `BroadcastChannel('aegisjit-sync')`.
 */
import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';

export const SEED = 20261207;
export const LS_KEY = 'aegisjit:v1:state';
export const DB_NAME = 'aegisjit-vault-v1';
export const CHANNEL = 'aegisjit-sync';

export type DetailLevel = 'less' | 'more';

export interface StoredKey {
  alg: 'Ed25519' | 'ECDSA-P256-SHA256';
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}

export interface LocalState {
  v: 1;
  seed: typeof SEED;
  theme?: 'light' | 'dark';
  detailLevel?: DetailLevel;
  railCollapsed?: boolean;
  workbench?: unknown;
  remediation?: Record<string, string>;
}

interface VaultSchema extends DBSchema {
  state: { key: string; value: unknown };
  keys: { key: string; value: StoredKey };
}

export type StorageMode = 'persistent' | 'memory';
let mode: StorageMode = 'persistent';
const modeListeners = new Set<(m: StorageMode, reason: string) => void>();

function degrade(reason: string): void {
  if (mode === 'memory') return;
  mode = 'memory';
  for (const fn of modeListeners) fn(mode, reason);
}

export function storageMode(): StorageMode {
  return mode;
}

export function onStorageMode(fn: (m: StorageMode, reason: string) => void): () => void {
  modeListeners.add(fn);
  return () => modeListeners.delete(fn);
}

/* ------------------------------------------------------------------ */
/* Layer one: localStorage                                                 */
/* ------------------------------------------------------------------ */

export function readLocal(): LocalState {
  const fresh: LocalState = { v: 1, seed: SEED, detailLevel: 'less' };
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return fresh;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return fresh;
    const p = parsed as Partial<LocalState>;
    if (p.v !== 1 || p.seed !== SEED) return fresh;
    return {
      v: 1,
      seed: SEED,
      theme: p.theme === 'dark' || p.theme === 'light' ? p.theme : undefined,
      detailLevel: p.detailLevel === 'more' ? 'more' : 'less',
      railCollapsed: typeof p.railCollapsed === 'boolean' ? p.railCollapsed : undefined,
      workbench: p.workbench,
      remediation: p.remediation && typeof p.remediation === 'object' ? p.remediation : undefined,
    };
  } catch {
    return fresh;
  }
}

export function writeLocal(patch: Partial<Omit<LocalState, 'v' | 'seed'>>): boolean {
  try {
    const next = { ...readLocal(), ...patch, v: 1, seed: SEED };
    window.localStorage.setItem(LS_KEY, JSON.stringify(next));
    return true;
  } catch (e) {
    degrade(`Browser storage refused the write (${(e as Error).name || 'error'}); this session keeps state in memory only.`);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Layer two: IndexedDB                                                    */
/* ------------------------------------------------------------------ */

let dbPromise: Promise<IDBPDatabase<VaultSchema> | null> | null = null;

function db(): Promise<IDBPDatabase<VaultSchema> | null> {
  if (!dbPromise) {
    if (typeof indexedDB === 'undefined') {
      degrade('IndexedDB is unavailable; this session keeps state in memory only.');
      dbPromise = Promise.resolve(null);
      return dbPromise;
    }
    dbPromise = openDB<VaultSchema>(DB_NAME, 1, {
      upgrade(d) {
        if (!d.objectStoreNames.contains('state')) d.createObjectStore('state');
        if (!d.objectStoreNames.contains('keys')) d.createObjectStore('keys');
      },
      blocking(_cur, _next, event) {
        // Another tab is deleting or upgrading the vault: let go immediately so Reset never stalls.
        (event.target as IDBDatabase | null)?.close();
        dbPromise = null;
      },
      terminated() {
        dbPromise = null;
      },
    }).catch(() => {
      degrade('IndexedDB could not be opened; this session keeps state in memory only.');
      return null;
    });
  }
  return dbPromise;
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const d = await db();
    if (!d) return undefined;
    return (await d.get('state', key)) as T | undefined;
  } catch {
    return undefined;
  }
}

export async function idbPut(key: string, value: unknown): Promise<boolean> {
  try {
    const d = await db();
    if (!d) return false;
    const tx = d.transaction('state', 'readwrite', { durability: 'strict' });
    await tx.store.put(value, key);
    await tx.done;
    return true;
  } catch (e) {
    degrade(`IndexedDB write failed (${(e as Error).name || 'error'}); recent changes live in memory only.`);
    return false;
  }
}

export async function loadSigningKey(): Promise<StoredKey | undefined> {
  try {
    const d = await db();
    return d ? await d.get('keys', 'signing') : undefined;
  } catch {
    return undefined;
  }
}

export async function saveSigningKey(key: StoredKey): Promise<void> {
  try {
    const d = await db();
    if (!d) return;
    const tx = d.transaction('keys', 'readwrite', { durability: 'strict' });
    await tx.store.put(key, 'signing');
    await tx.done;
  } catch {
    // A key that cannot be stored still signs this session; the next session generates a new one.
  }
}

/** Close this tab's handle, delete the vault, and clear the localStorage key. */
export async function wipeAll(): Promise<void> {
  try {
    window.localStorage.removeItem(LS_KEY);
  } catch {
    // ignore
  }
  const pending = dbPromise;
  dbPromise = null;
  try {
    const d = await pending;
    d?.close();
  } catch {
    // ignore
  }
  if (typeof indexedDB === 'undefined') return;
  await Promise.race([
    deleteDB(DB_NAME).catch(() => undefined),
    new Promise((r) => window.setTimeout(r, 3000)),
  ]);
}

/* ------------------------------------------------------------------ */
/* Cross-tab sync                                                       */
/* ------------------------------------------------------------------ */

export type SyncMessage = { type: 'reset' | 'import' | 'update'; from: string };
export const TAB_ID = `tab-${Math.random().toString(36).slice(2, 10)}`;
let channel: BroadcastChannel | null = null;

function ch(): BroadcastChannel | null {
  if (channel) return channel;
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    channel = new BroadcastChannel(CHANNEL);
  } catch {
    channel = null;
  }
  return channel;
}

export function broadcast(type: SyncMessage['type']): void {
  try {
    ch()?.postMessage({ type, from: TAB_ID } satisfies SyncMessage);
  } catch {
    // ignore
  }
}

export function onSync(fn: (m: SyncMessage) => void): () => void {
  const c = ch();
  if (!c) return () => undefined;
  const handler = (e: MessageEvent) => {
    const m = e.data as SyncMessage;
    if (m && typeof m === 'object' && m.from !== TAB_ID && (m.type === 'reset' || m.type === 'import' || m.type === 'update')) fn(m);
  };
  c.addEventListener('message', handler);
  return () => c.removeEventListener('message', handler);
}
