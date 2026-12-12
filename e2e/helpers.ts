import { expect, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Resolve packages installed under frontend/node_modules (the e2e folder has no node_modules). */
export const requireFront = createRequire(resolve(__dirname, '..', 'frontend', 'package.json'));

export const REPO = resolve(__dirname, '..');
export const QA_DIR = resolve(REPO, 'qa-phase3');
export const PARTS_DIR = resolve(QA_DIR, 'parts');

export function writePart(name: string, data: unknown): void {
  mkdirSync(PARTS_DIR, { recursive: true });
  writeFileSync(resolve(PARTS_DIR, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`);
}

export interface Guard {
  consoleErrors: string[];
  pageErrors: string[];
  external: string[];
  badResponses: string[];
  requests: number;
}

/** Records console errors, page errors, non-same-origin requests and HTTP >= 400 responses. */
export const ORIGIN = new URL(process.env.AEGIS_BASE_URL || process.env.BASE_URL || 'http://127.0.0.1:8133').origin;

export function guard(page: Page, origin = ORIGIN): Guard {
  const g: Guard = { consoleErrors: [], pageErrors: [], external: [], badResponses: [], requests: 0 };
  page.on('console', (m) => {
    if (m.type() === 'error') g.consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => g.pageErrors.push(e.message));
  page.on('request', (r) => {
    g.requests++;
    const u = r.url();
    if (!(u.startsWith(origin) || u.startsWith('data:') || u.startsWith('blob:'))) g.external.push(u);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) g.badResponses.push(`${r.status()} ${r.url()}`);
  });
  return g;
}

export async function ready(page: Page): Promise<void> {
  await expect(page.getByTestId('vault')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}

export async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/console${query}`);
  await ready(page);
}

export async function openLanding(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.getByTestId('lp-workbench')).toBeVisible();
}

export async function checkPlate(page: Page, plate: 'vault-hero' | 'audit-chain', theme: 'light' | 'dark') {
  const image = page.locator(`img[src="/art/${plate}-${theme}.webp"]`);
  await expect(image).toBeVisible();
  const width = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return img.naturalWidth;
  });
  expect(width, `${plate} ${theme}`).toBeGreaterThan(0);
}

export async function folder(page: Page, id: string): Promise<void> {
  const mobile = (page.viewportSize()?.width ?? 1440) <= 960;
  if (mobile) {
    await page.getByTestId('nav-menu').click();
    await page.getByTestId(`drawer-folder-${id}`).click();
  } else {
    await page.getByTestId(`rail-folder-${id}`).click();
  }
  await expect(page.getByTestId('vault')).toHaveAttribute('data-view', id);
}

export async function closeInspector(page: Page): Promise<void> {
  if (await page.getByTestId('inspector').isVisible()) {
    await page.getByTestId('inspector-close').click();
    await expect(page.getByTestId('inspector')).toBeHidden();
  }
}

export async function setIdentityPolicy(page: Page, text: string): Promise<void> {
  await page.getByTestId('layer-tab-identity').click();
  await page.getByTestId('iam-editor').fill(text);
}

export const policy = (action: string | string[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ Version: '2012-10-17', Statement: [{ Sid: 'Edited', Effect: 'Allow', Action: action, Resource: '*', ...extra }] }, null, 2);

export const PROFILES = ['default', 'conductorone-agentic-iga', 'tines-grc-automation', 'exegy-drata-compliance', 'mozilla-grc-control-plane', 'principal-ccm-controls'];
