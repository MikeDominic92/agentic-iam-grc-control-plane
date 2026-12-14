import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { QA_DIR, folder, guard, open, openLanding, requireFront, writePart } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { default: AxeBuilder } = requireFront('@axe-core/playwright') as { default: typeof import('@axe-core/playwright').default };

const FRAMES = [
  { width: 320, height: 728 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;
const THEMES = ['light', 'dark'] as const;
const VIEWS = ['landing', 'entitlements', 'jit', 'evaluator', 'connectors', 'crosswalk', 'architecture', 'inspector'] as const;

async function scanAccessibility(page: Page, frame: string, view: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return violations.map(({ id, impact, nodes, help }) => {
    const details = nodes.map(({ target, failureSummary }) => ({ target, failureSummary }));
    console.log(frame, view, id, JSON.stringify(details));
    return { view, id, impact, nodes: nodes.length, help, details };
  });
}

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
    const targets = isMobile
      ? 'button, select, a[href], input, textarea, summary, [role="button"]'
      : '.detail-toggle button, [data-testid="inspector-detail-toggle"]';
    const minimum = isMobile ? 44 : 24;
    for (const el of document.querySelectorAll(targets)) {
      if (!visible(el)) continue;
      const input = el as HTMLInputElement;
      if (input.type === 'hidden' || input.type === 'file') continue;
      // A checkbox's tap target is its wrapping label.
      const target = (input.type === 'checkbox' || input.type === 'radio') && el.closest('label') ? el.closest('label')! : el;
      const r = target.getBoundingClientRect();
      if (r.width < minimum || r.height < minimum) small.push(`${label(el)} ${r.width}x${r.height}px`);
    }
    const bar = document.querySelector('[data-testid="command-bar"]') ?? document.querySelector('.lp-nav');
    if (!bar) throw new Error('Missing navigation bar');
    const bounds = bar.getBoundingClientRect();
    const clipped = Array.from(bar.querySelectorAll('button, input, a[href]'))
      .filter(visible)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.right > vw + 0.5 || r.left < -0.5) return true;
        return bar.matches('.lp-nav') && (r.top < bounds.top || r.bottom > bounds.bottom
          || el.scrollWidth > el.clientWidth || getComputedStyle(el).whiteSpace !== 'nowrap');
      })
      .map(label);
    const fams = new Set<string>();
    for (const el of Array.from(document.querySelectorAll('body *'))) fams.add(getComputedStyle(el).fontFamily);
    const content = Array.from(document.querySelectorAll(
      'main, .lp-shell main *, table, textarea, pre, .standfirst, .theorem, .prose, .verdict, .ledger, .heat, .exec-guide, .blast-card, #cedar-workbench, #bitemporal-replay',
    ));
    const glassOnContent = content.filter((el) => {
      const bf = getComputedStyle(el).backdropFilter;
      return Boolean(bf && bf !== 'none');
    }).map(label);
    const overflow = Math.max(0, document.documentElement.scrollWidth - vw);
    const overflowing = [];
    if (overflow) {
      for (const el of document.body.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (!visible(el) || r.right <= vw) continue;
        // Skip cells and SVG nodes inside local horizontal scrollers.
        let parent = el.parentElement;
        while (parent && getComputedStyle(parent).overflowX === 'visible') parent = parent.parentElement;
        if (!parent) overflowing.push(`${el.tagName}.${el.classList.value} [${label(el)}] right=${r.right}px`);
      }
    }
    const loaded = Array.from(document.fonts).filter(face => face.status === 'loaded');
    const fontReady = (family: string, size: string) =>
      loaded.some(face => face.family.includes(family)) && document.fonts.check(`${size} "${family}"`);
    return {
      horizontal_overflow_px: overflow,
      overflowing_elements: overflowing,
      small_touch_targets: small,
      clipped_command_bar: clipped,
      fonts_loaded: {
        instrument_sans: fontReady('Instrument Sans Variable', '600 16px'),
        ibm_plex_sans: fontReady('IBM Plex Sans Variable', '400 14px'),
        fira_code: fontReady('Fira Code Variable', '400 12.5px'),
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
      const mobile = f.width <= 960;
      const frame = `${f.width}x${f.height}-${theme}`;
      const keyDevice = [320, 390, 1440].includes(f.width) || (theme === 'light' && [768, 1920].includes(f.width));
      const screenshot = async (suffix = '', section?: string) => {
        mkdirSync(QA_DIR, { recursive: true });
        if (section) await page.locator(section).evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await page.screenshot({ path: resolve(QA_DIR, `${frame}${suffix}.png`), animations: 'disabled' });
      };

      await page.setViewportSize(f);
      const views: Record<string, unknown> = {};
      const moreViews: Record<string, unknown> = {};
      const axeViolations = [];
      for (const v of VIEWS) {
        if (v === 'landing' || v === 'entitlements') {
          const visit = v === 'landing' ? openLanding : open;
          await visit(page, `?theme=${theme}`);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await page.evaluate(() => document.fonts.ready);
          if (v === 'landing') {
            await expect(page.locator('.lp-nav')).toBeVisible();
            await expect(page.locator('.lp-vault-canvas')).toHaveCount(0);
            await expect(page.locator('img[src*="vault-hero"], img[src*="audit-chain"]')).toHaveCount(0);
          }
        } else if (v === 'inspector') {
          await page.getByTestId('cta-block-wildcard').click();
          await expect(page.getByTestId('inspector')).toBeInViewport({ ratio: 0.99 });
        } else if (v === 'architecture') {
          if (mobile) {
            await page.getByTestId('nav-menu').click();
            await page.getByTestId('drawer-audit-seal').click();
          } else await page.getByTestId('rail-audit-seal').click();
          await expect(page.getByTestId('view-architecture')).toBeVisible();
        } else {
          await folder(page, v);
        }
        if (mobile && v !== 'landing') await expect(page.getByTestId('nav-drawer')).toBeHidden();
        await expect(page.getByTestId('detail-level-less')).toHaveAttribute('aria-pressed', 'true');
        const toggle = (level: string) => page.getByTestId(v === 'inspector' ? 'inspector-detail-toggle' : `detail-level-${level}`);
        for (const level of ['less', 'more']) {
          const more = level === 'more';
          const view = more ? `${v}-more` : v;
          const context = `${frame} ${view}`;
          if (more) await toggle(level).click();
          await expect(page.getByTestId(`detail-level-${level}`)).toHaveAttribute('aria-pressed', 'true');
          if (more && v === 'architecture') await page.getByTestId('bitemporal-milestone-orphaned-read').click();
          await page.mouse.move(0, 0);
          await page.evaluate(async () => {
            window.scrollTo(0, 0);
            await document.fonts.ready;
            const finite = document.getAnimations().filter((anim) => anim.effect?.getComputedTiming().iterations !== Infinity);
            return Promise.all(finite.map((anim) => anim.finished.catch(() => undefined)));
          });
          const a = await audit(page, mobile);
          (more ? moreViews : views)[v] = a;
          axeViolations.push(...await scanAccessibility(page, frame, view));
          if (a.horizontal_overflow_px || a.small_touch_targets.length || a.clipped_command_bar.length) {
            console.log(context, JSON.stringify({
              overflow_px: a.horizontal_overflow_px, elements: a.overflowing_elements,
              small_touch_targets: a.small_touch_targets, clipped_command_bar: a.clipped_command_bar,
            }));
          }
          expect.soft(a.horizontal_overflow_px, `${context} overflow`).toBe(0);
          expect.soft(a.small_touch_targets, `${context} touch targets`).toEqual([]);
          expect.soft(a.clipped_command_bar, `${context} command bar`).toEqual([]);
          expect(a.inter_families, `${context} font families`).toEqual([]);
          expect(a.glass_on_content, `${context} glass on content`).toEqual([]);
          expect(a.fonts_loaded, `${context} fonts`).toEqual({ instrument_sans: true, ibm_plex_sans: true, fira_code: true });
          expect(a.computed.h1).toContain('Instrument Sans');
          expect(a.computed.body).toContain('IBM Plex Sans');
          expect(a.computed.mono).toContain('Fira Code');
          expect(a.command_bar_glass).toBe('none');
          if (v === 'entitlements' && f.width === 390) {
            await page.getByTestId('nav-menu').click();
            const home = page.getByTestId('drawer-home-btn');
            await expect(home).toBeVisible();
            await expect(home).toHaveAccessibleName('AegisJIT IAM control plane home');
            await expect(page.getByTestId('drawer-seal-head')).toHaveText(more ? '11 links · 799491d3dc' : '11 signed receipts');
            axeViolations.push(...await scanAccessibility(page, frame, `nav-drawer-${level}`));
            await page.getByTestId('nav-close').click();
            await expect(page.getByTestId('nav-drawer')).toBeHidden();
          }
          if (f.width === 1440) {
            if (v === 'landing') await expect(page.getByTestId('lp-hero-attribution')).toBeInViewport({ ratio: 1 });
            if (v === 'entitlements') await expect(page.getByTestId('identity-ledger').locator('tbody tr').nth(5)).toBeInViewport({ ratio: 1 });
            if (more && v === 'inspector') {
              await expect(page.getByTestId('inspector-cedar-source')).toBeInViewport({ ratio: 1 });
              await expect(page.getByTestId('inspector-ed25519-proof')).toBeInViewport({ ratio: 1 });
            }
          }
          if (more && f.width === 1440) {
            if (v === 'landing') await screenshot('-landing-more');
            if (v === 'entitlements') await screenshot('-more');
            if (v === 'inspector') await screenshot('-inspector-more');
            if (v === 'architecture') await screenshot('-replay-more', '#bitemporal-replay');
          }
        }
        await toggle('less').click();
        await expect(page.getByTestId('detail-level-less')).toHaveAttribute('aria-pressed', 'true');
        await page.mouse.move(0, 0);
        await page.evaluate(() => window.scrollTo(0, 0));

        if (v === 'landing') {
          if (keyDevice && !(f.width === 320 && theme === 'dark')) await screenshot('-landing');
          if (f.width === 1440) {
            await page.locator('.lp-chapter:has(.lp-chain)').evaluate(el => el.scrollIntoView({ block: 'start' }));
            await expect(page.getByTestId('lp-audit-chain-svg')).toBeVisible();
            await expect(page.locator('.lp-chain')).toBeInViewport({ ratio: 0.99 });
            await screenshot('-landing-chapters');
          }
          continue;
        }
        if (v === 'entitlements' && keyDevice) await screenshot();
        if (f.width !== 1440) continue;
        if (v === 'entitlements') {
          await page.getByTestId('blast-principal-select').selectOption('ag-02');
          await page.getByTestId('blast-simulate-1h').click();
          await expect(page.getByTestId('blast-sim-summary')).toContainText('->');
          await screenshot('-blast', '#blast-radius-section');
        } else if (v === 'evaluator' && theme === 'light') {
          await screenshot('-cedar', '#cedar-workbench');
        } else if (v === 'architecture') {
          await page.getByTestId('bitemporal-milestone-orphaned-read').click();
          await expect(page.getByTestId('bitemporal-discrepancies')).toContainText('Noah Petrakis');
          await screenshot('-replay', '#bitemporal-replay');
        } else if (v === 'inspector') {
          await screenshot('-inspector');
        }
      }

      writePart(`craft-${frame}`, {
        viewport: `${f.width}x${f.height}`,
        theme,
        duration_ms: Date.now() - t0,
        console_errors: g.consoleErrors,
        page_errors: g.pageErrors,
        external_requests: g.external,
        bad_responses: g.badResponses,
        axe_violations: axeViolations,
        views,
        moreViews,
      });
      expect(axeViolations, JSON.stringify(axeViolations, null, 2)).toEqual([]);
      expect(g.consoleErrors.concat(g.pageErrors, g.external, g.badResponses)).toEqual([]);
    });
  }
}

test('reduced motion and reduced transparency fall back cleanly', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('rail-seal-head')).toHaveText('11 signed receipts');
  await page.getByTestId('detail-level-more').click();
  await expect(page.getByTestId('rail-seal-head')).toHaveText('11 links · 799491d3dc');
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
