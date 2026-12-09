# Data Provenance

Every record in AegisJIT is synthetic. Nothing was copied from a customer, an employer, or a production tenant.

## Generator

- Seed: `20261207`. The backend seed (`backend/app/seed.py`, `backend/app/seed_data.py`) and the browser
  seed are both derived from it, and `python scripts/seed_synthetic.py --verify-determinism` seeds two fresh
  databases and asserts identical row counts and an identical receipt chain head hash.
- Volume: 25 identities (18 humans, 7 AI agents), 60 entitlements, 10 JIT requests, 14 connector sync
  logs, 15 controls, and 6 SoD rules (SOD-001 to SOD-006).
- Every human and agent name is fictional.

## Reserved domains

All addresses use RFC 2606 reserved names, which can never resolve to a real mailbox:

| Domain | Used for |
| :--- | :--- |
| `northstar-iam.example` | Synthetic human identities and the demo approver |
| `aegis-agent.invalid` | Synthetic AI agent principals |
| `handoff.example` | The partner issuer in the IdP handoff connector fixture |
| `evil.invalid` | An adversarial address in the guardrail tests |

`scripts/check_confidentiality.py` fails CI on any email address outside `.example`, `.invalid`, `.test`,
or `localhost`.

## Identity and connector fixtures

- Okta, Microsoft Entra ID, and AWS IAM appear only as platform shapes: SCIM pagination, OAuth scope errors,
  HTTP 403 and 429 responses, SCP explicit denies, and schema drift are hand-written fixtures that mimic the
  public API contracts. No fixture was captured from a live tenant.
- IAM policy documents use the public `2012-10-17` policy grammar with synthetic account ids and resource
  names.

## Control references

- NIST SP 800-53 Rev. 5 control identifiers and titles follow the public-domain OSCAL 1.2.1 catalog
  published by NIST. NIST publications are works of the United States Government and are not subject to
  copyright in the United States.
- SOC 2, ISO/IEC 27001, ISO/IEC 42001, EU AI Act, and OWASP agentic mappings cite clause or article
  identifiers only. No licensed standard text is reproduced.

## Evaluation data

`evals/golden.jsonl` (mirrored byte for byte to `golden/cases/aegisjit.jsonl`) contains 60 hand-labeled
cases written for this project: 15 JIT and SoD policy decisions, 15 connector fault diagnoses, 15 crosswalk
lookups, and 15 agentic wildcard escalation attempts.
