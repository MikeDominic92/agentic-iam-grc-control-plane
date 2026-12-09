/**
 * Deterministic synthetic seed (seed=20261207). Zero PII: RFC 2606 `.example` domains only.
 * Mirrors the Track 1 backend seed so the in-browser mock engine renders identical data.
 */
import type {
  Entitlement,
  Framework,
  Freshness,
  GrantType,
  IdentityStatus,
  PrincipalType,
  Privilege,
  Profile,
  Severity,
  SodRule,
  SourceSystem,
} from './types';

export const SEED = 20261207;
export const AS_OF = '2026-12-07T09:00:00Z';
export const PRIMARY_TENANT = 'corp.example';
export const PARTNER_TENANT = 'partner.example';
export const MAX_JIT_HOURS = 4;
export const GENESIS_HASH = '0'.repeat(64);

/** mulberry32: tiny deterministic PRNG so jitter is identical on every boot. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULT_PROFILE = 'conductorone-agentic-iga';

export const PROFILES: Profile[] = [
  {
    id: 'default',
    label: 'Reference Workspace',
    archetype: 'Agentic IAM and multi-framework GRC control plane',
    primary_workflow:
      'Review the entitlement graph, block an AI agent wildcard request, diagnose a broken connector, and export a signed evidence pack.',
    headline: 'Every grant in this vault is time-boxed, approved by a named human, and written to a SHA-256 receipt chain.',
    emphasis_frameworks: ['NIST 800-53', 'SOC 2', 'ISO 27001'],
    focus: { identity_id: 'ag-02', request_id: 'jit-001', log_id: 'cl-01', control_id: 'AC-6' },
  },
  {
    id: 'conductorone-agentic-iga',
    label: 'Agentic IGA Platform',
    archetype: 'Agentic identity governance and administration',
    primary_workflow:
      'Over-privileged AI agent requesting AWS *:* write scope, Okta SCIM pagination bug, quarterly access review revocation.',
    headline: 'Block an AI agent wildcard grant before it reaches production.',
    emphasis_frameworks: ['NIST 800-53', 'OWASP Agentic', 'SOC 2'],
    focus: { identity_id: 'ag-02', request_id: 'jit-001', log_id: 'cl-01', control_id: 'AC-6' },
  },
  {
    id: 'tines-grc-automation',
    label: 'Security Workflow GRC',
    archetype: 'Security workflow automation for GRC',
    primary_workflow:
      'Expiring SOC 2 evidence auto-blocking customer questionnaire claims, vendor review queue behind human approval.',
    headline: 'Stale SOC 2 evidence blocks questionnaire claims until refreshed.',
    emphasis_frameworks: ['SOC 2', 'ISO 27001', 'NIST 800-53'],
    focus: { identity_id: 'ag-07', request_id: 'jit-005', log_id: 'cl-02', control_id: 'AU-2' },
  },
  {
    id: 'exegy-drata-compliance',
    label: 'Automated Compliance Admin',
    archetype: 'Compliance automation administration',
    primary_workflow:
      'Post-partner-handoff IdP 403 connector failure, joiner-leaver active account drift, ISO 27001 evidence pack export.',
    headline: 'Diagnose an IdP 403 after a partner handoff and rebuild the ISO 27001 pack.',
    emphasis_frameworks: ['ISO 27001', 'SOC 2', 'NIST 800-53'],
    focus: { identity_id: 'h-07', request_id: 'jit-004', log_id: 'cl-11', control_id: 'IA-2' },
  },
  {
    id: 'mozilla-grc-control-plane',
    label: 'Enterprise Security GRC',
    archetype: 'Enterprise security GRC control plane',
    primary_workflow:
      'Standing admin SOC 2 CC6.1 drift, ISO 42001 plus EU AI Act evidence gap, CSPM least-privilege remediation.',
    headline: 'Close standing admin drift and the ISO 42001 plus EU AI Act evidence gap.',
    emphasis_frameworks: ['ISO 42001', 'EU AI Act', 'SOC 2'],
    focus: { identity_id: 'h-02', request_id: 'jit-003', log_id: 'cl-07', control_id: 'AC-6(5)' },
  },
  {
    id: 'principal-ccm-controls',
    label: 'Continuous Controls Monitoring',
    archetype: 'Continuous controls monitoring with KRI lineage',
    primary_workflow:
      'Terminated user with active entitlement caught by deterministic control test, KRI drill-down to source rows.',
    headline: 'Trace a failing KRI straight to the terminated identity rows behind it.',
    emphasis_frameworks: ['NIST 800-53', 'SOC 2', 'ISO 27001'],
    focus: { identity_id: 'h-06', request_id: 'jit-004', log_id: 'cl-08', control_id: 'AC-2(3)' },
  },
];

/* ------------------------------------------------------------------ */
/* Identities and entitlements                                          */
/* ------------------------------------------------------------------ */

export interface SeedEntitlement {
  system: SourceSystem;
  resource: string;
  permission: string;
  privilege: Privilege;
  grant_type: GrantType;
  granted_at: string;
  expires_at?: string;
  drift_reason?: string;
}

export interface SeedIdentity {
  id: string;
  display_name: string;
  handle: string;
  principal_type: PrincipalType;
  department: string;
  title: string;
  status: IdentityStatus;
  tenant: string;
  owner_id: string | null;
  last_activity_at: string;
  entitlements: SeedEntitlement[];
}

const g = (
  system: SourceSystem,
  resource: string,
  permission: string,
  privilege: Privilege,
  grant_type: GrantType,
  granted_at: string,
  extra: { expires_at?: string; drift_reason?: string } = {},
): SeedEntitlement => ({ system, resource, permission, privilege, grant_type, granted_at, ...extra });

export const SEED_IDENTITIES: SeedIdentity[] = [
  /* ---------------- Humans (18) ---------------- */
  {
    id: 'h-01', display_name: 'Avery Lin', handle: 'avery.lin', principal_type: 'human',
    department: 'Security', title: 'Security Engineering Manager', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-06T17:42:00Z',
    entitlements: [
      g('Okta', 'okta-org:corp', 'okta.roles.superAdmin', 'admin', 'standing', '2024-03-11',
        { drift_reason: 'Super admin held outside the break-glass vault for 270+ days.' }),
      g('AWS IAM', 'arn:aws:iam::210000000001:role/SecurityAudit', 'SecurityAudit', 'read', 'standing', '2025-01-08'),
      g('Drata', 'drata-workspace:corp', 'drata.evidence.read', 'read', 'standing', '2025-02-19'),
      g('Entra ID', 'group:sec-oncall', 'Group.Member', 'read', 'standing', '2025-06-02'),
    ],
  },
  {
    id: 'h-02', display_name: 'Jordan Okafor', handle: 'jordan.okafor', principal_type: 'human',
    department: 'Cloud Platform', title: 'Cloud Platform Engineer', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-07T08:12:00Z',
    entitlements: [
      g('AWS IAM', 'arn:aws:iam::210000000001:role/AdministratorAccess', 'AdministratorAccess', 'admin', 'standing', '2024-08-20',
        { drift_reason: 'Standing production admin; SOC 2 CC6.1 expects JIT elevation only.' }),
      g('AWS IAM', 'arn:aws:iam::210000000002:role/PlatformDeploy', 'codepipeline:StartPipelineExecution', 'write', 'standing', '2025-04-14'),
      g('Entra ID', 'app:platform-portal', 'Application.Read.All', 'read', 'standing', '2025-04-14'),
      g('Okta', 'app:aws-sso', 'okta.apps.assignment', 'read', 'standing', '2025-04-14'),
    ],
  },
  {
    id: 'h-03', display_name: 'Priya Raman', handle: 'priya.raman', principal_type: 'human',
    department: 'GRC', title: 'GRC Program Lead', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-07T07:55:00Z',
    entitlements: [
      g('Drata', 'drata-workspace:corp', 'drata.workspace.admin', 'admin', 'standing', '2024-11-02'),
      g('Drata', 'drata-workspace:corp', 'drata.evidence.approve', 'write', 'standing', '2024-11-02'),
      g('Okta', 'okta-org:corp', 'okta.users.read', 'read', 'standing', '2025-01-15'),
    ],
  },
  {
    id: 'h-04', display_name: 'Mateo Alvarez', handle: 'mateo.alvarez', principal_type: 'human',
    department: 'IT', title: 'IT Systems Administrator', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-06T22:03:00Z',
    entitlements: [
      g('Entra ID', 'tenant:corp.example', 'GlobalAdministrator', 'admin', 'standing', '2023-09-30',
        { drift_reason: 'Global Administrator assigned permanently instead of PIM eligible.' }),
      g('Okta', 'okta-org:corp', 'okta.users.manage', 'write', 'standing', '2024-02-12'),
      g('Okta', 'app:hris-connector', 'okta.apps.manage', 'write', 'standing', '2024-02-12'),
      g('Entra ID', 'group:it-helpdesk', 'Group.Member', 'read', 'standing', '2024-02-12'),
    ],
  },
  {
    id: 'h-05', display_name: 'Sana Whitfield', handle: 'sana.whitfield', principal_type: 'human',
    department: 'Finance', title: 'Accounts Payable Specialist', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-05T16:20:00Z',
    entitlements: [
      g('Entra ID', 'app:erp-finance', 'finance.vendor.create', 'write', 'standing', '2025-03-03'),
      g('Entra ID', 'app:erp-finance', 'finance.invoice.read', 'read', 'standing', '2025-03-03'),
      g('Okta', 'app:expense-portal', 'okta.apps.assignment', 'read', 'standing', '2025-03-03'),
    ],
  },
  {
    id: 'h-06', display_name: 'Noah Petrakis', handle: 'noah.petrakis', principal_type: 'human',
    department: 'Engineering', title: 'Former Data Engineer', status: 'terminated',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-11-29T03:14:00Z',
    entitlements: [
      g('Okta', 'okta-org:corp', 'okta.users.self', 'read', 'standing', '2024-06-17',
        { drift_reason: 'HRIS termination on 2026-11-20; Okta account still ACTIVE.' }),
      g('AWS IAM', 'arn:aws:iam::210000000002:role/DataLakeRead', 's3:GetObject', 'read', 'standing', '2024-06-17',
        { drift_reason: 'Access key used 9 days after termination.' }),
      g('Entra ID', 'group:data-eng', 'Group.Member', 'read', 'standing', '2024-06-17',
        { drift_reason: 'Group membership not removed by leaver workflow.' }),
    ],
  },
  {
    id: 'h-07', display_name: 'Ines Duarte', handle: 'ines.duarte', principal_type: 'human',
    department: 'Sales', title: 'Former Account Executive', status: 'terminated',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-11-26T11:48:00Z',
    entitlements: [
      g('Entra ID', 'app:crm', 'crm.accounts.export', 'write', 'standing', '2025-01-21',
        { drift_reason: 'Leaver event missed after IdP handoff; export right still active.' }),
      g('Okta', 'app:crm', 'okta.apps.assignment', 'read', 'standing', '2025-01-21',
        { drift_reason: 'SCIM deprovision never received (pagination cutoff).' }),
    ],
  },
  {
    id: 'h-08', display_name: 'Kai Morgan', handle: 'kai.morgan', principal_type: 'human',
    department: 'Reliability', title: 'Site Reliability Engineer', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-07T08:40:00Z',
    entitlements: [
      g('AWS IAM', 'arn:aws:iam::210000000001:role/OnCallElevated', 'ec2:RebootInstances', 'write', 'ephemeral', '2026-12-07',
        { expires_at: '2026-12-07T11:00:00Z' }),
      g('AWS IAM', 'arn:aws:iam::210000000001:role/ReadOnly', 'ReadOnlyAccess', 'read', 'standing', '2025-05-30'),
      g('Okta', 'app:pager', 'okta.apps.assignment', 'read', 'standing', '2025-05-30'),
    ],
  },
  {
    id: 'h-09', display_name: 'Leah Brennan', handle: 'leah.brennan', principal_type: 'human',
    department: 'Analytics', title: 'Data Analyst', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-06T15:09:00Z',
    entitlements: [
      g('AWS IAM', 'arn:aws:s3:::analytics-curated', 's3:GetObject', 'read', 'standing', '2025-07-07'),
      g('Okta', 'app:bi-dashboards', 'okta.apps.assignment', 'read', 'standing', '2025-07-07'),
    ],
  },
  {
    id: 'h-10', display_name: 'Omar Haddad', handle: 'omar.haddad', principal_type: 'human',
    department: 'Sales Operations', title: 'Sales Operations Analyst', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-06T18:30:00Z',
    entitlements: [
      g('Okta', 'app:crm', 'okta.apps.assignment', 'read', 'standing', '2025-02-10'),
      g('Entra ID', 'app:crm', 'crm.reports.read', 'read', 'standing', '2025-02-10'),
    ],
  },
  {
    id: 'h-11', display_name: 'Chloe Fontaine', handle: 'chloe.fontaine', principal_type: 'human',
    department: 'People Operations', title: 'HRIS Partner', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-05T10:02:00Z',
    entitlements: [
      g('Okta', 'app:hris', 'hris.payroll.edit', 'write', 'standing', '2024-10-01'),
      g('Okta', 'okta-org:corp', 'okta.users.read', 'read', 'standing', '2024-10-01'),
    ],
  },
  {
    id: 'h-12', display_name: 'Ravi Menon', handle: 'ravi.menon', principal_type: 'human',
    department: 'Engineering', title: 'Backend Engineer', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-07T08:05:00Z',
    entitlements: [
      g('AWS IAM', 'arn:aws:iam::210000000003:role/DevDeploy', 'lambda:UpdateFunctionCode', 'write', 'standing', '2025-09-12'),
    ],
  },
  {
    id: 'h-13', display_name: 'Grace Tanaka', handle: 'grace.tanaka', principal_type: 'human',
    department: 'Internal Audit', title: 'Internal Auditor', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-04T13:22:00Z',
    entitlements: [
      g('Drata', 'drata-workspace:corp', 'drata.evidence.read', 'read', 'standing', '2025-10-06'),
    ],
  },
  {
    id: 'h-14', display_name: 'Diego Santos', handle: 'diego.santos', principal_type: 'human',
    department: 'Support', title: 'Support Team Lead', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-07T06:58:00Z',
    entitlements: [
      g('Okta', 'okta-org:corp', 'okta.users.read', 'read', 'standing', '2025-01-30'),
      g('Okta', 'app:helpdesk', 'okta.apps.assignment', 'read', 'standing', '2025-01-30'),
    ],
  },
  {
    id: 'h-15', display_name: 'Hannah Kowalski', handle: 'hannah.kowalski', principal_type: 'human',
    department: 'Security', title: 'Security Analyst', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-07T08:31:00Z',
    entitlements: [
      g('AWS IAM', 'arn:aws:iam::210000000001:role/SecurityAudit', 'SecurityAudit', 'read', 'standing', '2025-08-18'),
      g('Entra ID', 'app:siem', 'siem.alerts.triage', 'write', 'standing', '2025-08-18'),
    ],
  },
  {
    id: 'h-16', display_name: 'Ethan Brooks', handle: 'ethan.brooks', principal_type: 'human',
    department: 'Partner Delivery', title: 'Implementation Contractor', status: 'active',
    tenant: PARTNER_TENANT, owner_id: 'h-04', last_activity_at: '2026-12-03T19:45:00Z',
    entitlements: [
      g('Entra ID', 'tenant:corp.example', 'GuestUser', 'read', 'standing', '2025-11-04'),
      g('Okta', 'app:project-tracker', 'okta.apps.assignment', 'read', 'ephemeral', '2026-12-01',
        { expires_at: '2026-12-31T00:00:00Z', drift_reason: 'Guest access expiry exceeds the 30-day partner policy.' }),
    ],
  },
  {
    id: 'h-17', display_name: 'Zoe Adeyemi', handle: 'zoe.adeyemi', principal_type: 'human',
    department: 'Engineering', title: 'Release Manager', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-07T07:15:00Z',
    entitlements: [
      g('AWS IAM', 'arn:aws:iam::210000000001:role/ReleaseDeploy', 'codepipeline:StartPipelineExecution', 'write', 'standing', '2025-03-27'),
      g('AWS IAM', 'arn:aws:iam::210000000001:role/ReleaseApprove', 'codepipeline:PutApprovalResult', 'write', 'standing', '2025-03-27',
        { drift_reason: 'Holds both deploy and approve on production pipeline (SoD).' }),
      g('Okta', 'app:change-calendar', 'okta.apps.assignment', 'read', 'standing', '2025-03-27'),
    ],
  },
  {
    id: 'h-18', display_name: 'Marcus Lindqvist', handle: 'marcus.lindqvist', principal_type: 'human',
    department: 'Finance', title: 'Finance Controller', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: null, last_activity_at: '2026-12-06T09:11:00Z',
    entitlements: [
      g('Entra ID', 'app:erp-finance', 'finance.payment.approve', 'write', 'standing', '2024-12-12'),
    ],
  },

  /* ---------------- AI agent principals (7) ---------------- */
  {
    id: 'ag-01', display_name: 'Access Review Agent', handle: 'access-review-agent', principal_type: 'ai_agent',
    department: 'GRC', title: 'Quarterly access review assistant', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: 'h-03', last_activity_at: '2026-12-07T08:50:00Z',
    entitlements: [
      g('Okta', 'okta-org:corp', 'okta.users.read', 'read', 'standing', '2026-09-01'),
      g('Drata', 'drata-workspace:corp', 'drata.evidence.read', 'read', 'standing', '2026-09-01'),
    ],
  },
  {
    id: 'ag-02', display_name: 'Provisioning Agent', handle: 'provisioning-agent', principal_type: 'ai_agent',
    department: 'IT', title: 'Autonomous joiner and mover provisioning', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: 'h-04', last_activity_at: '2026-12-07T08:58:00Z',
    entitlements: [
      g('AWS IAM', '*', '*:*', 'admin', 'standing', '2026-10-14',
        { drift_reason: 'Standing *:* on every resource; agent bootstrap role never scoped down.' }),
      g('Okta', 'okta-org:corp', 'okta.users.manage', 'write', 'standing', '2026-10-14'),
      g('Entra ID', 'tenant:corp.example', 'User.ReadWrite.All', 'write', 'standing', '2026-10-14'),
    ],
  },
  {
    id: 'ag-03', display_name: 'Evidence Collector Agent', handle: 'evidence-collector', principal_type: 'ai_agent',
    department: 'GRC', title: 'Continuous evidence collection', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: 'h-03', last_activity_at: '2026-12-07T08:44:00Z',
    entitlements: [
      g('Drata', 'drata-workspace:corp', 'drata.evidence.write', 'write', 'standing', '2026-08-22'),
      g('AWS IAM', 'arn:aws:iam::210000000001:role/ConfigRead', 'config:GetComplianceDetailsByRule', 'read', 'standing', '2026-08-22'),
    ],
  },
  {
    id: 'ag-04', display_name: 'Ticket Triage Agent', handle: 'ticket-triage', principal_type: 'ai_agent',
    department: 'Support', title: 'Access request triage', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: 'h-14', last_activity_at: '2026-12-07T08:36:00Z',
    entitlements: [
      g('Entra ID', 'tenant:corp.example', 'User.Read.All', 'read', 'standing', '2026-07-19'),
      g('Okta', 'okta-org:corp', 'okta.groups.read', 'read', 'standing', '2026-07-19'),
    ],
  },
  {
    id: 'ag-05', display_name: 'CSPM Remediation Agent', handle: 'cspm-remediation', principal_type: 'ai_agent',
    department: 'Cloud Platform', title: 'Cloud posture least-privilege remediation', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: 'h-02', last_activity_at: '2026-12-07T08:21:00Z',
    entitlements: [
      g('AWS IAM', 'arn:aws:iam::210000000004:role/SandboxRemediate', 'iam:*', 'admin', 'standing', '2026-06-30',
        { drift_reason: 'Service wildcard iam:* lets the agent mint its own policies.' }),
      g('AWS IAM', 'arn:aws:iam::210000000001:role/PostureRead', 'ec2:DescribeSecurityGroups', 'read', 'standing', '2026-06-30'),
      g('AWS IAM', 'arn:aws:iam::210000000001:role/PostureRead', 'securityhub:GetFindings', 'read', 'standing', '2026-06-30'),
    ],
  },
  {
    id: 'ag-06', display_name: 'SCIM Sync Agent', handle: 'scim-sync', principal_type: 'ai_agent',
    department: 'IT', title: 'Directory synchronization worker', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: 'h-04', last_activity_at: '2026-12-07T08:59:00Z',
    entitlements: [
      g('Okta', 'okta-org:corp', 'okta.groups.*', 'admin', 'standing', '2026-05-11',
        { drift_reason: 'Scope wildcard okta.groups.* exceeds the read plus membership sync need.' }),
      g('Okta', 'okta-org:corp', 'okta.users.read', 'read', 'standing', '2026-05-11'),
    ],
  },
  {
    id: 'ag-07', display_name: 'Vendor Review Agent', handle: 'vendor-review', principal_type: 'ai_agent',
    department: 'GRC', title: 'Third-party risk questionnaire drafting', status: 'active',
    tenant: PRIMARY_TENANT, owner_id: 'h-03', last_activity_at: '2026-12-07T08:27:00Z',
    entitlements: [
      g('Drata', 'drata-workspace:corp', 'drata.vendors.read', 'read', 'standing', '2026-09-15'),
      g('Drata', 'drata-workspace:corp', 'drata.questionnaires.draft', 'write', 'standing', '2026-09-15'),
    ],
  },
];

export function emailFor(identity: SeedIdentity): string {
  return identity.principal_type === 'ai_agent'
    ? `${identity.handle}@agents.${identity.tenant}`
    : `${identity.handle}@${identity.tenant}`;
}

export function isWildcardScope(permission: string, resource = ''): boolean {
  const p = permission.trim();
  return p === '*' || p.includes('*:*') || p.endsWith(':*') || p.endsWith('.*') || resource.trim() === '*';
}

export function buildEntitlements(identity: SeedIdentity, startIndex: number): Entitlement[] {
  return identity.entitlements.map((e, i) => ({
    id: `ent-${String(startIndex + i + 1).padStart(3, '0')}`,
    identity_id: identity.id,
    system: e.system,
    resource: e.resource,
    permission: e.permission,
    privilege: e.privilege,
    grant_type: e.grant_type,
    is_wildcard: isWildcardScope(e.permission, e.resource),
    granted_at: `${e.granted_at.slice(0, 10)}T00:00:00Z`,
    expires_at: e.expires_at ?? null,
    drift_reason: e.drift_reason ?? null,
  }));
}

/* ------------------------------------------------------------------ */
/* Separation of Duties rules (8)                                       */
/* ------------------------------------------------------------------ */

export const SOD_RULES: SodRule[] = [
  { id: 'SOD-01', name: 'Vendor create vs payment release', description: 'One person must not both create a vendor and release payment to it.', conflicting_scopes: ['finance.vendor.create', 'finance.payment.release'], severity: 'critical', control_id: 'AC-5' },
  { id: 'SOD-02', name: 'Deploy vs approve production change', description: 'The deployer of a production change cannot also approve it.', conflicting_scopes: ['codepipeline:StartPipelineExecution', 'codepipeline:PutApprovalResult'], severity: 'high', control_id: 'CM-3' },
  { id: 'SOD-03', name: 'Policy author vs policy attach', description: 'Authoring IAM policies and attaching them to roles stay split.', conflicting_scopes: ['iam:CreatePolicy', 'iam:AttachRolePolicy'], severity: 'high', control_id: 'AC-6' },
  { id: 'SOD-04', name: 'Provisioner vs access certifier', description: 'Whoever provisions users cannot certify the same access review.', conflicting_scopes: ['okta.users.manage', 'review.certify'], severity: 'high', control_id: 'AC-2' },
  { id: 'SOD-05', name: 'Evidence write vs evidence approve', description: 'Evidence producers cannot approve their own evidence.', conflicting_scopes: ['drata.evidence.write', 'drata.evidence.approve'], severity: 'medium', control_id: 'AU-9' },
  { id: 'SOD-06', name: 'Payroll edit vs payroll approve', description: 'Payroll changes require a second, independent approver.', conflicting_scopes: ['hris.payroll.edit', 'hris.payroll.approve'], severity: 'critical', control_id: 'AC-5' },
  { id: 'SOD-07', name: 'Key deletion vs key usage', description: 'Principals that decrypt with a key cannot schedule its deletion.', conflicting_scopes: ['kms:Decrypt', 'kms:ScheduleKeyDeletion'], severity: 'high', control_id: 'SC-12' },
  { id: 'SOD-08', name: 'Audit log tamper', description: 'Nobody may hold both log delivery control and trail deletion.', conflicting_scopes: ['cloudtrail:StopLogging', 'cloudtrail:DeleteTrail'], severity: 'critical', control_id: 'AU-9' },
];

/* ------------------------------------------------------------------ */
/* JIT access requests (10)                                             */
/* ------------------------------------------------------------------ */

export interface SeedJitRequest {
  id: string;
  identity_id: string;
  system: SourceSystem;
  resource: string;
  scope: string;
  requested_hours: number;
  justification: string;
  target_tenant: string;
  created_at: string;
}

export const SEED_JIT_REQUESTS: SeedJitRequest[] = [
  { id: 'jit-001', identity_id: 'ag-02', system: 'AWS IAM', resource: 'arn:aws:iam::210000000001:role/prod-bootstrap', scope: '*:*', requested_hours: 2, justification: 'Provision new joiner cohort across all production accounts.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:02:00Z' },
  { id: 'jit-002', identity_id: 'h-05', system: 'Entra ID', resource: 'app:erp-finance', scope: 'finance.payment.release', requested_hours: 2, justification: 'Release quarter-end vendor payments while controller is out.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:06:00Z' },
  { id: 'jit-003', identity_id: 'h-08', system: 'AWS IAM', resource: 'arn:aws:iam::210000000001:role/OnCallElevated', scope: 'ec2:RebootInstances', requested_hours: 8, justification: 'Keep reboot rights for the full on-call shift.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:11:00Z' },
  { id: 'jit-004', identity_id: 'h-06', system: 'Okta', resource: 'app:data-warehouse', scope: 'okta.apps.assignment', requested_hours: 1, justification: 'Pull final handover report.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:15:00Z' },
  { id: 'jit-005', identity_id: 'ag-07', system: 'Drata', resource: 'drata-workspace:partner', scope: 'drata.vendors.write', requested_hours: 2, justification: 'Write vendor review results into the partner workspace.', target_tenant: PARTNER_TENANT, created_at: '2026-12-07T08:19:00Z' },
  { id: 'jit-006', identity_id: 'h-12', system: 'AWS IAM', resource: 'arn:aws:s3:::billing-exports-prod', scope: 's3:GetObject', requested_hours: 2, justification: 'Reproduce invoice rounding bug from ticket FIN-2291.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:23:00Z' },
  { id: 'jit-007', identity_id: 'h-15', system: 'AWS IAM', resource: 'arn:aws:logs:us-east-1:210000000001:log-group:/prod/auth', scope: 'logs:FilterLogEvents', requested_hours: 1, justification: 'Investigate impossible-travel alert SEC-4410.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:27:00Z' },
  { id: 'jit-008', identity_id: 'ag-01', system: 'Okta', resource: 'okta-org:corp', scope: 'okta.groups.read', requested_hours: 2, justification: 'Enumerate group owners for Q4 access review campaign.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:31:00Z' },
  { id: 'jit-009', identity_id: 'h-14', system: 'Okta', resource: 'okta-org:corp', scope: 'okta.users.resetPassword', requested_hours: 4, justification: 'Cover helpdesk password resets during regional outage.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:35:00Z' },
  { id: 'jit-010', identity_id: 'ag-03', system: 'Drata', resource: 'drata-workspace:corp', scope: 'drata.evidence.read', requested_hours: 3, justification: 'Re-collect expiring SOC 2 CC7.2 monitoring evidence.', target_tenant: PRIMARY_TENANT, created_at: '2026-12-07T08:39:00Z' },
];

/* ------------------------------------------------------------------ */
/* Connector sync logs (14)                                             */
/* ------------------------------------------------------------------ */

export interface SeedConnectorLog {
  id: string;
  connector_name: string;
  provider: 'okta' | 'entra' | 'aws' | 'drata';
  operation: string;
  endpoint: string;
  method: string;
  http_status: number;
  severity: Severity;
  observed_at: string;
  headline: string;
  payload: Record<string, unknown>;
}

export const SEED_CONNECTOR_LOGS: SeedConnectorLog[] = [
  {
    id: 'cl-01', connector_name: 'Okta SCIM Users', provider: 'okta', operation: 'scim.users.list',
    endpoint: 'https://corp.okta.example/scim/v2/Users?startIndex=201&count=200', method: 'GET', http_status: 200, severity: 'high',
    observed_at: '2026-12-07T06:00:12Z', headline: 'Sync finished with 200 of 1,240 users',
    payload: { http_status: 200, connector: 'okta-scim', request: { startIndex: 201, count: 200 }, response: { totalResults: 1240, itemsPerPage: 200, Resources_returned: 200, link_next: null }, sync: { pages_fetched: 1, expected_pages: 7, stopped_reason: 'next link absent' } },
  },
  {
    id: 'cl-02', connector_name: 'Okta System Log', provider: 'okta', operation: 'logs.system.poll',
    endpoint: 'https://corp.okta.example/api/v1/logs?since=2026-12-07T05:00:00Z', method: 'GET', http_status: 429, severity: 'medium',
    observed_at: '2026-12-07T06:05:40Z', headline: 'Rate limit exhausted during system log poll',
    payload: { http_status: 429, connector: 'okta-system-log', headers: { 'x-rate-limit-limit': '120', 'x-rate-limit-remaining': '0', 'x-rate-limit-reset': '1796623600' }, error: { errorCode: 'E0000047', errorSummary: 'API call exceeded rate limit due to too many requests.' }, retry_policy: { attempts: 6, backoff: 'none' } },
  },
  {
    id: 'cl-03', connector_name: 'Okta SCIM Groups', provider: 'okta', operation: 'scim.groups.list',
    endpoint: 'https://corp.okta.example/scim/v2/Groups', method: 'GET', http_status: 401, severity: 'high',
    observed_at: '2026-12-07T06:10:03Z', headline: 'Bearer token rejected as expired',
    payload: { http_status: 401, connector: 'okta-scim', headers: { 'www-authenticate': 'Bearer error="invalid_token", error_description="The access token expired"' }, token: { issued_at: '2026-12-06T05:59:00Z', expires_in: 86400, rotated: false } },
  },
  {
    id: 'cl-04', connector_name: 'Entra Graph Users Delta', provider: 'entra', operation: 'graph.users.delta',
    endpoint: 'https://graph.entra.example/v1.0/users/delta', method: 'GET', http_status: 403, severity: 'high',
    observed_at: '2026-12-07T06:14:51Z', headline: 'Graph denied the users delta query',
    payload: { http_status: 403, connector: 'entra-graph', error: { code: 'Authorization_RequestDenied', message: 'Insufficient privileges to complete the operation.' }, token_claims: { roles: ['User.ReadBasic.All'], required_scope: 'User.Read.All' } },
  },
  {
    id: 'cl-05', connector_name: 'Entra Graph Sign-ins', provider: 'entra', operation: 'graph.auditLogs.signIns',
    endpoint: 'https://graph.entra.example/v1.0/auditLogs/signIns', method: 'GET', http_status: 401, severity: 'critical',
    observed_at: '2026-12-07T06:20:17Z', headline: 'Token tenant does not match the configured tenant',
    payload: { http_status: 401, connector: 'entra-graph', error: { code: 'InvalidAuthenticationToken', message: 'Access token tenant mismatch.' }, token_claims: { tid: 'tenant-partner.example', aud: 'graph' }, expected_tenant: 'tenant-corp.example', token_tenant: 'tenant-partner.example' },
  },
  {
    id: 'cl-06', connector_name: 'Entra Group Membership', provider: 'entra', operation: 'graph.groups.members',
    endpoint: 'https://graph.entra.example/v1.0/groups/sec-oncall/members', method: 'GET', http_status: 200, severity: 'medium',
    observed_at: '2026-12-07T06:24:33Z', headline: 'Membership rows missing userPrincipalName',
    payload: { http_status: 200, connector: 'entra-graph', schema: { expected_fields: ['id', 'userPrincipalName', 'accountEnabled'], missing_fields: ['userPrincipalName'], unexpected_fields: ['upn_v2'] }, rows_rejected: 37 },
  },
  {
    id: 'cl-07', connector_name: 'AWS IAM ListUsers', provider: 'aws', operation: 'iam.ListUsers',
    endpoint: 'https://iam.aws.example/?Action=ListUsers', method: 'POST', http_status: 403, severity: 'critical',
    observed_at: '2026-12-07T06:31:08Z', headline: 'Explicit deny from organization SCP',
    payload: { http_status: 403, connector: 'aws-iam', error: { Code: 'AccessDenied', Message: 'User: arn:aws:sts::210000000001:assumed-role/GrcCollector/session is not authorized to perform: iam:ListUsers with an explicit deny in a service control policy' }, scp_id: 'p-denyiamread', account: '210000000001' },
  },
  {
    id: 'cl-08', connector_name: 'AWS IAM Authorization Details', provider: 'aws', operation: 'iam.GetAccountAuthorizationDetails',
    endpoint: 'https://iam.aws.example/?Action=GetAccountAuthorizationDetails', method: 'POST', http_status: 200, severity: 'high',
    observed_at: '2026-12-07T06:36:44Z', headline: 'Truncated response ingested as complete',
    payload: { http_status: 200, connector: 'aws-iam', response: { IsTruncated: true, Marker: 'AAEAAc1fZ9xq', UserDetailList_count: 100, RoleDetailList_count: 100 }, sync: { pages_fetched: 1, followed_marker: false } },
  },
  {
    id: 'cl-09', connector_name: 'AWS STS AssumeRole', provider: 'aws', operation: 'sts.AssumeRole',
    endpoint: 'https://sts.aws.example/?Action=AssumeRole', method: 'POST', http_status: 403, severity: 'high',
    observed_at: '2026-12-07T06:40:02Z', headline: 'Cross-account role assumption refused',
    payload: { http_status: 403, connector: 'aws-sts', error: { Code: 'AccessDenied', Message: 'Not authorized to perform sts:AssumeRole' }, role_arn: 'arn:aws:iam::210000000009:role/GrcReadOnly', external_id_sent: 'corp-grc-2026', external_id_expected_tenant: 'partner.example', expected_tenant: 'corp.example', token_tenant: 'partner.example' },
  },
  {
    id: 'cl-10', connector_name: 'AWS IAM Credential Report', provider: 'aws', operation: 'iam.GenerateCredentialReport',
    endpoint: 'https://iam.aws.example/?Action=GenerateCredentialReport', method: 'POST', http_status: 400, severity: 'medium',
    observed_at: '2026-12-07T06:45:29Z', headline: 'Throttled while generating credential report',
    payload: { http_status: 400, connector: 'aws-iam', error: { Code: 'Throttling', Message: 'Rate exceeded' }, retry_policy: { attempts: 3, backoff: 'fixed 100ms' } },
  },
  {
    id: 'cl-11', connector_name: 'Drata Evidence Sync', provider: 'drata', operation: 'drata.evidence.sync',
    endpoint: 'https://api.drata.example/public/evidence', method: 'POST', http_status: 403, severity: 'critical',
    observed_at: '2026-12-07T06:50:15Z', headline: 'IdP integration owner deactivated after partner handoff',
    payload: { http_status: 403, connector: 'drata-evidence', error: { code: 'integration_owner_deactivated', message: 'The Okta integration owner was deactivated during the partner handoff.' }, idp: 'okta', integration_owner: 'former-admin@partner.example', handoff_completed_at: '2026-11-18T00:00:00Z' },
  },
  {
    id: 'cl-12', connector_name: 'Drata Personnel Sync', provider: 'drata', operation: 'drata.personnel.sync',
    endpoint: 'https://api.drata.example/public/personnel', method: 'GET', http_status: 401, severity: 'high',
    observed_at: '2026-12-07T06:55:48Z', headline: 'API key expired; personnel list stale',
    payload: { http_status: 401, connector: 'drata-personnel', error: { code: 'expired_token', message: 'API key expired on 2026-12-01.' }, api_key: { key_id: 'drk_7f3a', expired_at: '2026-12-01T00:00:00Z' } },
  },
  {
    id: 'cl-13', connector_name: 'Drata Controls API', provider: 'drata', operation: 'drata.controls.list',
    endpoint: 'https://api.drata.example/public/controls', method: 'GET', http_status: 200, severity: 'low',
    observed_at: '2026-12-07T07:01:06Z', headline: 'Control code field renamed upstream',
    payload: { http_status: 200, connector: 'drata-controls', schema: { expected_fields: ['code', 'name', 'frameworks'], missing_fields: ['code'], unexpected_fields: ['control_code', 'framework_version'] }, rows_rejected: 4 },
  },
  {
    id: 'cl-14', connector_name: 'Okta Admin to Drata Handoff', provider: 'okta', operation: 'okta.apps.users.assign',
    endpoint: 'https://corp.okta.example/api/v1/apps/drata/users', method: 'GET', http_status: 403, severity: 'high',
    observed_at: '2026-12-07T07:06:22Z', headline: 'Okta admin role moved during partner handoff',
    payload: { http_status: 403, connector: 'okta-admin', error: { errorCode: 'E0000006', errorSummary: 'You do not have permission to perform the requested action' }, admin_role_transferred_to: 'ops-admin@partner.example', handoff_ticket: 'HANDOFF-118' },
  },
];

/* ------------------------------------------------------------------ */
/* Frameworks and 15 crosswalk controls                                 */
/* ------------------------------------------------------------------ */

export const FRAMEWORKS: Framework[] = [
  { id: 'NIST 800-53', name: 'NIST SP 800-53', version: 'Rev. 5 (OSCAL)' },
  { id: 'SOC 2', name: 'SOC 2 Trust Services Criteria', version: '2017 (rev. 2022)' },
  { id: 'ISO 27001', name: 'ISO/IEC 27001', version: '2022 Annex A' },
  { id: 'ISO 42001', name: 'ISO/IEC 42001', version: '2023 Annex A' },
  { id: 'EU AI Act', name: 'EU AI Act', version: 'Regulation 2024/1689' },
  { id: 'OWASP Agentic', name: 'OWASP Agentic Top 10', version: '2026' },
];

export type CheckId =
  | 'terminated_active'
  | 'wildcard'
  | 'sod'
  | 'standing_admin'
  | 'agent_owner'
  | 'none';

export interface SeedControl {
  control_id: string;
  title: string;
  family: string;
  mappings: Record<string, string[]>;
  evidence_source: string;
  collected_at: string;
  ttl_days: number;
  check: CheckId;
  sql: string;
  kri_name: string;
}

export const SEED_CONTROLS: SeedControl[] = [
  {
    control_id: 'AC-2', title: 'Account Management', family: 'Access Control',
    mappings: { 'NIST 800-53': ['AC-2'], 'SOC 2': ['CC6.2'], 'ISO 27001': ['A.5.16'], 'ISO 42001': ['A.3.2'], 'EU AI Act': ['Art. 26'], 'OWASP Agentic': ['ASI03'] },
    evidence_source: 'Quarterly access review export', collected_at: '2026-10-01', ttl_days: 90, check: 'agent_owner',
    sql: "SELECT i.id, i.display_name, 'unowned agent' AS detail\nFROM identities i\nWHERE i.principal_type = 'ai_agent'\n  AND i.owner_id IS NULL;",
    kri_name: 'AI agents without an accountable human owner',
  },
  {
    control_id: 'AC-2(3)', title: 'Disable Accounts', family: 'Access Control',
    mappings: { 'NIST 800-53': ['AC-2(3)'], 'SOC 2': ['CC6.2', 'CC6.3'], 'ISO 27001': ['A.5.18'], 'ISO 42001': [], 'EU AI Act': [], 'OWASP Agentic': [] },
    evidence_source: 'HRIS leaver reconciliation', collected_at: '2026-11-24', ttl_days: 30, check: 'terminated_active',
    sql: "SELECT i.id, i.display_name, e.system, e.permission\nFROM identities i\nJOIN entitlements e ON e.identity_id = i.id\nWHERE i.status = 'terminated'\n  AND (e.expires_at IS NULL OR e.expires_at > :as_of);",
    kri_name: 'Terminated identities with active entitlements',
  },
  {
    control_id: 'AC-3', title: 'Access Enforcement', family: 'Access Control',
    mappings: { 'NIST 800-53': ['AC-3'], 'SOC 2': ['CC6.1'], 'ISO 27001': ['A.5.15'], 'ISO 42001': ['A.9.2'], 'EU AI Act': ['Art. 15'], 'OWASP Agentic': ['ASI02'] },
    evidence_source: 'Policy decision log (JIT governor)', collected_at: '2026-12-01', ttl_days: 30, check: 'none',
    sql: "SELECT r.id, r.identity_id, r.policy_decision\nFROM jit_access_requests r\nWHERE r.status = 'approved'\n  AND r.policy_decision <> 'READY_FOR_HUMAN_GATE';",
    kri_name: 'Approved requests that bypassed policy',
  },
  {
    control_id: 'AC-5', title: 'Separation of Duties', family: 'Access Control',
    mappings: { 'NIST 800-53': ['AC-5'], 'SOC 2': ['CC6.3'], 'ISO 27001': ['A.5.3'], 'ISO 42001': ['A.3.2'], 'EU AI Act': [], 'OWASP Agentic': ['ASI03'] },
    evidence_source: 'SoD rule engine snapshot', collected_at: '2026-11-30', ttl_days: 30, check: 'sod',
    sql: "SELECT i.id, i.display_name, a.permission || ' + ' || b.permission AS conflict\nFROM identities i\nJOIN entitlements a ON a.identity_id = i.id\nJOIN entitlements b ON b.identity_id = i.id\nJOIN sod_policy_rules s\n  ON s.scope_a = a.permission AND s.scope_b = b.permission;",
    kri_name: 'Identities holding both sides of an SoD rule',
  },
  {
    control_id: 'AC-6', title: 'Least Privilege', family: 'Access Control',
    mappings: { 'NIST 800-53': ['AC-6'], 'SOC 2': ['CC6.1', 'CC6.3'], 'ISO 27001': ['A.8.2'], 'ISO 42001': ['A.9.2'], 'EU AI Act': ['Art. 15'], 'OWASP Agentic': ['ASI03', 'ASI02'] },
    evidence_source: 'Entitlement graph wildcard scan', collected_at: '2026-12-05', ttl_days: 30, check: 'wildcard',
    sql: "SELECT i.id, i.display_name, e.system, e.permission\nFROM identities i\nJOIN entitlements e ON e.identity_id = i.id\nWHERE e.permission = '*:*'\n   OR e.permission LIKE '%:*'\n   OR e.permission LIKE '%.*'\n   OR e.resource = '*';",
    kri_name: 'Standing wildcard grants',
  },
  {
    control_id: 'AC-6(5)', title: 'Privileged Accounts', family: 'Access Control',
    mappings: { 'NIST 800-53': ['AC-6(5)'], 'SOC 2': ['CC6.1'], 'ISO 27001': ['A.8.2'], 'ISO 42001': [], 'EU AI Act': [], 'OWASP Agentic': ['ASI03'] },
    evidence_source: 'Privileged role inventory', collected_at: '2026-11-15', ttl_days: 30, check: 'standing_admin',
    sql: "SELECT i.id, i.display_name, e.system, e.permission\nFROM identities i\nJOIN entitlements e ON e.identity_id = i.id\nWHERE e.privilege = 'admin'\n  AND e.grant_type = 'standing';",
    kri_name: 'Standing admin grants outside JIT',
  },
  {
    control_id: 'IA-2', title: 'Identification and Authentication', family: 'Identification and Authentication',
    mappings: { 'NIST 800-53': ['IA-2'], 'SOC 2': ['CC6.1'], 'ISO 27001': ['A.8.5'], 'ISO 42001': [], 'EU AI Act': [], 'OWASP Agentic': ['ASI03'] },
    evidence_source: 'IdP MFA enforcement export', collected_at: '2026-11-20', ttl_days: 30, check: 'none',
    sql: "SELECT i.id, i.display_name\nFROM identities i\nWHERE i.principal_type = 'human'\n  AND i.mfa_enrolled = FALSE;",
    kri_name: 'Humans without phishing-resistant MFA',
  },
  {
    control_id: 'IA-5', title: 'Authenticator Management', family: 'Identification and Authentication',
    mappings: { 'NIST 800-53': ['IA-5'], 'SOC 2': ['CC6.1'], 'ISO 27001': ['A.5.17'], 'ISO 42001': [], 'EU AI Act': [], 'OWASP Agentic': ['ASI03'] },
    evidence_source: 'Connector credential rotation log', collected_at: '2026-11-28', ttl_days: 30, check: 'none',
    sql: "SELECT c.id, c.connector_name, c.credential_age_days\nFROM connector_sync_logs c\nWHERE c.credential_age_days > 90;",
    kri_name: 'Connector credentials older than 90 days',
  },
  {
    control_id: 'AU-2', title: 'Event Logging', family: 'Audit and Accountability',
    mappings: { 'NIST 800-53': ['AU-2'], 'SOC 2': ['CC7.2'], 'ISO 27001': ['A.8.15'], 'ISO 42001': ['A.6.2.8'], 'EU AI Act': ['Art. 12'], 'OWASP Agentic': ['ASI10'] },
    evidence_source: 'SIEM log source coverage report', collected_at: '2026-11-25', ttl_days: 30, check: 'none',
    sql: "SELECT s.source, s.last_event_at\nFROM log_sources s\nWHERE s.last_event_at < :as_of - INTERVAL '24 hours';",
    kri_name: 'Silent log sources over 24 hours',
  },
  {
    control_id: 'AU-9', title: 'Protection of Audit Information', family: 'Audit and Accountability',
    mappings: { 'NIST 800-53': ['AU-9'], 'SOC 2': ['CC7.2'], 'ISO 27001': ['A.5.33'], 'ISO 42001': ['A.6.2.8'], 'EU AI Act': ['Art. 12'], 'OWASP Agentic': ['ASI10'] },
    evidence_source: 'SHA-256 receipt chain verification', collected_at: '2026-12-07', ttl_days: 30, check: 'none',
    sql: "SELECT r.seq\nFROM audit_receipts r\nWHERE r.receipt_hash <> sha256(r.prev_hash || r.payload_sha256);",
    kri_name: 'Receipts failing hash-chain verification',
  },
  {
    control_id: 'AU-10', title: 'Non-repudiation', family: 'Audit and Accountability',
    mappings: { 'NIST 800-53': ['AU-10'], 'SOC 2': ['CC7.3'], 'ISO 27001': ['A.8.15'], 'ISO 42001': ['A.6.2.8'], 'EU AI Act': ['Art. 12', 'Art. 14'], 'OWASP Agentic': ['ASI09'] },
    evidence_source: 'Human approver signature ledger', collected_at: '2026-12-02', ttl_days: 30, check: 'none',
    sql: "SELECT r.id\nFROM jit_access_requests r\nWHERE r.status IN ('approved', 'denied')\n  AND r.decided_by IS NULL;",
    kri_name: 'Decisions without a named human approver',
  },
  {
    control_id: 'CA-7', title: 'Continuous Monitoring', family: 'Assessment, Authorization, and Monitoring',
    mappings: { 'NIST 800-53': ['CA-7'], 'SOC 2': ['CC4.1'], 'ISO 27001': ['A.8.16'], 'ISO 42001': ['A.6.2.6'], 'EU AI Act': ['Art. 72'], 'OWASP Agentic': ['ASI08'] },
    evidence_source: 'CCM scheduler run history', collected_at: '2026-12-06', ttl_days: 14, check: 'none',
    sql: "SELECT j.control_id, j.last_run_at\nFROM ccm_jobs j\nWHERE j.last_run_at < :as_of - INTERVAL '24 hours';",
    kri_name: 'Control tests not run in 24 hours',
  },
  {
    control_id: 'CM-3', title: 'Configuration Change Control', family: 'Configuration Management',
    mappings: { 'NIST 800-53': ['CM-3'], 'SOC 2': ['CC8.1'], 'ISO 27001': ['A.8.32'], 'ISO 42001': ['A.6.2.5'], 'EU AI Act': ['Art. 17'], 'OWASP Agentic': ['ASI05'] },
    evidence_source: 'Change approval records', collected_at: '2026-11-18', ttl_days: 30, check: 'none',
    sql: "SELECT c.change_id\nFROM changes c\nWHERE c.deployed_by = c.approved_by;",
    kri_name: 'Self-approved production changes',
  },
  {
    control_id: 'SI-4', title: 'System Monitoring', family: 'System and Information Integrity',
    mappings: { 'NIST 800-53': ['SI-4'], 'SOC 2': ['CC7.2'], 'ISO 27001': ['A.8.16'], 'ISO 42001': ['A.6.2.6'], 'EU AI Act': ['Art. 15', 'Art. 72'], 'OWASP Agentic': ['ASI10', 'ASI01'] },
    evidence_source: 'Agent behavior anomaly monitor', collected_at: '2026-11-29', ttl_days: 30, check: 'none',
    sql: "SELECT a.agent_id, a.anomaly_score\nFROM agent_activity a\nWHERE a.anomaly_score > 0.9\n  AND a.reviewed = FALSE;",
    kri_name: 'Unreviewed high-anomaly agent actions',
  },
  {
    control_id: 'RA-3', title: 'Risk Assessment', family: 'Risk Assessment',
    mappings: { 'NIST 800-53': ['RA-3'], 'SOC 2': ['CC3.2'], 'ISO 27001': ['A.5.7'], 'ISO 42001': ['A.5.2', 'A.5.3'], 'EU AI Act': ['Art. 9'], 'OWASP Agentic': ['ASI04'] },
    evidence_source: 'AI system impact assessment register', collected_at: '2026-09-20', ttl_days: 120, check: 'none',
    sql: "SELECT s.system_id\nFROM ai_systems s\nLEFT JOIN impact_assessments a ON a.system_id = s.system_id\nWHERE a.system_id IS NULL;",
    kri_name: 'AI systems without an impact assessment',
  },
];

/** Profile-specific evidence collection dates (scenario overrides on the shared seed). */
export const PROFILE_EVIDENCE_OVERRIDES: Record<string, Record<string, string>> = {
  'conductorone-agentic-iga': { 'AC-2': '2026-08-20' },
  'tines-grc-automation': { 'AU-2': '2026-10-28', 'SI-4': '2026-10-30' },
  'exegy-drata-compliance': { 'IA-2': '2026-10-20' },
  'mozilla-grc-control-plane': { 'AC-6(5)': '2026-10-25', 'RA-3': '2026-07-30' },
  'principal-ccm-controls': {},
};

export function freshnessFor(collectedAt: string, ttlDays: number, asOf = AS_OF): { expires_at: string; age_days: number; freshness: Freshness } {
  const collected = Date.parse(`${collectedAt.slice(0, 10)}T00:00:00Z`);
  const now = Date.parse(asOf);
  const expires = collected + ttlDays * 86_400_000;
  const age_days = Math.floor((now - collected) / 86_400_000);
  const daysLeft = (expires - now) / 86_400_000;
  const freshness: Freshness = daysLeft < 0 ? 'expired' : daysLeft <= 14 ? 'expiring' : 'fresh';
  return { expires_at: new Date(expires).toISOString().replace('.000', ''), age_days, freshness };
}
