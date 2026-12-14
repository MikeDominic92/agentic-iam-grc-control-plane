import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { QA_DIR, REPO, guard, openLanding, ready, requireFront, writePart, type Guard } from './helpers';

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

test('Landing page blast radius graph, 30s demo, audit chain, footer links, and console round-trip', async ({ page }) => {
  started = Date.now();
  const g = guard(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLanding(page);
  const vault = page.getByTestId('vault');
  await expect(vault).toHaveCount(0);
  await expect(page.locator('.lp-vault-canvas')).toHaveCount(0);
  await expect(page.locator('img[src*="/art/vault-hero"], img[src*="/art/audit-chain"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Stop employees and AI bots from getting full admin keys.', exact: true })).toBeVisible();
  expect(await page.locator('main').innerText()).not.toMatch(/tamper-proof/i);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const title = 'AegisJIT: security gatekeeper for employees and AI agents';
  await expect(page).toHaveTitle(title);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', title);
  await expect(page.locator('.lp-wordmark')).toHaveText(['AegisJIT', 'AegisJIT']);
  await expect(page.getByTestId('lp-closing-cta')).toHaveText('Open AegisJIT console');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(9, 9, 11)');

  const workbench = page.getByTestId('lp-workbench');
  const iam = page.getByTestId('lp-iam-verdict');
  const cedar = page.getByTestId('lp-cedar-verdict');
  const scenario = page.getByTestId('lp-scenario-select');
  const less = page.getByTestId('detail-level-less');
  const more = page.getByTestId('detail-level-more');
  await expect(page.getByTestId('detail-level-toggle')).toHaveAccessibleName('Detail level');
  await expect(less).toHaveAttribute('aria-pressed', 'true');
  await expect(more).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.lp-hero-kicker')).toHaveText('Temporary access safety gate');
  await expect(page.getByRole('tab', { name: '4h max limit', exact: true })).toBeVisible();
  await expect(page.locator('.lp-rules')).not.toContainText(/SOD-002|Mapped controls|Action\(g\)/);
  await expect(page.locator('.lp-narrative')).toContainText('Receipt fingerprint');
  await expect(page.locator('.lp-chain')).toContainText('AegisJIT system');
  await expect(page.locator('.lp-chain')).not.toContainText(/SHA-256|receipt_hash|[0-9a-f]{16}/);
  await page.evaluate(() => document.fonts.ready);
  const credit = page.getByTestId('lp-hero-attribution');
  await expect(credit).toHaveText('Built by Michael Hoang · deterministic demo data');
  await expect(credit).toBeInViewport({ ratio: 1 });
  const protection = workbench.locator('.lp-verdict');
  const vaultStatus = workbench.locator('.lp-vault-status');
  const exposure = workbench.locator('.lp-exposure');
  const approver = workbench.locator('.lp-approver');
  await expect(page.locator('.lp-hero-sub')).toHaveText('Grant 1-hour teammate-approved access with tamper-evident audit receipts.');
  await expect(protection).toHaveText('PROTECTED · Blocked before grant');
  await expect(protection).toHaveAttribute('data-tone', 'protected');
  await expect(exposure.locator('h3')).toHaveText('Administrator access blocked');
  await expect(exposure.locator('strong[data-tone="drifting"]')).toHaveText('7 of 7');
  await expect(exposure.locator('.lp-exposure-unit')).toHaveText('zones this request would reach');
  await expect(exposure.locator('p')).toHaveText('AI agent requested full company access · Risk 73 / 100');
  await expect(vaultStatus).toHaveText('7 of 7 zones · blocked');
  await expect(workbench.locator('.lp-zone-card[data-tone="drifting"] .lp-zone-status')).toHaveText(Array(7).fill('WOULD EXPOSE'));
  await expect(workbench.locator('.lp-vault-conduits g[data-tone="drifting"]')).toHaveCount(7);
  await expect(approver).toContainText('Avery Lin · Not approvable (wildcard blocked)');
  await expect(approver.locator('[data-tone="neutral"]')).toHaveText('NOT APPROVABLE');
  await expect(workbench.locator('.lp-dual > div')).toHaveCount(2);
  await expect(workbench.locator('.lp-dual')).toContainText('Cloud request');
  await expect(workbench.locator('.lp-dual')).toContainText('Policy rule check');
  await expect(workbench.locator('.lp-provenance')).toHaveText('Rule enforced: wildcard grants blocked');
  expect(await page.locator('.lp-hero').innerText()).not.toMatch(/SOD-001|EXPLICIT_DENY|\bDENY\b|ag-02|SHA-256|\*:\*/);
  await expect(page.getByTestId('lp-toggle-code')).toHaveText('Inspect technical policy JSON and 1-hour diff');
  await expect(iam).toHaveText('Blocked before grant');
  await expect(cedar).toHaveText('Wildcard blocked');
  await more.click();
  await expect(more).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lp-chain')).toContainText('SHA-256');
  await expect(page.locator('.lp-receipt-detail')).toContainText('receipt_hash');
  await expect(page.locator('.lp-hero-kicker')).toHaveText('Zero-standing-privilege IAM control plane');
  await expect(page.locator('.lp-hero-sub')).toHaveText('Grant 1-hour teammate-approved access with tamper-evident SHA-256 audit receipts.');
  await expect(credit).toBeInViewport({ ratio: 1 });
  await expect(protection).toHaveText('PROTECTED · Blocked by SOD-001');
  await expect(protection).toHaveAttribute('data-tone', 'protected');
  await expect(vaultStatus).toHaveText('ag-02 · 7 of 7 would expose');
  const layers = workbench.locator('.lp-dual > div');
  await expect(layers).toHaveCount(3);
  await expect(layers).toContainText(['AWS IAM baseline', 'Guardrail (SOD-001)', 'Cedar policy']);
  await expect(layers.first().locator('strong')).toHaveText('ALLOW');
  await expect(workbench.locator('.lp-provenance')).toHaveText('SOD-001 Rule enforced: no wildcard or escalation grants');
  await expect(workbench.locator('.lp-provenance code')).toHaveText('SOD-001');
  await expect(page.getByTestId('lp-toggle-code')).toHaveText('Inspect live AWS IAM JSON, Cedar policy, and 1-hour diff');
  await expect(scenario).toHaveValue('wildcard');
  await expect(iam).toHaveText('EXPLICIT_DENY');
  await expect(cedar).toHaveText('FORBID matched');
  await expect(workbench).toHaveAttribute('data-gate-state', 'locked');
  const radial = page.getByTestId('lp-radial-blast');
  await expect(radial).toBeVisible();
  const zones = radial.locator('[role="button"]');
  await expect(zones).toHaveCount(7);
  for (const zone of await zones.all()) await zone.click({ trial: true });
  await page.getByTestId('lp-apply-fix').click();
  await expect(iam).toHaveText('ALLOW');
  await expect(cedar).toHaveText('ALLOW');
  await expect(layers.locator('strong')).toHaveText(['ALLOW', 'ALLOW', 'ALLOW']);
  await expect(protection).toHaveText('1H READ · ALLOW');
  await expect(vaultStatus).toHaveText(/^ag-02 · 3 of 7 · (01:00:00|00:59:\d\d)$/);
  await expect(exposure.locator('strong[data-tone="scoped"]')).toHaveText('3 of 7');
  await expect(exposure.locator('.lp-exposure-unit')).toHaveText('zones scoped for 1-hour read');
  await expect(exposure.locator('p')).toHaveText('4 broad AWS zones sealed · Risk 25 / 100 · Human approval pending');
  await expect(approver.locator('[data-tone="drifting"]')).toHaveText('PENDING');
  await expect(zones.locator('.lp-zone-status')).toHaveText(['SEALED', 'SEALED', 'SEALED', 'SEALED', '1H READ', 'SCOPED', 'SCOPED']);
  await expect(workbench).toHaveAttribute('data-gate-state', 'scoped');
  await less.click();
  await expect(iam).toHaveText('Allowed (1h read)');
  await expect(cedar).toHaveText('Approved by rule');
  await expect(vaultStatus).toHaveText(/^3 of 7 zones · (01:00:00|00:59:\d\d)$/);
  await scenario.selectOption('duration');
  await expect(approver).toContainText('Not approvable (blocked by safety check)');
  await expect(cedar).toHaveText('Rule blocked');
  await more.click();
  await expect(protection).toHaveText('PROTECTED · Blocked by SOD-002');
  await expect(cedar).toHaveText('FORBID matched');
  await expect(iam).toHaveText('EXPLICIT_DENY');
  await expect(workbench).toHaveAttribute('data-gate-state', 'locked');
  const editor = page.locator('textarea[data-testid="lp-policy-editor"]');
  await expect(editor).toBeHidden();
  await page.locator('summary[data-testid="lp-toggle-code"]').click();
  await expect(editor).toBeVisible();
  await expect(editor).toBeEditable();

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

  await page.locator('#pitch').scrollIntoViewIfNeeded();
  const videoSelector = '#pitch video[data-testid="lp-pitch-video"]';
  const video = page.locator(videoSelector);
  const poster = '/media/aegisjit-elevator-30s-poster.webp';
  await expect(video).toBeVisible();
  await expect(video).toHaveJSProperty('controls', true);
  await expect(video).toHaveJSProperty('autoplay', false);
  await expect(video).toHaveAttribute('poster', poster);
  await expect(video.locator('source[type="video/webm"]')).toHaveCount(1);
  await expect(video.locator('source[type="video/mp4"]')).toHaveCount(1);
  await expect(video.locator('track[kind="captions"]')).toHaveCount(1);
  expect((await page.request.get(poster, { maxRedirects: 0 })).status()).toBe(200);
  const metadata = await page.evaluate(async selector => {
    const player = document.querySelector<HTMLVideoElement>(selector)!;
    if (player.readyState < HTMLMediaElement.HAVE_METADATA && !player.error) {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Pitch metadata did not load')), 5000);
        const finish = () => {
          clearTimeout(timeout);
          resolve();
        };
        player.addEventListener('loadedmetadata', finish, { once: true });
        player.addEventListener('error', finish, { once: true });
        if (player.networkState !== HTMLMediaElement.NETWORK_LOADING) player.load();
      });
    }
    return {
      readyState: player.readyState, videoWidth: player.videoWidth, duration: player.duration,
      error: player.error?.code ?? null, paused: player.paused,
    };
  }, videoSelector);
  expect(metadata.error).toBeNull();
  expect(metadata.readyState).toBeGreaterThanOrEqual(1);
  expect(metadata.videoWidth).toBeGreaterThan(0);
  expect(metadata.duration).toBeGreaterThanOrEqual(29);
  expect(metadata.duration).toBeLessThanOrEqual(31);
  expect(metadata.paused).toBe(true);
  expectClean(g);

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
  await expect(page.locator('#lp-rule')).toContainText('Mapped controls · NIST AC-2(2)');
  await expect(page.locator('.lp-replay')).toContainText('Valid time (L)');
  await expect(page.locator('.lp-replay')).toContainText('Ledger sequence (K)');

  const valid = page.getByRole('slider', { name: 'Past access date' });
  const ledger = page.getByRole('slider', { name: 'Audit ledger step' });
  await valid.press('Home');
  await expect(valid).toHaveValue('0');
  await expect(valid).toHaveAttribute('aria-valuetext', 'Pre-leaver baseline');
  await ledger.press('Home');
  await expect(ledger).toHaveValue('0');
  await expect(page.locator('.lp-narrative')).toContainText('Ledger hash at step 0');
  await expect(page.locator('.lp-narrative code')).toHaveText('0000000000000000');

  await page.locator('.lp-chain').scrollIntoViewIfNeeded();
  const chain = page.locator('#chapters .lp-chain svg[data-testid="lp-audit-chain-svg"]');
  await expect(chain).toBeVisible();
  const receipts = chain.getByRole('button');
  await expect(receipts).toHaveCount(3);
  for (const receipt of await receipts.all()) await receipt.click({ trial: true });
  await page.getByTestId('lp-reverify-chain').click();
  await expect(page.locator('.lp-chain-controls time')).toBeVisible();
  await expect(page.locator('.lp-chain-controls strong')).toHaveText('VERIFIED');

  const footer = page.locator('footer');
  const github = footer.getByRole('link', { name: 'GitHub' });
  const portfolio = footer.getByRole('link', { name: 'Portfolio' });
  await expect(github).toHaveAttribute('href', 'https://github.com/MikeDominic92/agentic-iam-grc-control-plane');
  await expect(portfolio).toHaveAttribute('href', 'https://mikedominic-portfolio-26.netlify.app');
  await github.click({ trial: true });
  await portfolio.click({ trial: true });

  const toggle = page.getByTestId('lp-theme-toggle');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(9, 9, 11)');

  await page.getByTestId('lp-hero-cta').click();
  await expect(page).toHaveURL(url => url.pathname === '/console' && !url.searchParams.has('profile'));
  await ready(page);
  await expect(more).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('console-status-badge')).toContainText('Ed25519 verified');
  await page.reload();
  await ready(page);
  await expect(more).toHaveAttribute('aria-pressed', 'true');
  await less.click();
  await expect(page.getByTestId('console-status-badge')).toContainText('6/6 safety checks active');
  await page.goBack();
  await expect(page).toHaveURL(url => url.pathname === '/');
  await expect(page.getByTestId('lp-workbench')).toBeVisible();
  await expect(less).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lp-hero-kicker')).toHaveText('Temporary access safety gate');
  await expect(page.getByRole('tab', { name: '4h max limit', exact: true })).toBeVisible();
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
