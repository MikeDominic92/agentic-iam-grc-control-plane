# Domain Competency Presets

AegisJIT ships six declarative presets in `profiles/*.json`. A preset changes which identities, JIT
requests, connector logs, and controls are surfaced first. It never forks code: every preset runs the same
policy evaluator, the same guardrails (SOD-001 to SOD-006), and the same 60 golden eval cases.

Open a preset by appending `?profile=<slug>` to the demo URL, for example
`https://aegisjit-flagship-26.netlify.app/?profile=tines-grc-automation`. The REST API accepts the same parameter
(`GET /api/identities?profile=<slug>`). An unknown slug falls back to the configured default preset.

| Preset slug | Domain archetype | What the preset opens and demonstrates |
| :--- | :--- | :--- |
| `default` | Reference workspace | The full entitlement graph, the AI agent `*:*` request blocked by SOD-001, the Okta SCIM pagination cutoff, and the receipt chain. |
| `conductorone-agentic-iga` | Agentic identity governance | An AI agent asking for `*:*` on a production bucket, the 1 hour least-privilege rewrite behind a human approver, and standing wildcard revocation in access review. |
| `tines-grc-automation` | Security workflow GRC automation | Stale SOC 2 evidence that auto-blocks questionnaire claims, a human-gated review queue, and HTTP 429 backoff on a sign-in feed. |
| `exegy-drata-compliance` | Compliance automation administration | An IdP issuer handoff that breaks evidence sync with HTTP 403, leavers who still hold active access, and an ISO 27001 evidence pack export. |
| `mozilla-grc-control-plane` | Enterprise security GRC | Standing admin drift against SOC 2 CC6.1, an ISO 42001 and EU AI Act monitoring evidence gap, and an SCP explicit deny handled with a scoped exception. |
| `principal-ccm-controls` | Continuous controls monitoring | A deterministic SQL control test that catches terminated users with live entitlements, KRI lineage to source rows, and a toxic role combination blocked by SOD-003. |

## Usage

```text
https://aegisjit-flagship-26.netlify.app/?profile=default
https://aegisjit-flagship-26.netlify.app/?profile=conductorone-agentic-iga
https://aegisjit-flagship-26.netlify.app/?profile=tines-grc-automation
https://aegisjit-flagship-26.netlify.app/?profile=exegy-drata-compliance
https://aegisjit-flagship-26.netlify.app/?profile=mozilla-grc-control-plane
https://aegisjit-flagship-26.netlify.app/?profile=principal-ccm-controls
```

Locally, the same parameter works against `python run.py` at `http://127.0.0.1:8000/?profile=<slug>`.
The preset schema is enforced by `backend/app/profiles.py` and `backend/tests/test_api_contract.py`.
