# 90-Second Walkthrough

A timed path through the live demo. Every step works on a fresh load with seed `20261207`.

| Time | Action | What to look for |
| :--- | :--- | :--- |
| 0 to 15s | Open the demo. The Access Risk Ledger folder is selected in the left rail. | 25 principals, 7 of them AI agents, with standing wildcard grants flagged. |
| 15 to 30s | Click `Block Wildcard *:* -> Scope 1h JIT` in the sticky command bar. | The Inspector drawer opens with `EXPLICIT_DENY`, the RULE SOD-001 theorem block, and the 1 hour least-privilege diff. |
| 30 to 50s | Open Policy and SoD Evaluator. Change a statement to `"Action": "*"`. | The verdict flips to `EXPLICIT_DENY` as you type, with the winning statement marked. Undo the edit and it returns to the previous verdict. |
| 50 to 65s | Open JIT Approval Desk. Approve a scoped request within 4 hours. | A new receipt is appended; requests over 4 hours or from terminated principals are refused. |
| 65 to 80s | Open Connector Drift, then OSCAL Evidence Packs. Click `Export Signed ZIP`. | The bundle downloads with `manifest.json`, `manifest.sig`, `pubkey.jwk`, and `verify.html`. |
| 80 to 90s | Click the Audit Receipts seal. Press `F5`. | The chain verifies from genesis and every change survives the reload. `Reset Demo` in the `⋯` menu restores the seed. |

To open a domain preset directly, append `?profile=<slug>` (see [TARGETS.md](TARGETS.md)).
