import { AS_OF, GENESIS_HASH, MAX_JIT_HOURS } from '../api/seedData';
import { canonicalJson, sha256Hex } from '../api/sha256';
import type { IdentitiesResponse, IdentityStatus, PrincipalType, Receipt } from '../api/types';

export type BitemporalMilestone = {
  id: string;
  iso: string;
  label: string;
  summary: string;
};

export type PrincipalReplayRow = {
  id: string;
  displayName: string;
  principalType: PrincipalType;
  statusAtL: IdentityStatus;
  terminatedAt: string | null;
  /** First revocation step, or the departure notice if that is the only evidence. */
  recordedSeq: number | null;
  activeGrantCount: number;
  wildcardCount: number;
  jitActiveCount: number;
  jitExpiredCount: number;
  blindSpot: boolean;
  blindSpotReason: string | null;
};

export type BitemporalDiscrepancy = {
  id: string;
  title: string;
  detail: string;
  severity: 'critical' | 'high';
};

export type BitemporalSnapshot = {
  validTimeIso: string;
  validLabel: string;
  knowledgeSeq: number;
  maxKnowledgeSeq: number;
  receiptsAtK: Receipt[];
  headHashAtK: string;
  chainValidAtK: boolean;
  activeGrantsAtL: number;
  wildcardGrantsAtL: number;
  activeJitAtL: number;
  expiredJitAtL: number;
  blindSpots: number;
  narrative: string;
  rows: PrincipalReplayRow[];
  discrepancies: BitemporalDiscrepancy[];
};

const TERMINATED_AT = new Map([
  ['h-06', '2026-11-20T00:00:00Z'],
  ['h-07', '2026-11-25T00:00:00Z'],
]);

export function buildBitemporalMilestones(identities: IdentitiesResponse): BitemporalMilestone[] {
  let asOf = AS_OF;
  for (const request of identities.jit_requests) {
    if (request.status === 'approved' && request.decided_at && Date.parse(request.decided_at) > Date.parse(asOf)) {
      asOf = request.decided_at;
    }
  }
  const horizon = new Date(Date.parse(asOf) + MAX_JIT_HOURS * 3_600_000);

  return [
    {
      id: 'baseline',
      iso: '2026-11-18T00:00:00Z',
      label: 'Pre-leaver baseline',
      summary: 'HRIS lists Noah Petrakis and Ines Duarte as active employees.',
    },
    {
      id: 'termination',
      iso: '2026-11-21T00:00:00Z',
      label: 'HRIS termination recorded for departed staff',
      summary: 'HRIS records Noah Petrakis as terminated, but his accounts still have access.',
    },
    {
      id: 'orphaned-read',
      iso: '2026-11-29T03:14:00Z',
      label: 'Orphaned S3 read nine days after termination',
      summary: 'A key assigned to Noah Petrakis reads an S3 object nine days after his departure.',
    },
    {
      id: 'scim',
      iso: '2026-12-07T06:30:00Z',
      label: 'SCIM pagination cutoff and connector drift',
      summary: 'The SCIM sync stops after 200 of 1,240 users. Ines Duarte still has CRM export access.',
    },
    {
      id: 'morning-jit',
      iso: '2026-12-07T08:45:00Z',
      label: 'Morning JIT requests and SOD pre-blocks',
      summary: 'The governor checks new requests for conflicting duties before human review.',
    },
    {
      id: 'as-of',
      iso: asOf,
      label: asOf === AS_OF ? 'Access audit snapshot' : 'Latest JIT approval',
      summary: 'Compare active grants and JIT approvals with the receipts available at K.',
    },
    {
      id: 'expiry',
      iso: horizon.toISOString().replace('.000Z', 'Z'),
      label: 'Post-4h auto-expiry horizon',
      summary: 'Check which grants remain after the four-hour JIT approval window closes.',
    },
  ];
}

function readLedger(receipts: Receipt[], knowledgeSeq: number) {
  const k = Math.min(receipts.length, Math.max(0, Math.trunc(knowledgeSeq) || 0));
  const receiptsAtK = receipts.slice(0, k);
  const approvalsAtK = new Set<string>();
  let headHashAtK = GENESIS_HASH;
  let chainValidAtK = receiptsAtK.length === k;
  for (let i = 0; i < receiptsAtK.length; i++) {
    const receipt = receiptsAtK[i];
    const { receipt_hash, ...body } = receipt;
    if (
      receipt.seq !== i + 1 ||
      receipt.prev_hash !== headHashAtK ||
      typeof receipt_hash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(receipt_hash) ||
      sha256Hex(canonicalJson(body)) !== receipt_hash
    ) {
      chainValidAtK = false;
    }
    headHashAtK = typeof receipt_hash === 'string' ? receipt_hash : '';
    if (receipt.event_type === 'jit.approve' && receipt.seq <= k) approvalsAtK.add(receipt.subject_id);
  }
  return { k, receiptsAtK, headHashAtK, chainValidAtK, approvalsAtK };
}

// A request evaluation or an HR notice alone does not prove that access was removed.
function isRevocation(receipt: Receipt) {
  return /(?:^|[._:-])(?:revoked?|revocation|deprovision(?:ed)?|offboarded)$/i.test(receipt.event_type);
}

/** L controls access and employment status. K limits the evidence available to the auditor. */
export function evaluateBitemporalSlice(
  identities: IdentitiesResponse,
  receipts: Receipt[],
  validTimeIso: string,
  knowledgeSeq: number,
): BitemporalSnapshot {
  const validTime = Date.parse(validTimeIso);
  const milestone = buildBitemporalMilestones(identities).find((m) => Date.parse(m.iso) === validTime);
  const { k, receiptsAtK, headHashAtK, chainValidAtK, approvalsAtK } = readLedger(receipts, knowledgeSeq);
  const leaverEvents = receipts.filter((receipt) =>
    isRevocation(receipt) || /(?:^|[._:-])(?:leaver|terminated?|termination)(?:$|[._:-])/i.test(receipt.event_type),
  );
  const discrepancies: BitemporalDiscrepancy[] = [];
  let activeGrantsAtL = 0;
  let wildcardGrantsAtL = 0;
  let blindSpots = 0;
  const rows = identities.identities.map<PrincipalReplayRow>((identity) => {
    const active = identity.entitlements.filter((grant) =>
      Date.parse(grant.granted_at) <= validTime && (!grant.expires_at || Date.parse(grant.expires_at) > validTime),
    );
    const wildcardCount = active.filter((grant) => grant.is_wildcard).length;
    activeGrantsAtL += active.length;
    wildcardGrantsAtL += wildcardCount;

    const terminatedAt = TERMINATED_AT.get(identity.id) ?? null;
    let statusAtL = identity.status;
    if (terminatedAt) statusAtL = validTime >= Date.parse(terminatedAt) ? 'terminated' : 'active';
    const matches = leaverEvents.filter(({ subject_id }) =>
      subject_id === identity.id || identity.entitlements.some((grant) => grant.id === subject_id),
    );
    const recordedSeq = matches.find(isRevocation)?.seq ?? matches[0]?.seq ?? null;
    const known = matches.filter((receipt) => receiptsAtK[receipt.seq - 1] === receipt);
    const revocations = recordedSeq === null || recordedSeq > k
      ? []
      : known.filter(isRevocation);
    // A principal revocation covers grants held at that instant. A grant receipt
    // covers just that grant. Neither can erase access on an earlier date.
    const unrevoked = active.filter((grant) => !revocations.some((receipt) => {
      const revokedAt = Date.parse(receipt.created_at);
      return (receipt.subject_id === identity.id || receipt.subject_id === grant.id)
        && Date.parse(grant.granted_at) <= revokedAt && revokedAt <= validTime;
    }));
    const blindSpot = statusAtL === 'terminated' && unrevoked.length > 0;
    let blindSpotReason = null;
    if (blindSpot) {
      blindSpots++;
      const termination = terminatedAt ? `Employment ended at ${terminatedAt}.` : 'The termination date is unknown.';
      const first = revocations[0];
      const evidence = first
        ? `The ledger through step ${k} shows a revocation at step ${first.seq} (${first.created_at}).`
        : known.length
          ? `The ledger through step ${k} shows the departure at step ${known[0].seq} but no revocation.`
          : `The ledger through step ${k} shows no revocation.`;
      blindSpotReason = `${termination} At ${validTimeIso}, ${unrevoked.length} ` +
        `${unrevoked.length === 1 ? 'grant remained' : 'grants remained'} unrevoked.`;
      discrepancies.push({
        id: `termination-${identity.id}`,
        title: `${identity.display_name} retains access after termination`,
        detail: `${blindSpotReason} ${evidence}`,
        severity: 'critical',
      });
    }

    return {
      id: identity.id,
      displayName: identity.display_name,
      principalType: identity.principal_type,
      statusAtL,
      terminatedAt,
      recordedSeq,
      activeGrantCount: active.length,
      wildcardCount,
      jitActiveCount: 0,
      jitExpiredCount: 0,
      blindSpot,
      blindSpotReason,
    };
  });

  const rowsById = new Map(rows.map((row) => [row.id, row]));
  let activeJitAtL = 0;
  let expiredJitAtL = 0;
  let missingApprovals = 0;
  for (const request of identities.jit_requests) {
    if (request.status !== 'approved' || !request.decided_at || !request.expires_at) continue;
    const decidedAt = Date.parse(request.decided_at);
    const expiresAt = Date.parse(request.expires_at);
    const active = decidedAt <= validTime && validTime < expiresAt;
    const expired = decidedAt <= validTime && validTime >= expiresAt;
    if (!active && !expired) continue;

    const row = rowsById.get(request.identity_id);
    if (expired) {
      expiredJitAtL++;
      if (row) row.jitExpiredCount++;
    } else {
      activeJitAtL++;
      if (row) row.jitActiveCount++;
    }
    if (!approvalsAtK.has(request.id)) {
      missingApprovals++;
      discrepancies.push({
        id: `approval-${request.id}`,
        title: `Missing JIT approval receipt for ${request.id}`,
        detail: `At ${validTimeIso}, ${request.id} for ${request.requester_name} is ${expired ? 'expired' : 'active'}. ` +
          `The ledger through step ${k} has no matching approval receipt.`,
        severity: 'high',
      });
    }
  }

  const approvals = activeJitAtL + expiredJitAtL;
  const coverage = approvals
    ? ` Receipts cover ${approvals - missingApprovals} of ${approvals} JIT approval${approvals === 1 ? '' : 's'}.`
    : '';
  const chain = chainValidAtK ? 'every receipt links back to the start' : 'the receipt chain has a broken link';
  const narrative = `At ${validTimeIso}, ${blindSpots} ` +
    `${blindSpots === 1 ? 'former employee' : 'former employees'} still had access. ` +
    `At step ${k}, ${k === 0 ? 'the ledger is empty' : chain}.${coverage}`;
  return {
    validTimeIso,
    validLabel: milestone?.label ?? validTimeIso,
    knowledgeSeq: k,
    maxKnowledgeSeq: receipts.length,
    receiptsAtK,
    headHashAtK,
    chainValidAtK,
    activeGrantsAtL,
    wildcardGrantsAtL,
    activeJitAtL,
    expiredJitAtL,
    blindSpots,
    narrative,
    rows,
    discrepancies,
  };
}
