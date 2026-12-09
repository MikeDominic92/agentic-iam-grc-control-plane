# Security Policy

## Scope

AegisJIT is a clean-room reference implementation of JIT access governance and GRC evidence handling.
It is not connected to any production identity provider, cloud account, or customer tenant.

In scope for reports:

- The browser engine in `frontend/` (policy evaluator, receipt chain, signed evidence ZIP, `verify.html`).
- The FastAPI backend in `backend/` (guardrails, JIT approval gate, receipt verification, evidence export).
- Build and deploy configuration (`netlify.toml`, `.github/workflows/`, `docker-compose.yml`).

Out of scope: findings that require real credentials (there are none), denial of service against the static
demo host, and social engineering.

## Zero secrets

- The repo contains no API keys, tokens, passwords, or private keys. `.env.example` lists every setting and
  none of them is required.
- `scripts/check_confidentiality.py` scans every text file for non-reserved email domains, key material,
  and attribution footers. CI also runs `gitleaks` over the full history (`fetch-depth: 0`).
- The deployed demo sends no network requests beyond its own origin: the CSP sets `connect-src 'self'`.

## Synthetic data only

Every identity, entitlement, connector log, and evidence record is generated from seed `20261207` and uses
RFC 2606 reserved domains (`northstar-iam.example`, `aegis-agent.invalid`). See
[DATA_PROVENANCE.md](DATA_PROVENANCE.md).

## Signing key honesty

The browser generates a non-extractable signing key (Ed25519, or ECDSA P-256 on engines without Ed25519) and
keeps it in IndexedDB for this browser profile only. The backend signs evidence packs with HMAC-SHA256 using a
local demo key (`EVIDENCE_SIGNING_KEY` overrides it). Neither key is bound to a person or an organization.

Browser-generated key proves artifact integrity and consistency, not PKI identity attestation.

## Reporting a vulnerability

Use GitHub private vulnerability reporting on this repository (Security tab, "Report a vulnerability").
Please include the affected file or route, reproduction steps against the seeded demo, and the impact you
observed. Do not open a public issue for a security report.
