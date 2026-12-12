import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { QA_DIR, REPO, checkPlate, guard, openLanding, ready, requireFront, writePart, type Guard } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { default: AxeBuilder } = requireFront('@axe-core/playwright') as { default: typeof import('@axe-core/playwright').default };

const MCP_VIEWPORTS = [
  [320, 728], [360, 800], [390, 844], [430, 932], [768, 1024],
  [1024, 768], [1280, 800], [1440, 900], [1920, 1080],
] as const;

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
  await page.goForward();
  await expect(page).toHaveURL(url => url.pathname === '/console' && !url.searchParams.has('profile'));
  await ready(page);
  await page.goBack();
  await expect(page.getByTestId('lp-workbench')).toBeVisible();
  const profile = 'conductorone-agentic-iga';
  await page.getByTestId(`lp-preset-${profile}`).click();
  await expect(page).toHaveURL(url => url.pathname === '/console' && url.searchParams.get('profile') === profile);
  await ready(page);
  await expect(vault).toHaveAttribute('data-loaded-profile', profile);
  const home = page.getByTestId('rail-home-btn');
  await expect(home.locator('.rail-title')).toHaveText('AegisJIT');
  await expect(home).toHaveAccessibleName('AegisJIT IAM control plane home');
  await expect(home).toHaveAttribute('href', '/');
  await home.click();
  await expect(page).toHaveURL(url => url.pathname === '/');
  await expect(page.getByTestId('lp-workbench')).toBeVisible();
  await expect(vault).toHaveCount(0);
  await page.goto('/console/');
  await ready(page);
  await page.getByTestId('rail-toggle').click();
  await expect(home).toHaveAccessibleName('AegisJIT home');
  expectClean(g);
});

test('MCP App renders across nine viewports in both themes and all three surfaces', async ({ page }) => {
  const appPath = resolve(REPO, 'mcp-app/dist/app.html');
  expect(existsSync(appPath), appPath).toBe(true);
  const appUrl = pathToFileURL(appPath).href;
  const g = guard(page, appUrl);
  let frames = 0;
  let axeViolations = 0;
  let overflowViews = 0;
  const surfaces = new Set<string>();
  async function checkFrame(width: number, height: number, theme: 'light' | 'dark',
    surface: 'inline' | 'aux_pane' | 'global', screenshot?: string) {
    const frame = `${width}x${height} ${theme} ${surface}`;
    await page.setViewportSize({ width, height });
    await page.goto(`${appUrl}?theme=${theme}&surface=${surface}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const app = page.locator('.mcp-app');
    await expect(app).toHaveAttribute('data-surface', surface);
    if (surface === 'inline') {
      const maxHeight = await app.evaluate(el => parseFloat(getComputedStyle(el).maxHeight));
      expect(maxHeight, frame).toBeLessThanOrEqual(800);
    }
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
      if (overflow.length) overflowViews++;
      expect(overflow, `${frame} ${name}`).toEqual([]);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      axeViolations += violations.length;
      expect(violations, `${frame} ${name}`).toEqual([]);
    }
    if (screenshot) await page.screenshot({ path: resolve(QA_DIR, screenshot), animations: 'disabled' });
    expectClean(g);
  }

  for (const theme of ['light', 'dark'] as const) {
    for (const [width, height] of MCP_VIEWPORTS) {
      const surface = width <= 430 ? 'inline' : width <= 1024 ? 'aux_pane' : 'global';
      const screenshot = theme === 'dark' && width === 1280 ? 'mcp-app-dark.png' : undefined;
      await checkFrame(width, height, theme, surface, screenshot);
      surfaces.add(surface);
      frames++;
    }
  }
  await checkFrame(768, 720, 'light', 'inline');
  await checkFrame(540, 820, 'light', 'aux_pane', 'mcp-app-light.png');
  await checkFrame(640, 720, 'light', 'inline', 'mcp-app-inline.png');

  if (started) writePart('gate-landing', {
    pass: true, duration_ms: Date.now() - started,
    mcp_app_frames: frames, mcp_app_axe_violations: axeViolations,
    mcp_app_overflow_views: overflowViews, mcp_app_surfaces: [...surfaces],
    console_errors: [], page_errors: [], external_requests: [], bad_responses: [],
  });
});
