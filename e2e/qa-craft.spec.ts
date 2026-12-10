import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { QA_DIR, folder, guard, open, requireFront, writePart } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { default: AxeBuilder } = requireFront('@axe-core/playwright') as { default: typeof import('@axe-core/playwright').default };

const FRAMES = [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;
const THEMES = ['light', 'dark'] as const;
const VIEWS = ['entitlements', 'jit', 'evaluator', 'connectors', 'crosswalk', 'architecture'] as const;

async function audit(page: Page, mobile: boolean) {
  return page.evaluate((isMobile) => {
    const vw = window.innerWidth;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const label = (el: Element) => el.getAttribute('data-testid') || el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 32) || el.tagName;
    const small: string[] = [];
    if (isMobile) {
      for (const el of Array.from(document.querySelectorAll('button, select, a[href], input, textarea, [role="button"]'))) {
        if (!visible(el)) continue;
        const input = el as HTMLInputElement;
        if (input.type === 'hidden' || input.type === 'file') continue;
        // A checkbox's tap target is its wrapping label.
        const target = (input.type === 'checkbox' || input.type === 'radio') && el.closest('label') ? el.closest('label')! : el;
        const r = target.getBoundingClientRect();
        if (r.width < 43.5 || r.height < 43.5) small.push(`${label(el)} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
      }
    }
    const bar = document.querySelector('[data-testid="command-bar"]')!;
    const clipped = Array.from(bar.querySelectorAll('button, input'))
      .filter(visible)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.right > vw + 0.5 || r.left < -0.5;
      })
      .map(label);
    const fams = new Set<string>();
    for (const el of Array.from(document.querySelectorAll('body *'))) fams.add(getComputedStyle(el).fontFamily);
    const content = Array.from(document.querySelectorAll('main, table, textarea, pre, .standfirst, .theorem, .prose, .verdict, .ledger, .heat'));
    const glassOnContent = content.filter((el) => getComputedStyle(el).backdropFilter !== 'none').map(label);
    return {
      horizontal_overflow_px: Math.max(0, document.documentElement.scrollWidth - vw),
      small_touch_targets: small,
      clipped_command_bar: clipped,
      fonts_loaded: {
        instrument_sans: document.fonts.check('600 16px "Instrument Sans Variable"'),
        ibm_plex_sans: document.fonts.check('400 14px "IBM Plex Sans Variable"'),
        fira_code: document.fonts.check('400 12.5px "Fira Code Variable"'),
      },
      computed: {
        h1: getComputedStyle(document.querySelector('h1')!).fontFamily,
        body: getComputedStyle(document.body).fontFamily,
        mono: getComputedStyle(document.querySelector('.mono, code, .textarea') ?? document.body).fontFamily,
      },
      inter_families: Array.from(fams).filter((f) => /\bInter\b/.test(f)),
      glass_on_content: glassOnContent,
      command_bar_glass: getComputedStyle(bar).backdropFilter,
    };
  }, mobile);
}

for (const theme of THEMES) {
  for (const f of FRAMES) {
    test(`craft ${f.width}x${f.height} ${theme}`, async ({ page }) => {
      const t0 = Date.now();
      const g = guard(page);
      const mobile = f.width < 900;
      await page.setViewportSize({ width: f.width, height: f.height });
      await open(page, `?theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      const views: Record<string, unknown> = {};
      let axeViolations: Array<{ view: string; id: string; impact: string | null | undefined; nodes: number; help: string }> = [];
      for (const v of VIEWS) {
        if (v === 'architecture') {
          if (mobile) {
            await page.getByTestId('nav-menu').click();
            await page.getByTestId('drawer-audit-seal').click();
          } else await page.getByTestId('rail-audit-seal').click();
          await expect(page.getByTestId('view-architecture')).toBeVisible();
        } else if (v !== 'entitlements') {
          await folder(page, v);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        const a = await audit(page, mobile);
        views[v] = a;
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        axeViolations = axeViolations.concat(axe.violations.map((x) => ({ view: v, id: x.id, impact: x.impact, nodes: x.nodes.length, help: x.help })));
        expect(a.horizontal_overflow_px, `${v} overflow`).toBe(0);
        expect(a.small_touch_targets, `${v} touch targets`).toEqual([]);
        expect(a.clipped_command_bar, `${v} command bar`).toEqual([]);
        expect(a.inter_families, `${v} Inter`).toEqual([]);
        expect(a.glass_on_content, `${v} glass on content`).toEqual([]);
        expect(a.fonts_loaded, `${v} fonts`).toEqual({ instrument_sans: true, ibm_plex_sans: true, fira_code: true });
        expect(a.computed.h1).toContain('Instrument Sans');
        expect(a.computed.body).toContain('IBM Plex Sans');
        expect(a.computed.mono).toContain('Fira Code');
        expect(a.command_bar_glass).toBe('none');
      }

      // The inspector drawer is audited too.
      await page.getByTestId('cta-block-wildcard').click();
      await expect(page.getByTestId('inspector')).toBeVisible();
      await page.waitForTimeout(250);
      const axeDrawer = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      axeViolations = axeViolations.concat(axeDrawer.violations.map((x) => ({ view: 'inspector', id: x.id, impact: x.impact, nodes: x.nodes.length, help: x.help })));
      const drawerOverflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
      expect(drawerOverflow).toBe(0);

      const shot = (f.width === 1440 || (f.width === 390 && theme === 'light')) && true;
      if (shot) {
        await page.getByTestId('inspector-close').click();
        mkdirSync(QA_DIR, { recursive: true });
        if (f.width === 1440) {
          await folder(page, 'entitlements');
        } else {
          await folder(page, 'entitlements');
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(200);
        await page.screenshot({ path: resolve(QA_DIR, `${f.width}x${f.height}-${theme}.png`) });
        if (f.width === 1440) {
          await page.getByTestId('cta-block-wildcard').click();
          await expect(page.getByTestId('inspector')).toBeVisible();
          await page.waitForTimeout(250);
          await page.screenshot({ path: resolve(QA_DIR, `${f.width}x${f.height}-${theme}-inspector.png`) });
        }
      }

      writePart(`craft-${f.width}x${f.height}-${theme}`, {
        viewport: `${f.width}x${f.height}`,
        theme,
        duration_ms: Date.now() - t0,
        console_errors: g.consoleErrors,
        page_errors: g.pageErrors,
        external_requests: g.external,
        bad_responses: g.badResponses,
        axe_violations: axeViolations,
        views,
      });
      expect(axeViolations, JSON.stringify(axeViolations, null, 2)).toEqual([]);
      expect(g.consoleErrors.concat(g.pageErrors, g.external, g.badResponses)).toEqual([]);
    });
  }
}

test('reduced motion and reduced transparency fall back cleanly', async ({ page }) => {
  await open(page);
  await page.getByTestId('utility-trigger').click();
  await expect(page.getByTestId('utility-menu')).toBeVisible();
  expect(await page.getByTestId('utility-trigger').getAttribute('data-glass-morphing')).toBe('true');
  expect(await page.getByTestId('utility-menu').evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur(20px)');
  await expect(page.getByTestId('utility-menu').locator('[data-hub-link="true"]')).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
  const r = await page.evaluate(() => ({
    bar: getComputedStyle(document.querySelector('[data-testid="command-bar"]')!).backdropFilter,
    pop: getComputedStyle(document.querySelector('[data-testid="utility-menu"]')!).backdropFilter,
    dur: getComputedStyle(document.querySelector('.btn')!).transitionDuration,
  }));
  expect(r.bar).toBe('none');
  expect(r.pop).toBe('none');
  expect(r.dur.split(',').every((d) => d.trim() === '0s')).toBe(true);
});
