#!/usr/bin/env node
// Render docs/architecture.svg and docs/architecture-dark.svg to docs/arch-light.png and docs/arch-dark.png.
//
// Uses the Playwright Chromium already installed under frontend/node_modules and the self-hosted
// @fontsource-variable WOFF2 files, so the PNGs use the real Instrument Sans, IBM Plex Sans, and Fira Code
// faces with no network access. Output is 1520px wide (760 CSS px at deviceScaleFactor 2) and must stay
// under 1 MB. Run `python scripts/generate_svg_diagram.py` first.
//
// Usage: node scripts/render_arch_png.mjs

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NM = join(ROOT, 'frontend', 'node_modules');
const { chromium } = await import(pathToFileURL(join(NM, '@playwright', 'test', 'index.mjs')).href);

const CSS_WIDTH = 760;
const SCALE = 2;
const MAX_BYTES = 1024 * 1024;

const FONTS = [
  ['Instrument Sans', 'instrument-sans'],
  ['IBM Plex Sans', 'ibm-plex-sans'],
  ['Fira Code', 'fira-code'],
];

const THEMES = [
  { name: 'light', svg: 'docs/architecture.svg', png: 'docs/arch-light.png', bg: '#FAFBFA' },
  { name: 'dark', svg: 'docs/architecture-dark.svg', png: 'docs/arch-dark.png', bg: '#0D1114' },
];

function fontFaces() {
  return FONTS.map(([family, pkg]) => {
    const file = join(NM, '@fontsource-variable', pkg, 'files', `${pkg}-latin-wght-normal.woff2`);
    statSync(file); // throw early if the package is missing
    return `@font-face { font-family: '${family}'; font-style: normal; font-weight: 100 900; ` +
      `font-display: block; src: url('${pathToFileURL(file).href}') format('woff2'); }`;
  }).join('\n');
}

function page(svgMarkup, bg) {
  const svg = svgMarkup.replace(/^<\?xml[^>]*>\s*/, '');
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
${fontFaces()}
html, body { margin: 0; padding: 0; background: ${bg}; }
svg { display: block; width: ${CSS_WIDTH}px; height: auto; }
</style></head><body>${svg}</body></html>`;
}

const work = mkdtempSync(join(tmpdir(), 'aegisjit-arch-'));
const browser = await chromium.launch();
let failed = false;
try {
  for (const theme of THEMES) {
    const svgMarkup = readFileSync(join(ROOT, theme.svg), 'utf8');
    const viewBox = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svgMarkup);
    if (!viewBox) throw new Error(`${theme.svg}: missing viewBox`);
    const cssHeight = Math.round((CSS_WIDTH * Number(viewBox[2])) / Number(viewBox[1]));
    const htmlPath = join(work, `${theme.name}.html`);
    writeFileSync(htmlPath, page(svgMarkup, theme.bg));

    const context = await browser.newContext({
      viewport: { width: CSS_WIDTH, height: cssHeight },
      deviceScaleFactor: SCALE,
      colorScheme: theme.name,
    });
    const tab = await context.newPage();
    await tab.goto(pathToFileURL(htmlPath).href);
    const status = await tab.evaluate(async (families) => {
      await Promise.all(families.flatMap((f) => [
        document.fonts.load(`400 16px '${f}'`),
        document.fonts.load(`600 16px '${f}'`),
      ]));
      await document.fonts.ready;
      return families.map((f) => [f, document.fonts.check(`600 16px '${f}'`)]);
    }, FONTS.map(([family]) => family));
    const missing = status.filter(([, ok]) => !ok).map(([f]) => f);
    if (missing.length) throw new Error(`fonts did not load: ${missing.join(', ')}`);

    const out = join(ROOT, theme.png);
    await tab.locator('svg').screenshot({ path: out, animations: 'disabled' });
    await context.close();

    const size = statSync(out).size;
    console.log(`wrote ${theme.png} (${size} bytes, ${CSS_WIDTH * SCALE}px wide, ${theme.name})`);
    if (size >= MAX_BYTES) {
      console.error(`${theme.png} is ${size} bytes; the limit is ${MAX_BYTES}`);
      failed = true;
    }
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
