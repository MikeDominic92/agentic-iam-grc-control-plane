import { test, expect, type Page } from '@playwright/test';
import { createHash, webcrypto } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROFILES, closeInspector, folder, guard, open, policy, requireFront, setIdentityPolicy, writePart } from './helpers';

const { unzipSync, strFromU8 } = requireFront('fflate') as typeof import('fflate');

const sha256 = (b: Uint8Array | Buffer) => createHash('sha256').update(b).digest('hex');

test.describe('phase 3 project gates', () => {
  test('IAM JSON wildcard edits evaluate live to EXPLICIT_DENY citing SOD-001 with provenance and a 1h diff', async ({ page }) => {
    const t0 = Date.now();
    const g = guard(page);
    await open(page, '?tab=evaluator');
    const word = page.getByTestId('iam-verdict-word');
    await expect(word).toHaveText('ALLOW');
    const results: Array<{ input: string; verdict: string; rules: string; pattern: string; alert: boolean }> = [];

    const variants: Array<{ name: string; text: string; pattern: string; alert: boolean }> = [
      { name: '"Action": "*"', text: policy('*'), pattern: '*', alert: false },
      { name: '"Action": "*:*"', text: policy('*:*'), pattern: '*:*', alert: false },
      { name: '"Action": "Action:*"', text: policy('Action:*'), pattern: 'Action:*', alert: false },
      { name: '"Action": "iam:*"', text: policy('iam:*'), pattern: 'iam:*', alert: false },
      { name: 'raw Action:*', text: '{\n  "Version": "2012-10-17",\n  "Statement": [{ "Sid": "Raw", "Effect": "Allow", Action:*, "Resource": "*" }]\n}', pattern: 'Action:*', alert: true },
    ];
    for (const v of variants) {
      await setIdentityPolicy(page, v.text);
      await expect(word).toHaveText('EXPLICIT_DENY');
      await expect(page.getByTestId('iam-rules')).toContainText('SOD-001');
      await expect(page.getByTestId('iam-provenance-pattern')).toHaveText(v.pattern);
      await expect(page.getByTestId('iam-provenance').locator('mark')).toHaveCount(3);
      await expect(page.getByTestId('iam-diff')).toContainText('sts:GetCallerIdentity');
      await expect(page.getByTestId('iam-diff')).toContainText('(1h)');
      await expect(page.getByTestId('synth-terraform')).toContainText('resource "aws_iam_role_policy"');
      await expect(page.getByTestId('synth-cli')).toContainText('aws iam put-role-policy');
      if (v.alert) await expect(page.getByTestId('iam-diagnostics')).toHaveAttribute('role', 'alert');
      else await expect(page.getByTestId('iam-diagnostics')).toHaveCount(0);
      results.push({ input: v.name, verdict: (await word.textContent()) ?? '', rules: (await page.getByTestId('iam-rules').textContent()) ?? '', pattern: v.pattern, alert: v.alert });
    }
    // Winning statement is highlighted with <mark> in the source.
    await setIdentityPolicy(page, policy('*'));
    await expect(page.getByTestId('iam-winning-source').locator('mark')).toHaveText('"*"');
    writePart('gate-iam-wildcard', { pass: true, duration_ms: Date.now() - t0, variants: results, console_errors: g.consoleErrors, page_errors: g.pageErrors });
    expect(g.consoleErrors.concat(g.pageErrors)).toEqual([]);
  });

  test('editing Okta JSON updates the sticky-first-column SoD heatmap live', async ({ page }) => {
    const t0 = Date.now();
    const g = guard(page);
    await open(page, '?tab=evaluator');
    const summary = page.getByTestId('sod-summary');
    await expect(summary).toContainText('4 violations across 10 users and 4 rules');
    await expect(page.getByTestId('heat-00u-ortiz-SOD-AP')).toHaveAttribute('data-state', 'violation');
    const sticky = await page.locator('.heat-user').nth(1).evaluate((el) => getComputedStyle(el).position);
    expect(sticky).toBe('sticky');

    const dir = JSON.parse(await page.getByTestId('okta-editor').inputValue()) as { users: Array<{ id: string; groups: string[] }> };
    dir.users.find((u) => u.id === '00u-ortiz')!.groups = ['grp:Finance-All', 'grp:Finance-Leads'];
    await page.getByTestId('okta-editor').fill(JSON.stringify(dir, null, 2));
    await expect(summary).toContainText('3 violations');
    await expect(page.getByTestId('heat-00u-ortiz-SOD-AP')).toHaveAttribute('data-state', 'partial');

    // Rule exclusion: put Mendes in Agents so the release rule no longer assigns Audit-Signoff.
    dir.users.find((u) => u.id === '00u-mendes')!.groups.push('grp:Agents');
    await page.getByTestId('okta-editor').fill(JSON.stringify(dir, null, 2));
    await expect(summary).toContainText('2 violations');

    const pairs = JSON.parse(await page.getByTestId('pairs-editor').inputValue()) as unknown[];
    pairs.push({ id: 'SOD-FIN', a: 'grp:Finance-All', b: 'grp:Finance-Leads', severity: 'medium' });
    await page.getByTestId('pairs-editor').fill(JSON.stringify(pairs, null, 2));
    await expect(summary).toContainText('5 rules');
    await expect(page.getByTestId('heat-00u-okafor-SOD-FIN')).toHaveAttribute('data-state', 'violation');

    await page.getByTestId('pairs-editor').fill('[{"id": "x"}]');
    await expect(page.getByTestId('sod-diagnostics')).toHaveAttribute('role', 'alert');
    writePart('gate-okta-heatmap', { pass: true, duration_ms: Date.now() - t0, sticky_first_column: sticky === 'sticky', console_errors: g.consoleErrors, page_errors: g.pageErrors });
    expect(g.consoleErrors.concat(g.pageErrors)).toEqual([]);
  });

  test('signed evidence ZIP is deterministic and verifies offline', async ({ page, browser }) => {
    const t0 = Date.now();
    const g = guard(page);
    await open(page, '?tab=crosswalk');
    await expect(page.getByTestId('honesty-notice')).toHaveText('Browser-generated key proves artifact integrity and consistency, not PKI identity attestation.');
    const grab = async () => {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('evidence-export-zip').click()]);
      return readFileSync((await dl.path())!);
    };
    const a = await grab();
    await expect(page.getByTestId('zip-result')).toBeVisible();
    const b = await grab();
    const identical = Buffer.compare(a, b) === 0;
    expect(identical, 'two exports of unchanged state must be byte-identical').toBe(true);

    const files = unzipSync(new Uint8Array(a));
    const names = Object.keys(files).sort();
    expect(names).toEqual(['inputs/evaluation.json', 'inputs/iam-policy.json', 'inputs/okta-rules.json', 'inputs/receipt-chain.json', 'manifest.json', 'manifest.sig', 'pubkey.jwk', 'verify.html']);
    const manifestText = strFromU8(files['manifest.json']);
    const manifest = JSON.parse(manifestText) as { files: Array<{ path: string; sha256: string; bytes: number }>; signature: { alg: string }; oscal: { version: string }; notice: string };
    const digests = manifest.files.map((f) => ({ path: f.path, ok: sha256(files[f.path]) === f.sha256 && files[f.path].length === f.bytes }));
    expect(digests.every((d) => d.ok)).toBe(true);
    expect(manifest.oscal.version).toBe('1.2.1');
    // JCS: canonical form equals a sorted-key compact re-serialization.
    const jcs = (v: unknown): string =>
      v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(jcs).join(',')}]` : `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${jcs((v as Record<string, unknown>)[k])}`).join(',')}}`;
    expect(jcs(manifest)).toBe(manifestText);

    const jwk = JSON.parse(strFromU8(files['pubkey.jwk'])) as JsonWebKey;
    const sig = Buffer.from(strFromU8(files['manifest.sig']).trim(), 'base64url');
    const ed = jwk.kty === 'OKP';
    const key = await webcrypto.subtle.importKey('jwk', jwk, ed ? { name: 'Ed25519' } : { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const sigOk = await webcrypto.subtle.verify(ed ? { name: 'Ed25519' } : { name: 'ECDSA', hash: 'SHA-256' }, key, sig, Buffer.from(manifestText));
    expect(sigOk).toBe(true);

    // Tampering with an input must be caught by the offline verifier.
    const dir = mkdtempSync(join(tmpdir(), 'aegis-zip-'));
    const zipPath = join(dir, 'bundle.zip');
    writeFileSync(zipPath, a);
    writeFileSync(join(dir, 'verify.html'), files['verify.html']);
    const vp = await browser.newPage();
    const vg = guard(vp, 'file://');
    await vp.goto(pathToFileURL(join(dir, 'verify.html')).href);
    await vp.locator('#pick').setInputFiles(zipPath);
    await expect(vp.locator('body')).toHaveAttribute('data-verified', 'true');
    const tampered = Buffer.from(a);
    const at = tampered.indexOf(Buffer.from('"verdict"'));
    tampered[at + 2] = tampered[at + 2] === 0x65 ? 0x45 : 0x65;
    const badPath = join(dir, 'tampered.zip');
    writeFileSync(badPath, tampered);
    await vp.locator('#pick').setInputFiles(badPath);
    await expect(vp.locator('body')).toHaveAttribute('data-verified', 'false');
    await vp.close();

    writePart('gate-evidence-zip', {
      pass: identical && sigOk,
      duration_ms: Date.now() - t0,
      byte_identical: identical,
      zip_sha256: sha256(a),
      bytes: a.length,
      entries: names,
      digests,
      signature_alg: manifest.signature.alg,
      signature_valid: sigOk,
      verify_html_offline: true,
      verify_html_detects_tamper: true,
      verify_html_external_requests: vg.external.filter((u) => !u.startsWith('file:')),
      console_errors: g.consoleErrors,
    });
    expect(g.consoleErrors.concat(g.pageErrors)).toEqual([]);
  });

  test('live mutation fuzz yields deterministic output or role=alert with zero errors', async ({ page }) => {
    const t0 = Date.now();
    const g = guard(page);
    page.on('pageerror', (e) => {
      throw e;
    });
    const VALUES = ['', 'a'.repeat(10000), '🙂 مرحبا', '<script>x</script>', '-1', '1e309'];
    const targets: Array<{ view: string; testId: string; sig: (p: Page) => Promise<string> }> = [
      ...['iam-editor', 'tuple-action', 'tuple-resource', 'tuple-duration', 'tuple-context', 'tuple-principal', 'tuple-approver'].map((testId) => ({
        view: 'evaluator',
        testId,
        sig: async (p: Page) => `${await p.getByTestId('iam-verdict').innerText()}|${await p.getByRole('alert').count()}`,
      })),
      ...['okta-editor', 'pairs-editor'].map((testId) => ({ view: 'evaluator', testId, sig: async (p: Page) => `${await p.getByTestId('sod-summary').innerText()}|${await p.getByRole('alert').count()}` })),
      { view: 'connectors', testId: 'payload-editor', sig: async (p: Page) => (await p.getByTestId('diagnosis').innerText()).slice(0, 400) },
      { view: 'jit', testId: 'sim-scope', sig: async (p: Page) => `${await p.getByTestId('evaluate-btn').isDisabled()}` },
      { view: 'jit', testId: 'approver-input', sig: async (p: Page) => `${await p.getByTestId('approve-btn').isDisabled()}` },
      { view: 'entitlements', testId: 'vault-filter', sig: async (p: Page) => (await p.getByTestId('view-entitlements').innerText()).slice(0, 2000) },
    ];
    await open(page);
    const rows: Array<{ input: string; value: string; deterministic: boolean; alert_or_update: boolean }> = [];
    let current = 'entitlements';
    for (const t of targets) {
      if (t.view !== current) {
        await folder(page, t.view);
        current = t.view;
      }
      if (t.view === 'jit') await closeInspector(page);
      const field = page.getByTestId(t.testId);
      for (const v of VALUES) {
        await field.fill(v);
        const s1 = await t.sig(page);
        await field.fill('x');
        await field.fill(v);
        const s2 = await t.sig(page);
        const alert = (await page.getByRole('alert').count()) > 0;
        rows.push({ input: t.testId, value: v.length > 24 ? `${v.slice(0, 12)}... (${v.length})` : v, deterministic: s1 === s2, alert_or_update: alert || s1.length > 0 });
        expect(s1, `${t.testId} <- ${v.slice(0, 20)}`).toBe(s2);
      }
    }
    writePart('gate-fuzz', { pass: rows.every((r) => r.deterministic && r.alert_or_update), duration_ms: Date.now() - t0, cases: rows.length, rows, console_errors: g.consoleErrors, page_errors: g.pageErrors });
    expect(g.consoleErrors.concat(g.pageErrors)).toEqual([]);
  });

  test('persistence: approval and receipt survive reload, Reset Demo restores the seed, Export/Import roundtrips', async ({ page, context }) => {
    const t0 = Date.now();
    const g = guard(page);
    await open(page, '?tab=jit');
    const seedHead = (await page.getByTestId('rail-seal-head').textContent())!;
    expect(seedHead).toContain('11 links');

    await page.getByTestId('jit-row-jit-006').click();
    await closeInspector(page);
    await page.getByTestId('approver-input').fill('Avery Lin');
    await page.getByTestId('approve-btn').click();
    await expect(page.getByTestId('jit-verdict-jit-006')).toHaveText('APPROVED');
    const fresh = (await page.getByTestId('fresh-receipt-hash').textContent())!.split('->')[1].trim();
    await expect(page.getByTestId('vault')).toHaveAttribute('data-saved-receipts', '12');
    await folder(page, 'evaluator');
    await setIdentityPolicy(page, policy('*:*'));
    await expect(page.getByTestId('iam-verdict-word')).toHaveText('EXPLICIT_DENY');
    await page.waitForTimeout(400);

    await page.reload();
    await expect(page.getByTestId('vault')).toHaveAttribute('data-ready', 'true');
    await expect(page.getByTestId('iam-verdict-word')).toHaveText('EXPLICIT_DENY');
    await folder(page, 'jit');
    await expect(page.getByTestId('jit-verdict-jit-006')).toHaveText('APPROVED');
    await expect(page.getByTestId('rail-seal-head')).toContainText('12 links');
    await expect(page.getByTestId('rail-seal-head')).toContainText(fresh.slice(0, 10));
    await expect(page.getByTestId('rail-seal-state')).toHaveText('VERIFIED');
    await page.getByTestId('jit-row-jit-006').click();
    await closeInspector(page);
    await expect(page.getByTestId('revocation-countdown')).toBeVisible();
    const persisted = true;

    // Export state, then reset, then import it back.
    await page.getByTestId('utility-trigger').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-state').click()]);
    const statePath = (await dl.path())!;
    const exported = JSON.parse(readFileSync(statePath, 'utf8')) as { kind: string; engine: { receipts: unknown[] } };
    expect(exported.kind).toBe('aegisjit-state');
    expect(exported.engine.receipts).toHaveLength(12);

    // A second tab sees the reset through BroadcastChannel.
    const other = await context.newPage();
    await other.goto('/?tab=jit');
    await expect(other.getByTestId('vault')).toHaveAttribute('data-ready', 'true');
    await expect(other.getByTestId('jit-verdict-jit-006')).toHaveText('APPROVED');

    await page.getByTestId('utility-trigger').click();
    await page.getByTestId('reset-demo').click();
    await expect(page.getByTestId('status-line')).toContainText('Reset to seed 20261207');
    await expect(page.getByTestId('jit-verdict-jit-006')).toHaveText('AWAITING HUMAN');
    await expect(page.getByTestId('rail-seal-head')).toHaveText(seedHead);
    await expect(other.getByTestId('jit-verdict-jit-006')).toHaveText('AWAITING HUMAN');
    const crossTab = true;
    await other.close();
    await page.reload();
    await expect(page.getByTestId('vault')).toHaveAttribute('data-ready', 'true');
    await expect(page.getByTestId('jit-verdict-jit-006')).toHaveText('AWAITING HUMAN');
    await expect(page.getByTestId('rail-seal-head')).toHaveText(seedHead);
    await folder(page, 'evaluator');
    await expect(page.getByTestId('iam-verdict-word')).toHaveText('ALLOW');
    const resetOk = true;

    await page.getByTestId('import-state-input').setInputFiles(statePath);
    await expect(page.getByTestId('status-line')).toContainText('Imported state: 12 receipts, chain VERIFIED');
    await expect(page.getByTestId('iam-verdict-word')).toHaveText('EXPLICIT_DENY');
    await folder(page, 'jit');
    await expect(page.getByTestId('jit-verdict-jit-006')).toHaveText('APPROVED');

    // A tampered import is refused.
    const bad = JSON.parse(readFileSync(statePath, 'utf8')) as { engine: { receipts: Array<{ actor: string }> } };
    bad.engine.receipts[3].actor = 'human:mallory';
    const badPath = join(mkdtempSync(join(tmpdir(), 'aegis-state-')), 'bad.json');
    writeFileSync(badPath, JSON.stringify(bad));
    await page.getByTestId('import-state-input').setInputFiles(badPath);
    await expect(page.getByTestId('status-line')).toContainText('Import refused');

    writePart('gate-persistence', { pass: true, duration_ms: Date.now() - t0, approval_and_receipt_persisted: persisted, reset_restores_seed: resetOk, seed_head: seedHead, cross_tab_reset: crossTab, export_import_roundtrip: true, tampered_import_refused: true, console_errors: g.consoleErrors });
    expect(g.consoleErrors.concat(g.pageErrors)).toEqual([]);
  });

  test('zero network egress and zero HTTP errors across a full tour', async ({ page }) => {
    const t0 = Date.now();
    const g = guard(page);
    for (const slug of PROFILES) await open(page, `?profile=${slug}`);
    for (const f of ['jit', 'evaluator', 'connectors', 'crosswalk']) await folder(page, f);
    await page.getByTestId('cta-block-wildcard').click();
    await expect(page.getByTestId('inspector')).toBeVisible();
    await Promise.all([page.waitForEvent('download'), page.getByTestId('inspector-export-zip').click()]);
    await closeInspector(page);
    await page.getByTestId('verify-chain').click();
    const apiCalls = g.external.concat([]).length;
    writePart('gate-egress', { pass: g.external.length === 0 && g.badResponses.length === 0, duration_ms: Date.now() - t0, requests: g.requests, external_requests: g.external, http_errors: g.badResponses, api_calls: apiCalls, profiles_loaded: PROFILES });
    expect(g.external).toEqual([]);
    expect(g.badResponses).toEqual([]);
    expect(g.consoleErrors.concat(g.pageErrors)).toEqual([]);
  });

  test('no request ever targets /api in browser mode', async ({ page }) => {
    const api: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.startsWith('/api')) api.push(r.url());
    });
    await open(page, '?tab=jit');
    await page.getByTestId('preset-clean').click();
    await page.getByTestId('evaluate-btn').click();
    await expect(page.getByTestId('eval-result')).toBeVisible();
    expect(api).toEqual([]);
  });
});
