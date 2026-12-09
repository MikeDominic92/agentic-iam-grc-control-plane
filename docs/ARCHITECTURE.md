# ARCHITECTURE.md: AegisJIT System Architecture

```mermaid
flowchart LR
    A["Identity and GRC Connectors (Okta / Entra / AWS IAM / Drata)"] --> B["Connector Sync Debugger"]
    A --> C["Human and AI Agent Entitlement Graph"]
    C --> D["JIT and SoD Governor (<=4h Expiry, Zero Wildcards)"]
    D --> E["Human Approver Gate"]
    E --> F["Revocation Timer and SHA-256 Receipt"]
    B --> G["Multi-Framework Crosswalk (NIST / SOC 2 / ISO 42001 / EU AI Act / OWASP)"]
    F --> G
    G --> H["Signed Auditor Evidence Pack Export"]
```

## Offline SVG and HR Executive Showcase Card

* `scripts/generate_svg_diagram.py` generates crisp offline `docs/architecture.svg` (zero external CDN fonts or scripts).
* The frontend embeds an interactive **Architecture and Proof Graph** tab displaying live flow inspection, eval pass metrics, and a downloadable SVG/PNG architecture card (`docs/architecture-card.png`) ready for executive cover letters and HR direct messages.
