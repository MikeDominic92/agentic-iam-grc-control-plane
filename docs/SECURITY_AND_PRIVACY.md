# Security and Privacy Notes

The disclosure policy lives in [SECURITY.md](../SECURITY.md) and the data sources in
[DATA_PROVENANCE.md](../DATA_PROVENANCE.md). This page lists the controls the code enforces.

- **Synthetic data only.** Generated from seed `20261207` with RFC 2606 `.example` and `.invalid` domains.
  No record describes a real person or tenant.
- **Human approval is mandatory.** No request is ever auto-approved. Approving a blocked request, exceeding
  4 hours, approving your own request, or approving as an AI agent returns HTTP 409 and writes a
  `jit_approval_rejected` receipt.
- **Tamper-evident receipts.** Every decision appends a SHA-256 hash-chained receipt. The Audit Receipts seal
  in the browser and `GET /api/receipts/verify` on the backend both recompute the chain from genesis.
- **Signed evidence.** `Export Signed ZIP` signs an RFC 8785 canonical manifest with a browser-generated,
  non-extractable key. Browser-generated key proves artifact integrity and consistency, not PKI identity
  attestation.
- **No egress from the demo.** The CSP sets `connect-src 'self'`; fonts and scripts are self-hosted and the
  build ships no sourcemaps.
- **Local state stays local.** Edits, decisions, and receipts live in this browser profile's `localStorage`
  and IndexedDB until `Reset Demo` or browser eviction.
- **Repository scanning.** `scripts/check_confidentiality.py` blocks non-reserved emails, key material, and
  attribution footers; `scripts/slop_gate.py` blocks banned copy and published `.map` files; CI runs gitleaks
  over the full history.
