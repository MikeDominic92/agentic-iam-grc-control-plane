# PRODUCT.md: AegisJIT

## 1. Product Purpose

AegisJIT (`agentic-iam-grc-control-plane`) is a standalone production control plane for Agentic IAM, Just-in-Time Access Governance, and Multi-Framework AI GRC Control Plane.
It runs with zero login and zero paid API keys, ships deterministic zero-PII synthetic data (`seed=20261207`), enforces mandatory human approval gates with SHA-256 audit receipts, and includes a live interactive Architecture and Proof Graph view plus an exportable high-resolution architecture card for executive and hiring-team sharing.

## 2. Declarative Scenario Profile Engine (Zero Code Forks)

A top-bar Profile Switcher and URL query parameter (`?profile=<preset-id>`) switch presets in under 1 second:

| Preset ID | Domain Archetype | Primary Demo Workflow |
| :--- | :--- | :--- |
| `conductorone-agentic-iga` | Agentic IGA Platform (ConductorOne) | Over-privileged AI agent requesting AWS *:* write scope, Okta SCIM pagination bug, quarterly access review revocation. |
| `tines-grc-automation` | Security Workflow GRC (Tines) | Expiring SOC 2 evidence auto-blocking customer questionnaire claims, vendor review queue behind human approval. |
| `exegy-drata-compliance` | Automated Compliance Admin (Exegy / Drata) | Post-partner-handoff IdP 403 connector failure, joiner-leaver active account drift, ISO 27001 evidence pack export. |
| `mozilla-grc-control-plane` | Enterprise Security GRC (Mozilla / Torq / Pearl) | Standing admin SOC 2 CC6.1 drift, ISO 42001 plus EU AI Act evidence gap, CSPM least-privilege remediation. |
| `principal-ccm-controls` | Continuous Controls Monitoring (Principal) | Terminated user with active entitlement caught by deterministic control test, KRI drill-down to source rows. |

## 3. Non-Negotiable Product Invariants

* **Zero-Key Instant Boot:** Starts cleanly with `python run.py` (SQLite) or `docker compose up` (PostgreSQL 16 + `pgvector`) in deterministic `mock` mode.
* **Zero Confidential Leakage:** Uses RFC 2606 safe domains (`.invalid`, `.example`) only. Zero real employer data, zero employer AI vendor names, and zero hidden personal URLs.
* **Statistical Evaluation Gate:** `evals/golden.jsonl` contains 60 labeled cases enforcing `policy_accuracy >= 0.98`, `wildcard_escalation_leak_rate == 0.00`, `crosswalk_exact_match >= 0.96`, `evidence_schema_validity == 1.00`.
