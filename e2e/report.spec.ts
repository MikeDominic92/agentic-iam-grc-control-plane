import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PARTS_DIR, QA_DIR } from './helpers';

/* Runs after every chromium spec (project dependency) and folds the part files into one report. */
test('merge qa-phase3/qa-report.json', async () => {
  expect(existsSync(PARTS_DIR), 'gate specs must have written part files').toBe(true);
  const parts: Record<string, any> = {};
  for (const f of readdirSync(PARTS_DIR).filter((n) => n.endsWith('.json')).sort()) {
    parts[f.replace(/\.json$/, '')] = JSON.parse(readFileSync(resolve(PARTS_DIR, f), 'utf8'));
  }
  const craft = Object.entries(parts).filter(([k]) => k.startsWith('craft-'));
  const landing = parts['gate-landing'];
  expect(landing, 'missing landing and MCP checks').toBeDefined();
  const views = craft.flatMap(([, c]) => Object.values(c.views as Record<string, any>));
  const metrics = {
    craft_frames: craft.length,
    mcp_app_frames: landing.mcp_app_frames,
    mcp_app_axe_violations: landing.mcp_app_axe_violations,
    mcp_app_overflow_views: landing.mcp_app_overflow_views,
    console_errors: craft.reduce((n, [, c]) => n + c.console_errors.length + c.page_errors.length, 0),
    axe_violations: craft.reduce((n, [, c]) => n + c.axe_violations.length, 0),
    horizontal_overflow_views: views.filter((v) => v.horizontal_overflow_px > 0).length,
    small_touch_targets: views.reduce((n, v) => n + v.small_touch_targets.length, 0),
    clipped_command_bar_controls: views.reduce((n, v) => n + v.clipped_command_bar.length, 0),
    inter_font_families: views.reduce((n, v) => n + v.inter_families.length, 0),
    glass_on_content_nodes: views.reduce((n, v) => n + v.glass_on_content.length, 0),
    fonts_loaded_everywhere: views.every((v) => v.fonts_loaded.instrument_sans && v.fonts_loaded.ibm_plex_sans && v.fonts_loaded.fira_code),
    external_requests: craft.reduce((n, [, c]) => n + c.external_requests.length, 0) + (parts['gate-egress']?.external_requests?.length ?? 0),
    http_errors: craft.reduce((n, [, c]) => n + c.bad_responses.length, 0) + (parts['gate-egress']?.http_errors?.length ?? 0),
  };
  const totals = {
    ...metrics,
    floor_blockers: metrics.console_errors + metrics.axe_violations + metrics.horizontal_overflow_views
      + metrics.mcp_app_axe_violations + metrics.mcp_app_overflow_views
      + metrics.small_touch_targets + metrics.clipped_command_bar_controls + metrics.inter_font_families
      + metrics.glass_on_content_nodes + metrics.external_requests + metrics.http_errors
      + (metrics.fonts_loaded_everywhere ? 0 : 1),
  };
  const gates = {
    iam_wildcard_sod001: parts['gate-iam-wildcard']?.pass === true,
    okta_heatmap_live: parts['gate-okta-heatmap']?.pass === true,
    evidence_zip_deterministic: parts['gate-evidence-zip']?.byte_identical === true,
    evidence_zip_signature_valid: parts['gate-evidence-zip']?.signature_valid === true,
    fuzz_deterministic_or_alert: parts['gate-fuzz']?.pass === true,
    persistence_reset_import: parts['gate-persistence']?.pass === true,
    zero_egress: parts['gate-egress']?.pass === true,
    phase5_features: parts['gate-phase5']?.pass === true,
    landing_and_mcp: landing.pass === true,
  };
  const screenshots = [
    '320x728-light.png', '320x728-dark.png',
    '390x844-light.png', '390x844-dark.png',
    '768x1024-light.png',
    '1440x900-light.png', '1440x900-dark.png',
    '1440x900-light-inspector.png', '1440x900-dark-inspector.png',
    '1920x1080-light.png',
    '1440x900-light-blast.png', '1440x900-dark-blast.png',
    '1440x900-light-cedar.png',
    '1440x900-light-replay.png', '1440x900-dark-replay.png',
    '320x728-light-landing.png',
    '390x844-light-landing.png', '390x844-dark-landing.png',
    '768x1024-light-landing.png',
    '1440x900-light-landing.png', '1440x900-dark-landing.png',
    '1440x900-light-landing-chapters.png', '1440x900-dark-landing-chapters.png',
    '1920x1080-light-landing.png',
    'mcp-app-light.png', 'mcp-app-dark.png', 'mcp-app-inline.png',
  ].map((f) => {
    const path = resolve(QA_DIR, f);
    return { file: `qa-phase3/${f}`, bytes: existsSync(path) ? statSync(path).size : 0 };
  });
  const report = { generated_at: new Date().toISOString(), seed: 20261207, totals, gates, screenshots, parts };
  writeFileSync(resolve(QA_DIR, 'qa-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  expect(totals.craft_frames).toBe(18);
  expect(totals.mcp_app_frames).toBe(18);
  expect(totals.mcp_app_axe_violations).toBe(0);
  expect(totals.mcp_app_overflow_views).toBe(0);
  expect(landing.mcp_app_surfaces).toEqual(['inline', 'aux_pane', 'global']);
  for (const [frame, part] of craft) expect(part.views.landing, frame).toBeDefined();
  expect(views).toHaveLength(18 * 8);
  expect(totals.console_errors).toBe(0);
  expect(totals.axe_violations).toBe(0);
  expect(totals.horizontal_overflow_views).toBe(0);
  expect(totals.small_touch_targets).toBe(0);
  expect(totals.clipped_command_bar_controls).toBe(0);
  expect(totals.inter_font_families).toBe(0);
  expect(totals.glass_on_content_nodes).toBe(0);
  expect(totals.external_requests).toBe(0);
  expect(totals.http_errors).toBe(0);
  expect(totals.floor_blockers).toBe(0);
  expect(Object.values(gates).every(Boolean), JSON.stringify(gates)).toBe(true);
  expect(screenshots).toHaveLength(27);
  for (const shot of screenshots) expect(shot.bytes, shot.file).toBeGreaterThan(10_000);
});
