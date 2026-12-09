/**
 * Browser-signed, deterministic evidence bundle.
 *
 * manifest.json is RFC 8785 (JCS) canonical JSON listing the SHA-256 of every input file, the
 * evaluation verdict, the OSCAL 1.2.1 control mapping, and the evidence freshness window. It is
 * signed with a non-extractable Ed25519 key generated in this browser (ECDSA P-256 / SHA-256 when
 * the engine lacks Ed25519) and packed with fflate using stored entries and a fixed mtime, so the
 * same inputs and key produce a byte-identical ZIP. verify.html inside the archive re-checks every
 * hash and the signature offline with WebCrypto and zero network access.
 */
import { zipSync, strToU8 } from 'fflate';
import { loadSigningKey, saveSigningKey, type StoredKey } from './storage';
import { VERIFY_HTML } from './verifyHtml';

export const HONESTY_NOTICE = 'Browser-generated key proves artifact integrity and consistency, not PKI identity attestation.';
export const ZIP_MTIME_UTC = new Date(Date.UTC(2026, 11, 7, 0, 0, 0));

/**
 * ZIP stores DOS wall-clock time and fflate reads it with local-time getters, so shift by the
 * runtime's offset: every timezone then writes the same 2026-12-07 00:00:00 field bytes.
 */
export function zipMtime(): Date {
  return new Date(ZIP_MTIME_UTC.getTime() + ZIP_MTIME_UTC.getTimezoneOffset() * 60_000);
}

/* ------------------------------------------------------------------ */
/* RFC 8785 JSON Canonicalization Scheme                                */
/* ------------------------------------------------------------------ */

export function jcs(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new Error('JCS forbids NaN and Infinity.');
      return JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => jcs(v === undefined ? null : v)).join(',')}]`;
      const obj = value as Record<string, unknown>;
      // Default sort compares UTF-16 code units, which is exactly the RFC 8785 key order.
      const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${jcs(obj[k])}`).join(',')}}`;
    }
    default:
      throw new Error(`JCS cannot encode ${typeof value}.`);
  }
}

/* ------------------------------------------------------------------ */
/* Hashing and encoding                                                 */
/* ------------------------------------------------------------------ */

export function hasWebCrypto(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.subtle.digest === 'function';
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  let s = '';
  for (const b of d) s += b.toString(16).padStart(2, '0');
  return s;
}

export function base64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* ------------------------------------------------------------------ */
/* Signing key                                                          */
/* ------------------------------------------------------------------ */

export type SignatureAlg = 'Ed25519' | 'ECDSA-P256-SHA256';

async function generateKey(): Promise<StoredKey> {
  try {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' } as AlgorithmIdentifier, false, ['sign', 'verify'])) as CryptoKeyPair;
    return { alg: 'Ed25519', privateKey: pair.privateKey, publicKey: pair.publicKey };
  } catch {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    return { alg: 'ECDSA-P256-SHA256', privateKey: pair.privateKey, publicKey: pair.publicKey };
  }
}

let keyPromise: Promise<StoredKey> | null = null;

/** One non-extractable keypair per browser profile, persisted in IndexedDB until Reset Demo. */
export function signingKey(): Promise<StoredKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const stored = await loadSigningKey();
      if (stored) return stored;
      const fresh = await generateKey();
      await saveSigningKey(fresh);
      return fresh;
    })().catch((e) => {
      keyPromise = null;
      throw e;
    });
  }
  return keyPromise;
}

export function forgetSigningKey(): void {
  keyPromise = null;
}

async function publicJwk(key: StoredKey): Promise<Record<string, string>> {
  const jwk = await crypto.subtle.exportKey('jwk', key.publicKey);
  return key.alg === 'Ed25519'
    ? { crv: 'Ed25519', kty: 'OKP', x: jwk.x ?? '' }
    : { crv: 'P-256', kty: 'EC', x: jwk.x ?? '', y: jwk.y ?? '' };
}

async function sign(key: StoredKey, data: Uint8Array): Promise<Uint8Array> {
  const params: AlgorithmIdentifier | EcdsaParams = key.alg === 'Ed25519' ? { name: 'Ed25519' } : { name: 'ECDSA', hash: 'SHA-256' };
  return new Uint8Array(await crypto.subtle.sign(params, key.privateKey, data as BufferSource));
}

/* ------------------------------------------------------------------ */
/* Bundle                                                               */
/* ------------------------------------------------------------------ */

export interface OscalControlRef {
  control_id: string;
  oscal_id: string;
  title: string;
  status: string;
  freshness: string;
  collected_at: string;
  expires_at: string;
  mappings: Record<string, string[]>;
}

export interface EvidenceInputs {
  profileId: string;
  asOf: string;
  iamPolicy: unknown;
  oktaRules: unknown;
  evaluation: unknown;
  receiptChain: { valid: boolean; count: number; head_hash: string; receipts: unknown[] };
  verdict: { verdict: string; rules: string[]; provenance: string | null };
  controls: OscalControlRef[];
  evidenceCollectedAt: string | null;
}

export interface EvidenceBundle {
  bytes: Uint8Array;
  zipSha256: string;
  manifestText: string;
  manifestSha256: string;
  signature: string;
  alg: SignatureAlg;
  keyThumbprint: string;
  files: Array<{ path: string; sha256: string; bytes: number }>;
  filename: string;
}

const pretty = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

export async function buildEvidenceBundle(input: EvidenceInputs): Promise<EvidenceBundle> {
  if (!hasWebCrypto()) throw new Error('WebCrypto is unavailable here (it needs HTTPS or localhost), so the bundle cannot be signed.');
  const key = await signingKey();
  const jwk = await publicJwk(key);
  const jwkText = jcs(jwk);
  const thumb = await sha256Hex(strToU8(jwkText));

  const inputs: Array<[string, Uint8Array]> = [
    ['inputs/evaluation.json', strToU8(pretty(input.evaluation))],
    ['inputs/iam-policy.json', strToU8(pretty(input.iamPolicy))],
    ['inputs/okta-rules.json', strToU8(pretty(input.oktaRules))],
    ['inputs/receipt-chain.json', strToU8(pretty(input.receiptChain))],
  ];
  const files = [] as EvidenceBundle['files'];
  for (const [path, bytes] of inputs) files.push({ path, sha256: await sha256Hex(bytes), bytes: bytes.length });

  const manifest = {
    schema: 'aegisjit.evidence-bundle/v1',
    seed: 20261207,
    profile_id: input.profileId,
    canonicalization: 'RFC 8785 JCS',
    hash: 'SHA-256',
    signature: { alg: key.alg, public_key_file: 'pubkey.jwk', key_thumbprint_sha256: thumb, signature_file: 'manifest.sig', encoding: 'base64url' },
    evidence_freshness: { as_of: input.asOf, ttl_days: 90, collected_at: input.evidenceCollectedAt },
    evaluation: input.verdict,
    oscal: { version: '1.2.1', catalog: 'NIST SP 800-53 Rev 5', controls: input.controls },
    receipt_chain: { valid: input.receiptChain.valid, count: input.receiptChain.count, head_hash: input.receiptChain.head_hash, genesis: '0'.repeat(64) },
    files,
    notice: HONESTY_NOTICE,
  };
  const manifestText = jcs(manifest);
  const manifestBytes = strToU8(manifestText);
  const sig = base64url(await sign(key, manifestBytes));
  const mtime = zipMtime();
  const entry = (b: Uint8Array): [Uint8Array, { level: 0; mtime: Date }] => [b, { level: 0, mtime }];
  const tree: Record<string, [Uint8Array, { level: 0; mtime: Date }]> = {
    'manifest.json': entry(manifestBytes),
    'manifest.sig': entry(strToU8(`${sig}\n`)),
    'pubkey.jwk': entry(strToU8(`${jwkText}\n`)),
  };
  for (const [path, bytes] of inputs) tree[path] = entry(bytes);
  tree['verify.html'] = entry(strToU8(VERIFY_HTML));
  const bytes = zipSync(tree, { level: 0, mtime });
  return {
    bytes,
    zipSha256: await sha256Hex(bytes),
    manifestText,
    manifestSha256: await sha256Hex(manifestBytes),
    signature: sig,
    alg: key.alg,
    keyThumbprint: thumb,
    files,
    filename: `aegisjit-evidence-${input.profileId}.zip`,
  };
}

export function downloadBytes(filename: string, bytes: Uint8Array, mime = 'application/zip'): void {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
