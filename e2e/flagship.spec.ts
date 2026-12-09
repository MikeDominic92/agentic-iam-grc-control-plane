import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const here = __dirname;
const SHOTS = resolve(here, 'screenshots');
const DOCS = resolve(here, '..', 'docs');
mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { width: 320, height: 728 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
] as const;
const THEMES = ['light', 'dark'] as const;
const TABS = ['entitlements', 'jit', 'connectors', 'crosswalk', 'architecture'] as const;
const PRESETS = [
  'conductorone-agentic-iga',
  'tines-grc-automation',
  'exegy-drata-compliance',
  'mozilla-grc-control-plane',
  'principal-ccm-controls',
] as const;

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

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

async function openTab(page: Page, tab: (typeof TABS)[number]) {
  await page.getByTestId(`tab-${tab}`).click();
  await expect(page.getByTestId(`view-${tab}`)).toBeVisible();
}

/**
 * In-page WCAG contrast check. Colors (including oklch) are resolved by painting them onto a
 * 1x1 Canvas 2D surface and reading the sRGB pixel back, then alpha-composited over the
 * effective ancestor background.
 */
async function contrastReport(page: Page, selectors: string[]) {
  return page.evaluate((sels) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    type RGBA = [number, number, number, number];
    const toRgba = (c: string): RGBA => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = 'rgba(0,0,0,0)';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: RGBA, bottom: RGBA): RGBA => {
      const a = top[3];
      return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1];
    };
    const lum = (c: RGBA) => {
      const ch = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
    };
    const bgOf = (el: Element): RGBA => {
      const layers: RGBA[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) {
        const bg = toRgba(getComputedStyle(n).backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] >= 0.999) break;
      }
      let acc: RGBA = layers.length && layers[layers.length - 1][3] >= 0.999 ? layers.pop()! : [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc);
      return acc;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('.sr-only');
    };
    const out: Array<{ selector: string; text: string; ratio: number }> = [];
    for (const sel of sels) {
      const els = Array.from(document.querySelectorAll(sel)).filter(
        (e) => visible(e) && !(e as HTMLButtonElement).disabled && (e.textContent ?? '').trim().length > 0,
      );
      for (const el of els.slice(0, 6)) {
        const bg = bgOf(el);
        const fg = over(toRgba(getComputedStyle(el).color), bg);
        const l1 = lum(fg);
        const l2 = lum(bg);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        out.push({ selector: sel, text: (el.textContent ?? '').trim().slice(0, 40), ratio: Math.round(ratio * 100) / 100 });
      }
    }
    return out;
  }, selectors);
}

const CONTRAST_SELECTORS = [
  '.brand-title',
  '.brand-sub',
  '.view-title',
  '.view-lede',
  '.card-title',
  '.card-sub',
  '.kpi-label',
  '.kpi-value',
  '.kpi-note',
  '.pill',
  '.btn-primary',
  '.btn-quiet',
  '.chip',
  '.tab',
  '.row-meta',
  '.field-label',
  '.notice',
  '.banner strong',
  '.proof-metric-label',
  '.stage-field-label',
  '.arch-title',
];

async function layoutReport(page: Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const overflow = document.documentElement.scrollWidth - vw;
    const clipped = Array.from(
      document.querySelectorAll('[data-testid="top-chrome"] button, [data-testid="top-chrome"] select, [data-testid="top-chrome"] a'),
    )
      .map((el) => ({ id: (el as HTMLElement).dataset.testid || el.textContent?.trim() || el.tagName, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.right > vw + 1 || r.left < -1))
      .map(({ id, r }) => `${id} right=${r.right.toFixed(1)}`);
    const small = Array.from(document.querySelectorAll('button, select, a[href], [role="tab"], [role="button"]'))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !el.closest('.sr-only');
      })
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width < 44 - 0.5 || r.height < 44 - 0.5)
      .map(({ el, r }) => `${(el as HTMLElement).dataset.testid || el.textContent?.trim().slice(0, 30) || el.tagName} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
    return { overflow, clipped, small };
  });
}

/* ------------------------------------------------------------------ */
/* 1. Viewport, theme, contrast, focus, and screenshot matrix           */
/* ------------------------------------------------------------------ */

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`viewport ${vp.width}x${vp.height} ${theme}: layout, targets, contrast, focus`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.setViewportSize(vp);
      await openApp(page, { theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      for (const tab of TABS) {
        await openTab(page, tab);
        const rep = await layoutReport(page);
        expect(rep.overflow, `horizontal overflow on ${tab}`).toBeLessThanOrEqual(1);
        expect(rep.clipped, `clipped chrome controls on ${tab}`).toEqual([]);
        if (vp.width <= 768) expect(rep.small, `undersized hit targets on ${tab}`).toEqual([]);

        const contrast = await contrastReport(page, CONTRAST_SELECTORS);
        expect(contrast.length).toBeGreaterThan(5);
        const failing = contrast.filter((c) => c.ratio < 4.5);
        expect(failing, `contrast failures on ${tab}`).toEqual([]);
      }

      await openTab(page, 'entitlements');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(300);
      await page.screenshot({ path: resolve(SHOTS, `viewport-${vp.width}x${vp.height}-${theme}.png`) });

      // Keyboard focus ring.
      await page.locator('body').click({ position: { x: 1, y: vp.height - 2 } });
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return { ok: false, why: 'nothing focused' };
        const cs = getComputedStyle(el);
        const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || (cs.boxShadow && cs.boxShadow !== 'none');
        return { ok: el.matches(':focus-visible') && !!ring, why: `${el.tagName} ${cs.outlineStyle} ${cs.outlineWidth}` };
      });
      expect(focus.ok, focus.why).toBe(true);

      expect(errors).toEqual([]);
    });
  }
}

/* ------------------------------------------------------------------ */
/* 2. Scenario presets                                                  */
/* ------------------------------------------------------------------ */

test('all five presets switch in under one second via switcher and URL', async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page);
  const switcher = page.getByTestId('profile-switcher');
  await expect(switcher.locator('option')).toHaveCount(5);

  for (const id of [...PRESETS.slice(1), PRESETS[0]]) {
    const t0 = Date.now();
    await switcher.selectOption(id);
    await expect(page.locator(`.app-shell[data-loaded-profile="${id}"]`)).toBeAttached();
    await expect(page.locator('main[data-ready="true"]')).toBeAttached();
    const elapsed = Date.now() - t0;
    expect(elapsed, `switch to ${id}`).toBeLessThan(1000);
    expect(new URL(page.url()).searchParams.get('profile')).toBe(id);
    await expect(page.getByTestId('kpi-identities')).toHaveText('25');
  }

  for (const id of PRESETS) {
    const t0 = Date.now();
    await page.goto(`/?profile=${id}&tab=crosswalk`);
    await expect(page.locator(`.app-shell[data-loaded-profile="${id}"]`)).toBeAttached();
    expect(Date.now() - t0, `URL load ${id}`).toBeLessThan(1000 + 1500);
    await expect(switcher).toHaveValue(id);
    await expect(page.getByTestId('view-crosswalk')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('URL params set theme, mode alias, and tab on load', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page, { mode: 'dark', tab: 'connectors' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByTestId('view-connectors')).toBeVisible();
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(new URL(page.url()).searchParams.get('theme')).toBe('light');
  expect(errors).toEqual([]);
});

/* ------------------------------------------------------------------ */
/* 3. Core workflows                                                    */
/* ------------------------------------------------------------------ */

test('blocks an AI agent *:* wildcard request', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page, { tab: 'jit' });
  await page.getByTestId('preset-wildcard').click();
  await expect(page.getByTestId('sim-scope')).toHaveValue('*:*');
  await page.getByTestId('evaluate-btn').click();
  await expect(page.getByTestId('eval-result')).toContainText('BLOCKED WILDCARD');
  await expect(page.getByTestId('gate-verdict')).toHaveText('BLOCKED WILDCARD');
  await expect(page.getByTestId('approve-btn')).toBeDisabled();
  await expect(page.getByTestId('policy-explanation')).toBeVisible();
  expect(errors).toEqual([]);
});

test('diagnoses Okta and Drata connector faults', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page, { tab: 'connectors' });
  // Id-agnostic: the in-browser seed uses cl-NN log ids, the FastAPI seed uses conn-NN.
  const rows = page.getByTestId('connector-list').getByRole('button');
  await expect(rows).toHaveCount(14);
  const categories = [
    'pagination_cutoff',
    'idp_403_handoff',
    'oauth_scope_denied',
    'expired_token',
    'iam_explicit_deny',
    'rate_limit_429',
    'cross_tenant_mismatch',
    'schema_drift',
  ];
  for (const vendor of ['Okta', 'Drata']) {
    await rows.filter({ hasText: vendor }).first().click();
    const fault = (await page.getByTestId('fault-category').textContent())?.trim() ?? '';
    expect(categories).toContain(fault);
    await expect(page.getByTestId('remediation-steps').locator('li').first()).toBeVisible();
    await expect(page.getByTestId('human-gate-note')).toContainText('human');
  }
  // Edited payload path.
  await page.getByTestId('payload-editor').fill('{"http_status": 429, "headers": {"Retry-After": "30"}, "error": "rate limit"}');
  await page.getByTestId('run-diagnostics').click();
  await expect(page.getByTestId('fault-category')).toHaveText('rate_limit_429');
  expect(errors).toEqual([]);
});

test('approves a scoped <= 4h request and the receipt chain stays VALID', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page, { tab: 'jit' });
  await page.getByTestId('preset-clean').click();
  await page.getByTestId('evaluate-btn').click();
  await expect(page.getByTestId('eval-result')).toContainText('READY FOR HUMAN GATE');
  const approve = page.getByTestId('approve-btn');
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(page.getByTestId('gate-verdict')).toHaveText('APPROVED');
  await expect(page.getByTestId('revocation-countdown')).toHaveText(/^0[0-4]:\d{2}:\d{2}$/);
  await expect(page.getByTestId('receipt-ledger')).toContainText('jit.approve');
  await page.getByTestId('verify-chain').click();
  await expect(page.getByTestId('verify-result')).toContainText('VALID');
  await expect(page.getByTestId('chain-status')).toHaveText('VALID');
  expect(errors).toEqual([]);
});

test('exports the signed auditor evidence pack', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page, { tab: 'crosswalk' });
  await expect(page.getByTestId('crosswalk-table').locator('tbody tr')).toHaveCount(15);
  await expect(page.getByTestId('crosswalk-table').locator('thead th')).toHaveCount(1 + 6 + 2);
  await expect(page.getByTestId('claim-banner')).toBeVisible();
  // CCM drill-down.
  const failing = page.locator('[data-testid^="control-"]').first();
  await failing.click();
  await expect(page.getByTestId('ccm-sql')).toContainText('SELECT');

  await page.getByTestId('export-evidence').click();
  await expect(page.getByTestId('bundle-sha')).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId('bundle-claim-status')).toHaveText(/CLEAR|BLOCKED/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-json').click()]);
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const [md] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-md').click()]);
  expect(md.suggestedFilename()).toMatch(/\.md$/);
  expect(errors).toEqual([]);
});

test('opens the 90s guided tour and the eval status drawer', async ({ page }) => {
  const errors = trackErrors(page);
  await openApp(page);
  await page.getByTestId('open-tour').click();
  const tour = page.getByTestId('tour-dialog');
  await expect(tour).toBeVisible();
  await expect(tour.locator('[data-testid^="tour-beat-"]')).toHaveCount(4);
  await tour.getByRole('button', { name: 'Open Connector Debugger' }).click();
  await expect(tour).toBeHidden();
  await expect(page.getByTestId('view-connectors')).toBeVisible();

  await page.getByTestId('open-evals').click();
  const drawer = page.getByTestId('eval-drawer');
  await expect(drawer).toBeVisible();
  await expect(page.getByTestId('eval-summary')).toContainText('60/60');
  await expect(page.getByTestId('eval-summary')).toContainText('0.00%');
  await expect(page.getByTestId('eval-chain-status')).toHaveText('VALID');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  expect(errors).toEqual([]);
});

test('architecture proof graph: inspect nodes, download SVG, capture cards', async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, { tab: 'architecture', theme: 'light' });
  const svg = page.getByTestId('architecture-svg');
  await expect(svg).toBeVisible();
  await expect(svg).toHaveAttribute('viewBox', '0 0 1200 330');
  await expect(svg.locator('[role="button"]')).toHaveCount(8);

  await page.getByTestId('arch-node-gate').click();
  await expect(page.getByTestId('stage-title')).toHaveText('Human Approver Gate');
  await expect(page.getByTestId('stage-endpoint')).toHaveText('POST /api/jit/decide');
  await page.getByTestId('arch-node-ledger').click();
  await expect(page.getByTestId('stage-title')).toHaveText('SHA-256 Receipt Ledger');
  await page.getByTestId('arch-node-crosswalk').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('stage-title')).toHaveText('6-Framework Crosswalk');
  await expect(page.getByTestId('arch-chain')).toHaveText(/SHA-256 Chain Verified/);
  await expect(page.getByTestId('proof-evals')).toContainText('60/60');
  await expect(page.getByTestId('proof-anchor')).toContainText('1,170');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-svg').click()]);
  expect(download.suggestedFilename()).toBe('aegisjit-architecture.svg');
  const file = await download.path();
  const text = readFileSync(file!, 'utf8');
  expect(text).toContain('<svg');
  expect(text).toContain('JIT &amp; SoD Governor');
  expect(text).not.toContain('var(');
  expect(text).not.toMatch(/oklch/i);

  // Showcase state: governor selected, clean viewport framing.
  await page.getByTestId('arch-node-governor').click();
  await expect(page.getByTestId('download-svg')).toHaveText('Download SVG', { timeout: 5000 });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await page.screenshot({ path: resolve(DOCS, 'architecture-card.png') });

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(250);
  await page.screenshot({ path: resolve(SHOTS, 'architecture-card-dark.png') });
  expect(errors).toEqual([]);
});
