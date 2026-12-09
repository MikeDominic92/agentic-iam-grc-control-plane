import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Craft QA capture: five reference frames plus qa-craft/audit.json with console errors, horizontal
 * overflow, right-edge clipped header controls, and sub-44px mobile touch targets per frame.
 */
const OUT = resolve(__dirname, '..', 'qa-craft');
mkdirSync(OUT, { recursive: true });

const FRAMES = [
  { file: '1440x900-light-entitlements.png', width: 1440, height: 900, theme: 'light', tab: 'entitlements' },
  { file: '1440x900-dark-entitlements.png', width: 1440, height: 900, theme: 'dark', tab: 'entitlements' },
  { file: '1440x900-light-jit.png', width: 1440, height: 900, theme: 'light', tab: 'jit' },
  { file: '390x844-light-entitlements.png', width: 390, height: 844, theme: 'light', tab: 'entitlements' },
  { file: '390x844-dark-entitlements.png', width: 390, height: 844, theme: 'dark', tab: 'entitlements' },
] as const;

test('qa-craft capture and audit', async ({ page }) => {
  const frames = [];
  for (const f of FRAMES) {
    const errors: string[] = [];
    const onConsole = (msg: { type(): string; text(): string }) => {
      if (msg.type() === 'error') errors.push(msg.text());
    };
    const onPageError = (err: Error) => errors.push(err.message);
    page.on('console', onConsole);
    page.on('pageerror', onPageError);

    await page.setViewportSize({ width: f.width, height: f.height });
    await page.goto(`/?theme=${f.theme}&tab=${f.tab}`);
    await expect(page.locator('main[data-ready="true"]')).toBeAttached();
    await expect(page.getByTestId(`view-${f.tab}`)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);

    const audit = await page.evaluate((mobile) => {
      const vw = window.innerWidth;
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('.sr-only');
      };
      const label = (el: Element) => (el as HTMLElement).dataset.testid || el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.tagName;
      const header = Array.from(document.querySelectorAll('[data-testid="top-chrome"] :is(button, select, a, input)')).filter(visible);
      const clipped = header
        .map((el) => ({ id: label(el), r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.right > vw + 0.5 || r.left < -0.5)
        .map(({ id, r }) => `${id} right=${r.right.toFixed(1)}`);
      const small = mobile
        ? Array.from(document.querySelectorAll('button, select, a[href], input, [role="tab"], [role="button"]'))
            .filter(visible)
            .filter((el) => (el as HTMLInputElement).type !== 'hidden')
            .map((el) => ({ id: label(el), r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.width < 43.5 || r.height < 43.5)
            .map(({ id, r }) => `${id} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`)
        : [];
      return {
        horizontal_overflow_px: Math.max(0, document.documentElement.scrollWidth - vw),
        header_controls: header.length,
        clipped_header_controls: clipped,
        small_touch_targets: small,
        fonts: { sans: document.fonts.check('600 16px "IBM Plex Sans"'), mono: document.fonts.check('16px "IBM Plex Mono"') },
        api_mode: document.querySelector('.app-shell')?.getAttribute('data-api-mode') ?? '',
      };
    }, f.width <= 768);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve(OUT, f.file) });
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    frames.push({ ...f, console_errors: errors, ...audit });
  }

  const totals = {
    console_errors: frames.reduce((n, f) => n + f.console_errors.length, 0),
    horizontal_overflow: frames.filter((f) => f.horizontal_overflow_px > 1).length,
    clipped_header_controls: frames.reduce((n, f) => n + f.clipped_header_controls.length, 0),
    mobile_touch_targets_below_44: frames.reduce((n, f) => n + f.small_touch_targets.length, 0),
  };
  writeFileSync(resolve(OUT, 'audit.json'), `${JSON.stringify({ generated_at: new Date().toISOString(), totals, frames }, null, 2)}\n`);

  expect(totals).toEqual({ console_errors: 0, horizontal_overflow: 0, clipped_header_controls: 0, mobile_touch_targets_below_44: 0 });
  for (const f of frames) expect(f.fonts, `${f.file} fonts`).toEqual({ sans: true, mono: true });
});
