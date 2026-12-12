import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { QA_DIR, REPO, checkPlate, guard, openLanding, ready, writePart, type Guard } from './helpers';

function expectClean(g: Guard) {
  expect(g.consoleErrors).toEqual([]);
  expect(g.pageErrors).toEqual([]);
  expect(g.external).toEqual([]);
  expect(g.badResponses).toEqual([]);
}

// Publish one gate only after both browser checks pass.
test.describe.configure({ mode: 'serial' });
let started: number | undefined;

test('Landing page live engines, Nano Banana 3 plates, routing, and console round-trip', async ({ page }) => {
  started = Date.now();
  const g = guard(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLanding(page);
  const vault = page.getByTestId('vault');
  const canvas = page.locator('.lp-vault-canvas');
  await expect(vault).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Stop wildcard access before approval.', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await checkPlate(page, 'vault-hero', 'light');
  await expect(canvas).toHaveAttribute('data-webgl-ready', 'true', { timeout: 20_000 });
  await expect(canvas).toHaveAttribute('data-state', 'locked');

  const iam = page.getByTestId('lp-iam-verdict');
  const cedar = page.getByTestId('lp-cedar-verdict');
  const scenario = page.getByTestId('lp-scenario-select');
  await expect(scenario).toHaveValue('wildcard');
  await expect(iam).toHaveText('EXPLICIT_DENY');
  await expect(cedar).toHaveText('DENY');
  await page.getByTestId('lp-apply-fix').click();
  await expect(iam).toHaveText('ALLOW');
  await expect(cedar).toHaveText('ALLOW');
  await expect(canvas).toHaveAttribute('data-state', 'scoped');
  await scenario.selectOption('duration');
  await expect(iam).toHaveText('EXPLICIT_DENY');
  await expect(canvas).toHaveAttribute('data-state', 'locked');

  await page.getByTestId('lp-mode-blast').click();
  await expect(page.getByTestId('lp-blast-principal')).toHaveValue('ag-02');
  const metric = async (label: string) => {
    const value = page.locator('#lp-result .lp-blast-metrics > div').filter({ hasText: label }).locator('strong');
    await expect(value).toHaveText(/^\d+$/);
    return Number(await value.innerText());
  };
  const reach = await metric('Reachable zones');
  const risk = await metric('Estimated risk score');
  const simulate = page.getByTestId('lp-blast-sim-toggle');
  await simulate.click();
  await expect(simulate).toHaveAttribute('aria-pressed', 'true');
  expect(await metric('Reachable zones')).toBeLessThan(reach);
  expect(await metric('Estimated risk score')).toBeLessThan(risk);
  expect(await metric('Wildcards removed')).toBeGreaterThan(0);

  const { claims } = JSON.parse(readFileSync(resolve(REPO, 'claims.json'), 'utf8'));
  for (const key of ['wildcard_escalation_leak_rate', 'eval_pass', 'policy_accuracy', 'brier_skill_score']) {
    const figure = page.locator(`.lp-ledger-strip [data-claim="${key}"]`);
    await expect(figure).toBeVisible();
    await expect(figure).toHaveText(claims[key]);
  }
  const rule = page.getByRole('tab', { name: 'SOD-002' });
  await rule.click();
  await expect(rule).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#lp-rule h3')).toHaveText('Every elevation expires within four hours');

  const valid = page.getByRole('slider', { name: 'Valid time (L)' });
  const ledger = page.getByRole('slider', { name: 'Ledger sequence (K)' });
  await valid.press('Home');
  await expect(valid).toHaveValue('0');
  await expect(valid).toHaveAttribute('aria-valuetext', 'Pre-leaver baseline');
  await ledger.press('Home');
  await expect(ledger).toHaveValue('0');
  await expect(page.locator('.lp-narrative code')).toHaveText('0000000000000000');

  const plate = page.locator('.lp-chain-plate');
  await plate.scrollIntoViewIfNeeded();
  await expect(plate).toHaveAttribute('data-plate', 'light');
  await checkPlate(page, 'audit-chain', 'light');
  await page.getByTestId('lp-reverify-chain').click();
  await expect(page.locator('.lp-chain-controls time')).toBeVisible();
  await expect(page.locator('.lp-chain-controls strong')).toHaveText('VERIFIED');

  const toggle = page.getByTestId('lp-theme-toggle');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(plate).toHaveAttribute('data-plate', 'dark');
  await checkPlate(page, 'vault-hero', 'dark');
  await checkPlate(page, 'audit-chain', 'dark');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.getByTestId('lp-hero-cta').click();
  await expect(page).toHaveURL(url => url.pathname === '/console' && !url.searchParams.has('profile'));
  await ready(page);
  await page.goBack();
  await expect(page).toHaveURL(url => url.pathname === '/');
  await expect(page.getByTestId('lp-workbench')).toBeVisible();
  const profile = 'conductorone-agentic-iga';
  await page.getByTestId(`lp-preset-${profile}`).click();
  await expect(page).toHaveURL(url => url.pathname === '/console' && url.searchParams.get('profile') === profile);
  await ready(page);
  await expect(vault).toHaveAttribute('data-loaded-profile', profile);
  const home = page.getByTestId('rail-home-btn');
  await expect(home.locator('.rail-title')).toHaveText('AegisJIT');
  await expect(home).toHaveAccessibleName(/^AegisJIT\b.*\bhome\b/i);
  await expect(home).toHaveAttribute('href', '/');
  await home.click();
  await expect(page).toHaveURL(url => url.pathname === '/');
  await expect(page.getByTestId('lp-workbench')).toBeVisible();
  await expect(vault).toHaveCount(0);
  expectClean(g);
});

test('MCP App single-file HTML renders cleanly in Light aux_pane and Dark global modes', async ({ page }) => {
  const appPath = resolve(REPO, 'mcp-app/dist/app.html');
  expect(existsSync(appPath), appPath).toBe(true);
  const appUrl = pathToFileURL(appPath).href;
  const g = guard(page, appUrl);
  for (const { theme, surface, width, height } of [
    { theme: 'light', surface: 'aux_pane', width: 540, height: 820 },
    { theme: 'dark', surface: 'global', width: 1280, height: 800 },
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${appUrl}?theme=${theme}&surface=${surface}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.locator('.mcp-app')).toHaveAttribute('data-surface', surface);
    await expect(page.getByRole('heading', { name: 'AegisJIT', exact: true })).toBeVisible();
    await expect(page.getByRole('main', { name: 'Policy' })).toBeVisible();
    for (const name of ['Blast', 'Policy']) {
      const tab = page.getByRole('button', { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('main', { name })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const overflow = await page.locator('html, .mcp-app, header, main').evaluateAll(nodes =>
        nodes.filter(el => el.scrollWidth > el.clientWidth).map(el => el.tagName));
      expect(overflow, `${surface} ${name}`).toEqual([]);
    }
    await page.screenshot({ path: resolve(QA_DIR, `mcp-app-${theme}.png`), animations: 'disabled' });
    expectClean(g);
  }

  if (started) writePart('gate-landing', {
    pass: true, duration_ms: Date.now() - started,
    console_errors: [], page_errors: [], external_requests: [], bad_responses: [],
  });
});
