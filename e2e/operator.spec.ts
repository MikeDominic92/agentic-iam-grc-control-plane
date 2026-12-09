import { test, expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SRC = resolve(__dirname, '..', 'frontend', 'src');
const TABS = ['entitlements', 'jit', 'connectors', 'crosswalk', 'architecture'] as const;

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

async function openApp(page: Page, params: Record<string, string> = {}) {
  const qs = new URLSearchParams(params).toString();
  await page.goto(`/${qs ? `?${qs}` : ''}`);
  await expect(page.locator('main[data-ready="true"]')).toBeAttached();
}

const copied = (page: Page, testId: string) => page.getByTestId(testId).getAttribute('data-copied');

/* ------------------------------------------------------------------ */
/* Policy diff and copyable artifacts                                   */
/* ------------------------------------------------------------------ */

test('wildcard grant renders a least-privilege diff with copyable IAM, CLI, and evidence artifacts', async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, { tab: 'entitlements' });
  await page.getByTestId('posture-wildcard').click();
  await page.getByTestId('identity-list').getByRole('button').first().click();

  const diff = page.locator('[data-testid^="wildcard-diff-"][data-testid$="-removed"]').first();
  await expect(diff).toBeVisible();
  const root = page.locator('section[data-testid^="wildcard-diff-"]').first();
  const id = await root.getAttribute('data-testid');
  await expect(page.getByTestId(`${id}-removed`).locator('.diff-del').first()).toContainText('*');
  await expect(page.getByTestId(`${id}-added`).locator('.diff-add').first()).toBeVisible();
  await expect(page.getByTestId(`${id}-citations`)).toContainText('SOD-001');
  await expect(page.getByTestId(`${id}-citations`)).toContainText('NIST AC-6');
  await expect(page.getByTestId(`${id}-citations`)).toContainText('OWASP ASI02');

  await page.getByTestId(`${id}-copy-iam`).click();
  await expect(page.getByTestId(`${id}-copy-iam`)).toHaveAttribute('data-state', /done|fail/);
  const iam = JSON.parse((await copied(page, `${id}-copy-iam`)) ?? '{}');
  const actions: string[] = iam.Statement?.[0]?.Action ?? iam.grant?.scopes ?? [];
  expect(actions.length).toBeGreaterThan(0);
  expect(actions.some((a) => a.includes('*'))).toBe(false);

  await page.getByTestId(`${id}-copy-cli`).click();
  const cli = (await copied(page, `${id}-copy-cli`)) ?? '';
  expect(cli).toMatch(/aws iam put-role-policy|resource "/);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId(`${id}-export`).click()]);
  expect(download.suggestedFilename()).toMatch(/evidence\.json$/);
  const bundle = JSON.parse(readFileSync((await download.path())!, 'utf8'));
  expect(bundle.bundle_sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(bundle.decision).toBe('BLOCKED_WILDCARD');
  expect(bundle.citations.map((c: { rule: string }) => c.rule)).toContain('SOD-001');
  expect(bundle.framework_mapping.NIST).toContain('AC-6');
  expect(bundle.least_privilege.ttl_minutes).toBeLessThanOrEqual(240);
  expect(errors).toEqual([]);
});

test('JIT human gate shows the policy diff for the selected request', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page, { tab: 'jit' });
  await page.getByTestId('jit-queue').getByRole('button').filter({ hasText: '*:*' }).first().click();
  await expect(page.getByTestId('gate-diff')).toBeVisible();
  await expect(page.getByTestId('gate-diff-removed')).toContainText('*:*');
  await expect(page.getByTestId('gate-diff-citations')).toContainText('SOD-001');
  expect(errors).toEqual([]);
});

/* ------------------------------------------------------------------ */
/* Test Custom Policy Request                                           */
/* ------------------------------------------------------------------ */

test('custom policy request refuses wildcards with citations and routes scoped asks to the human gate', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page, { tab: 'jit' });
  await expect(page.getByTestId('jit-simulator')).toContainText('Test Custom Policy Request');

  // Clean principal, wildcard service scope: refused with citations and an enumerated replacement.
  await page.getByTestId('preset-clean').click();
  await page.getByTestId('quick-scope-s3').click();
  await expect(page.getByTestId('sim-scope')).toHaveValue('s3:*');
  await page.getByTestId('sim-ttl').fill('60');
  await page.getByTestId('evaluate-btn').click();
  await expect(page.getByTestId('eval-result')).toContainText('BLOCKED WILDCARD');
  await expect(page.getByTestId('eval-citations')).toContainText('SOD-001');
  await expect(page.getByTestId('eval-citations')).toContainText('OWASP ASI02');
  await expect(page.getByTestId('eval-diff-removed')).toContainText('s3:*');
  await expect(page.getByTestId('eval-diff-added')).toContainText('s3:GetObject');
  await expect(page.getByTestId('approve-btn')).toBeDisabled();

  // Typed scope over the 240 minute ceiling: duration refusal.
  await page.getByTestId('sim-scope').fill('s3:GetObject');
  await page.getByTestId('sim-ttl').fill('480');
  await page.getByTestId('evaluate-btn').click();
  await expect(page.getByTestId('eval-result')).toContainText('BLOCKED DURATION');
  await expect(page.getByTestId('eval-citations')).toContainText('NIST AC-2(2)');

  // Scoped read inside the window: bounded human approval.
  await page.getByTestId('sim-ttl').fill('90');
  await page.getByTestId('evaluate-btn').click();
  await expect(page.getByTestId('eval-result')).toContainText('READY FOR HUMAN GATE');
  await expect(page.getByTestId('eval-result')).toContainText('routed to bounded human approval');
  await expect(page.getByTestId('eval-citations')).toContainText('JIT-GATE');
  await expect(page.getByTestId('approve-btn')).toBeEnabled();
  expect(errors).toEqual([]);
});

/* ------------------------------------------------------------------ */
/* Posture ledger, keyboard, and connector copy                         */
/* ------------------------------------------------------------------ */

test('posture ledger cells filter the identity list and toggle off', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page);
  const rows = page.getByTestId('identity-list').getByRole('button');
  await expect(rows).toHaveCount(25);
  await page.getByTestId('posture-wildcard').click();
  await expect(page.getByTestId('posture-wildcard')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('active-risk-filter')).toContainText('Wildcard grants');
  const n = await rows.count();
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThan(25);
  for (let i = 0; i < n; i++) await expect(rows.nth(i)).toContainText('wildcard');
  await page.getByTestId('posture-terminated').click();
  for (let i = 0; i < (await rows.count()); i++) await expect(rows.nth(i)).toContainText('terminated');
  await page.getByTestId('posture-terminated').click();
  await expect(rows).toHaveCount(25);
  await page.getByTestId('filter-ai').click();
  await expect(rows).toHaveCount(7);
  expect(errors).toEqual([]);
});

test('j and k step identities, slash focuses search, typing is never hijacked', async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, { tab: 'jit' });

  await page.keyboard.press('/');
  await expect(page.getByTestId('view-entitlements')).toBeVisible();
  await expect(page.getByTestId('identity-search')).toBeFocused();
  await page.keyboard.type('j');
  await expect(page.getByTestId('identity-search')).toHaveValue('j');
  await page.getByTestId('identity-search').fill('');
  await page.keyboard.press('Escape');

  const names = await page.getByTestId('identity-list').locator('.row-name').allTextContents();
  const current = (await page.locator('[data-testid="identity-list"] [aria-current="true"] .row-name').textContent()) ?? '';
  const idx = names.indexOf(current);
  await page.keyboard.press('j');
  await expect(page.getByTestId('inspector-name')).toHaveText(names[idx + 1]);
  await page.keyboard.press('j');
  await expect(page.getByTestId('inspector-name')).toHaveText(names[idx + 2]);
  await page.keyboard.press('k');
  await expect(page.getByTestId('inspector-name')).toHaveText(names[idx + 1]);

  await page.getByTestId('quick-search').click();
  await expect(page.getByTestId('identity-search')).toBeFocused();
  expect(errors).toEqual([]);
});

test('connector debugger copies the fix command and the evidence summary', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page, { tab: 'connectors' });
  const fault = ((await page.getByTestId('fault-category').textContent()) ?? '').trim();
  await expect(page.getByTestId('fix-command')).toContainText(fault);
  await page.getByTestId('copy-fix-command').click();
  expect(await copied(page, 'copy-fix-command')).toContain(fault);
  await page.getByTestId('copy-evidence-summary').click();
  const summary = (await copied(page, 'copy-evidence-summary')) ?? '';
  expect(summary).toContain('Remediation checklist');
  expect(summary).toContain(`fault ${fault}`);
  expect(errors).toEqual([]);
});

/* ------------------------------------------------------------------ */
/* Craft invariants                                                     */
/* ------------------------------------------------------------------ */

test('angular geometry: no control, tag, or tab is rounder than 4px', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('posture-wildcard').click();
  const round = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.btn, .seg-btn, .tag, .tab, .input, .select, .search-trigger, .posture, .scope-btn, .filter-token, .card, .cite, .kbd, .gauge-track'))
      .map((el) => ({ el: el as HTMLElement, r: parseFloat(getComputedStyle(el).borderTopLeftRadius) }))
      .filter(({ r }) => r > 4)
      .map(({ el, r }) => `${el.className} ${r}px`),
  );
  expect(round).toEqual([]);
});

test('visible UI copy carries no punctuation dashes in any view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page);
  const hits: string[] = [];
  for (const tab of TABS) {
    await page.getByTestId(`tab-${tab}`).click();
    await expect(page.getByTestId(`view-${tab}`)).toBeVisible();
    const text = await page.evaluate(() => document.body.innerText);
    for (const line of text.split('\n')) if (/[—–]| - /.test(line)) hits.push(`${tab}: ${line.trim().slice(0, 120)}`);
  }
  await page.getByTestId('audit-lab-trigger').click();
  const lab = await page.getByTestId('audit-lab').innerText();
  for (const line of lab.split('\n')) if (/[—–]| - /.test(line)) hits.push(`lab: ${line}`);
  expect(hits).toEqual([]);
});

test('frontend source carries zero raw hex colors', () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|css)$/.test(f)) files.push(p);
    }
  };
  walk(SRC);
  const hits = files.flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3}(?:[0-9a-fA-F]{2})?)?\b/.test(l) && !/#\{/.test(l))
      .map(({ l, i }) => `${f.replace(SRC, 'src')}:${i + 1} ${l.trim().slice(0, 80)}`),
  );
  expect(hits).toEqual([]);
});
