import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Receipt } from '../frontend/src/api/types';
import { REPO, closeInspector, folder, guard, open, requireFront, writePart } from './helpers';

test('Phase 5 walkthrough from access review to signed JIT replay', async ({ page }) => {
  const t0 = Date.now();
  await test.step('Replay detects tampering from genesis through K and ignores receipts after K', async () => {
    const { createServer } = await import(pathToFileURL(requireFront.resolve('vite')).href);
    const server = await createServer({
      root: resolve(REPO, 'frontend'),
      configFile: false,
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'custom',
      optimizeDeps: { noDiscovery: true },
    });
    try {
      const { mockApi } = await server.ssrLoadModule('/src/api/mockEngine.ts');
      const { AS_OF, DEFAULT_PROFILE } = await server.ssrLoadModule('/src/api/seedData.ts');
      const { evaluateBitemporalSlice } = await server.ssrLoadModule('/src/lib/bitemporalReplay.ts');
      const identities = mockApi.identities(DEFAULT_PROFILE);
      const { receipts } = mockApi.verifyReceipts();
      const max = receipts.length;
      const validAt = (ledger: Receipt[], k: number) => evaluateBitemporalSlice(identities, ledger, AS_OF, k).chainValidAtK;

      expect(max).toBeGreaterThan(5);
      expect(validAt(receipts, 5)).toBe(true);
      expect(validAt(receipts, max)).toBe(true);

      const firstChanged = structuredClone(receipts);
      firstChanged[0].actor = 'human:mallory';
      expect(validAt(firstChanged, 5)).toBe(false);
      expect(validAt(firstChanged, max)).toBe(false);

      const malformed = structuredClone(receipts);
      malformed[0].seq = 99;
      malformed[0].receipt_hash = 'not-a-sha256';
      malformed[1].prev_hash = 'not-a-sha256';
      expect(validAt(malformed, 2)).toBe(false);

      const lastChanged = structuredClone(receipts);
      lastChanged[max - 1].actor = 'human:mallory';
      expect(validAt(lastChanged, max - 1)).toBe(true);
      expect(validAt(lastChanged, max)).toBe(false);
    } finally {
      await server.close();
    }
  });

  const g = guard(page);
  // Transport failures never reach the guard's HTTP response listener.
  const failedRequests: string[] = [];
  page.on('requestfailed', (request) => {
    if (['fetch', 'xhr'].includes(request.resourceType())) {
      failedRequests.push(`${request.url()} ${request.failure()?.errorText}`);
    }
  });
  const byId = (id: string) => page.getByTestId(id);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '?tab=entitlements');

  await test.step('Executive Guide keeps the ledger above the fold and focuses the graph', async () => {
    const guide = byId('executive-guide');
    await expect(guide).toBeVisible();
    await expect(guide).toContainText('Stop full-admin requests, approve 1h to 4h access, and verify signed proof.');
    await expect(guide.locator('.exec-actions button')).toHaveText(['1. Blast Radius', '2. Block Full Admin', '3. Time-Travel Replay', '30s guide']);
    await expect(guide).not.toContainText(/\*:\*|\(L, K\)|\bJIT\b/);
    await expect(byId('blast-node-list')).toContainText('Full admin');
    await expect(byId('blast-radius-section')).not.toContainText(/\*:\*|\bJIT\b/);
    await byId('detail-level-more').click();
    await expect(guide).toContainText('Stop wildcard keys (*:*), approve 1h to 4h access, and verify signed proof.');
    await expect(guide.locator('.exec-actions button')).toHaveText(['1. Blast Radius', '2. Block *:*', '3. Replay (L, K)', '30s guide']);
    await expect(byId('posture-strip').locator('.card')).toHaveCount(4);
    const first = byId('identity-ledger').locator('tbody tr').first();
    await expect(first).toBeVisible();
    const row = await first.boundingBox();
    expect(row!.y + row!.height).toBeLessThan(900);

    const toggle = byId('guide-toggle');
    const cards = guide.getByRole('listitem');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(cards).toHaveCount(3);
    for (const card of await cards.all()) await expect(card).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(guide.locator('ol')).toBeHidden();

    await byId('guide-step-graph').click();
    await expect(byId('blast-radius-section')).toBeFocused();
    await expect(byId('blast-svg')).toBeInViewport({ ratio: 0.95 });
  });

  const simulation = await test.step('Blast radius follows the principal, hop depth and one-hour scope', async () => {
    const svg = byId('blast-svg');
    const principal = byId('blast-principal-select');
    for (const [id, name, grant, resource] of [
      ['h-06', 'Noah Petrakis', 's3:GetObject', 'role/DataLakeRead'],
      ['h-17', 'Zoe Adeyemi', 'codepipeline:PutApprovalResult', 'role/ReleaseApprove'],
      ['ag-02', 'Provisioning Agent', '*:*', '*'],
    ]) {
      await principal.selectOption(id);
      await expect(svg.locator('.blast-node[data-selected="true"]')).toContainText(name);
      await expect(svg.locator('.blast-node title')).toContainText([grant]);
      await expect(svg.locator('.blast-edge-reaches title')).toContainText([resource]);
    }
    const targets = svg.getByText('Targets & SoD', { exact: true });
    const allAccounts = svg.locator('.blast-node').filter({ hasText: 'AWS All Accounts' });
    const paths = svg.locator('.blast-edge-reaches, .blast-edge-sod');
    await expect(targets).toBeVisible();
    await expect(allAccounts).toBeVisible();
    await byId('blast-hop-1').click();
    await expect(targets).toBeHidden();
    await expect(allAccounts).toBeHidden();
    await expect(paths).toHaveCount(0);
    await expect(svg.locator('.blast-edge-holds')).toHaveCount(3);
    await byId('blast-hop-2').click();
    await expect(targets).toBeVisible();
    await expect(allAccounts).toBeVisible();
    await expect(paths.first()).toBeAttached();

    const summary = byId('blast-sim-summary');
    const metric = (label: string) => summary.locator('.rule-stat').filter({ hasText: label }).locator('.rule-stat-n');
    const labels = ['Reachable targets', 'Risk score'];
    const before = await Promise.all(labels.map((label) => metric(label).innerText()));
    const simulate = byId('blast-simulate-1h');
    await simulate.click();
    await expect(simulate).toHaveAttribute('aria-pressed', 'true');
    await expect(principal.locator('option:checked')).toContainText(`Baseline risk ${before[1]}`);
    for (const [i, label] of labels.entries()) {
      const value = metric(label);
      await expect(value).toHaveText(/^\d+ -> \d+$/);
      const [start, end] = (await value.innerText()).split(' -> ').map(Number);
      expect(start, label).toBe(Number(before[i]));
      expect(end, label).toBeLessThan(start);
    }
    await expect(metric('Wildcards removed')).toHaveText('1');
    await expect(allAccounts).toBeHidden();
    await expect(svg.locator('.blast-edge-wild')).toHaveCount(0);
    const grant = byId('blast-node-list').getByRole('button', { name: /^grant, sts:GetCallerIdentity/ });
    await expect(byId('blast-node-detail')).toContainText('Provisioning Agent');
    await grant.click();
    await expect(grant).toHaveAttribute('aria-pressed', 'true');
    await expect(byId('blast-node-detail')).toContainText('sts:GetCallerIdentity');
    await expect(byId('blast-node-detail')).toContainText('1h read only');
    const result = await summary.innerText();
    for (const [id, reads] of [
      ['ag-06', 'okta.users.read, okta.groups.read'],
      ['h-04', 'User.Read.All, Group.Read.All'],
      ['h-03', 'controls:read, evidence:read'],
    ]) {
      await principal.selectOption(id);
      await expect(byId('blast-node-list').getByRole('button', { name: `grant, ${reads}`, exact: true })).toBeVisible();
    }
    await principal.selectOption('ag-02');
    await simulate.click();
    await expect(summary).not.toContainText('->');
    await expect(allAccounts).toBeVisible();
    await expect(svg.locator('.blast-edge-wild').first()).toBeAttached();
    await byId('blast-inspect-btn').click();
    await expect(byId('inspector')).toBeVisible();
    await expect(byId('inspector-title')).toHaveText('Provisioning Agent');
    await closeInspector(page);
    return result;
  });

  await test.step('Block wildcard opens the evaluator with the denied statement in Inspector', async () => {
    await byId('detail-level-less').click();
    await byId('guide-step-block').click();
    await expect(byId('view-evaluator')).toBeVisible();
    await expect(byId('inspector')).toBeVisible();
    await expect(byId('inspector-verdict')).toContainText('Blocked before human review');
    await expect(byId('inspector-verdict')).toContainText('No wildcards');
    await expect(byId('inspector-diff')).toBeHidden();
    await byId('inspector-detail-toggle').click();
    await expect(byId('inspector-verdict')).toContainText('EXPLICIT_DENY');
    await expect(byId('inspector-verdict')).toContainText('SOD-001');
    await expect(byId('inspector-cedar')).toContainText('FORBID matched');
    await expect(byId('inspector-ed25519-proof')).toContainText('11/11 SHA-256 links verified');
    await expect(byId('inspector-provenance-pattern')).toHaveText('*:*');
    await expect(byId('inspector-diff')).toContainText('1h');
    await closeInspector(page);
    await byId('detail-level-less').click();
  });

  const presets = {
    's3-read': null,
    'agent-wildcard': 'SOD-001',
    duration: 'SOD-002',
    'self-approval': 'SOD-003',
    terminated: 'SOD-004',
    'cross-tenant': 'SOD-005',
    expired: 'SOD-006',
  };
  const verdict = byId('cedar-verdict-word');
  const rules = byId('cedar-verdict').locator('.chip code');
  const activePreset = byId('cedar-workbench').getByRole('button', { pressed: true });
  await expect(byId('cedar-preset-s3-read')).toHaveAttribute('aria-pressed', 'true');
  for (const [preset, rule] of Object.entries(presets)) {
    await test.step(`Cedar preset ${preset}`, async () => {
      await byId(`cedar-preset-${preset}`).click();
      await expect(activePreset).toHaveAttribute('data-testid', `cedar-preset-${preset}`);
      await expect(verdict).toHaveText(rule ? 'DENY' : 'ALLOW');
      await expect(rules).toHaveText(rule ? [rule] : []);
    });
  }

  await test.step('Cedar fails closed on wildcards and syntax errors, then compares the AWS request', async () => {
    await byId('cedar-preset-s3-read').click();
    await expect(verdict).toHaveText('ALLOW');
    const editor = byId('cedar-editor');
    const policy = await editor.inputValue();
    await editor.fill('*:*');
    await expect(activePreset).toHaveCount(0);
    await expect(verdict).toHaveText('DENY');
    await expect(rules).toHaveText(['SOD-001']);
    await editor.fill('permit (principal, action,');
    await expect(verdict).toHaveText('DENY');
    await expect(rules).toHaveCount(0);
    await expect(byId('cedar-diagnostics')).toBeVisible();
    await expect(byId('cedar-diagnostics')).toHaveAttribute('role', 'alert');
    await editor.fill(policy);
    await expect(byId('cedar-diagnostics')).toBeHidden();
    await expect(verdict).toHaveText('ALLOW');
    await expect(byId('cedar-parity')).toHaveText('Differs from AegisJIT guardrail (EXPLICIT_DENY)');
    await expect(byId('cedar-verdict')).toContainText('AWS IAM baseline: ALLOW');

    await byId('cedar-preset-s3-read').click();
    await byId('cedar-duration').fill('1');
    await expect(activePreset).toHaveCount(0);
    await byId('cedar-preset-s3-read').click();
    await byId('tuple-action').fill('s3:ListBucket');
    await byId('cedar-sync-iam').click();
    await expect(activePreset).toHaveCount(0);
    for (const field of ['principal', 'action', 'resource', 'duration', 'approver', 'status']) {
      await expect(byId(`cedar-${field}`)).toHaveValue(await byId(`tuple-${field}`).inputValue());
    }
    await expect(verdict).toHaveText('DENY');
    await expect(byId('iam-verdict-word')).toHaveText('EXPLICIT_DENY');
    await expect(byId('cedar-parity')).toHaveText('Matches AegisJIT guardrail (EXPLICIT_DENY)');
  });

  const l = byId('bitemporal-l-value');
  const k = byId('bitemporal-k-value');
  const slider = byId('bitemporal-k-slider');
  const hash = byId('bitemporal-head-hash');
  const badge = byId('bitemporal-chain-badge');
  const discrepancies = byId('bitemporal-discrepancies');
  const maxKnowledgeSeq = async () => Number(await slider.getAttribute('max'));

  const initialMax = await test.step('Replay separates valid time from receipt knowledge and resets both axes', async () => {
    await folder(page, 'entitlements');
    await byId('guide-step-replay').click();
    await expect(page).toHaveURL(/[?&]tab=architecture\b/);
    await expect(byId('view-architecture')).toBeVisible();
    await expect(byId('bitemporal-replay')).toBeVisible();
    const title = page.locator('#bitemporal-title');
    await expect(title).toHaveText('Time-Travel Access Replay');
    await expect(byId('bitemporal-l-slider')).toHaveAccessibleName('Past access date');
    await expect(slider).toHaveAccessibleName('Audit log step');
    await expect(byId('bitemporal-kpis')).toContainText('Verified from genesis');
    await byId('detail-level-more').click();
    await expect(title).toHaveText('Dual-Axis Bitemporal (L, K) Replay');
    await expect(byId('bitemporal-l-slider')).toHaveAccessibleName('Valid time (L)');
    await expect(slider).toHaveAccessibleName('Ledger sequence (K)');
    await expect(badge).toHaveText('VERIFIED');
    await expect(byId('bitemporal-kpis')).toContainText('Recomputed SHA-256 links 1..K from genesis');
    const liveTime = await l.innerText();
    const liveHash = await hash.innerText();
    const max = await maxKnowledgeSeq();
    expect(max).toBeGreaterThan(1);
    await expect(k).toHaveText(`${max} / ${max}`);

    const timeSlider = byId('bitemporal-l-slider');
    const noah = byId('bitemporal-table').locator('tbody tr').filter({ hasText: 'Noah Petrakis' });
    await timeSlider.press('Home');
    await expect(noah).not.toContainText('Blind spot');
    await timeSlider.press('ArrowRight');
    await timeSlider.press('ArrowRight');
    await expect(byId('bitemporal-milestone-orphaned-read')).toHaveAttribute('aria-pressed', 'true');
    const orphaned = '2026-11-29T03:14:00Z';
    await expect(l).toHaveText(orphaned);
    await expect(discrepancies).toContainText('Noah Petrakis retains access after termination');
    await expect(noah).toContainText('terminated');
    await expect(noah).toContainText('Blind spot');
    await expect(hash).toHaveText(liveHash);

    await slider.press('ArrowLeft');
    await expect(k).toHaveText(`${max - 1} / ${max}`);
    await expect(hash).not.toHaveText(liveHash);
    await expect(hash).toHaveText(/^[a-f0-9]{64}$/);
    await expect(badge).toHaveText('VERIFIED');
    await expect(l).toHaveText(orphaned);
    const play = byId('bitemporal-play');
    await play.click();
    await expect(play).toHaveText('Pause');
    await expect(l).not.toHaveText(orphaned);
    await expect(k).toHaveText(`${max - 1} / ${max}`);
    await byId('bitemporal-live').click();
    await expect(play).toHaveText('Play');
    await expect(l).toHaveText(liveTime);
    await expect(k).toHaveText(`${max} / ${max}`);
    await expect(hash).toHaveText(liveHash);
    await expect(badge).toHaveText('VERIFIED');
    return max;
  });

  const approvedMax = await test.step('JIT approval advances K and expires at the four-hour horizon', async () => {
    await folder(page, 'jit');
    await expect(page).toHaveURL(/[?&]tab=jit\b/);
    await byId('jit-row-jit-007').click();
    await closeInspector(page);
    await byId('approver-input').fill('Avery Lin');
    await byId('approve-hours').fill('1');
    await byId('approve-btn').click();
    await expect(byId('jit-verdict-jit-007')).toHaveText('APPROVED');
    await expect(byId('fresh-receipt-hash')).toBeVisible();
    await byId('rail-audit-seal').click();
    await expect(page).toHaveURL(/[?&]tab=architecture\b/);
    await expect(byId('view-architecture')).toBeVisible();
    await expect.poll(maxKnowledgeSeq).toBeGreaterThan(initialMax);
    const max = await maxKnowledgeSeq();
    await expect(k).toHaveText(`${max} / ${max}`);
    await expect(badge).toHaveText('VERIFIED');

    const count = (label: string) => byId('bitemporal-kpis').locator('.statbox').filter({ hasText: label }).locator('.statbox-n');
    await page.getByRole('button', { name: 'Latest JIT approval' }).click();
    await expect(count('Active JIT (L)')).toHaveText(/^[1-9]\d*$/);
    // Rewind just the evidence. The grant is active even when its receipt is missing.
    await slider.fill(String(initialMax));
    await expect(discrepancies).toContainText('Missing JIT approval receipt for jit-007');
    await expect(count('Active JIT (L)')).toHaveText(/^[1-9]\d*$/);
    await slider.press('End');
    await expect(discrepancies).not.toContainText('Missing JIT approval receipt for jit-007');
    await page.getByRole('button', { name: 'Post-4h auto-expiry horizon' }).click();
    await expect(count('Expired JIT (L)')).toHaveText(/^[1-9]\d*$/);
    await expect(count('Active JIT (L)')).toHaveText('0');
    return max;
  });

  expect(g.consoleErrors.concat(g.pageErrors, g.external, g.badResponses, failedRequests)).toEqual([]);
  writePart('gate-phase5', {
    pass: true,
    duration_ms: Date.now() - t0,
    simulation,
    cedar_presets: presets,
    maxKnowledgeSeq: { before: initialMax, after: approvedMax },
    console_errors: g.consoleErrors,
    page_errors: g.pageErrors,
    external_requests: g.external,
    bad_responses: g.badResponses,
    failed_requests: failedRequests,
  });
});
