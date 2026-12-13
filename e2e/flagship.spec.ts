import { test, expect } from '@playwright/test';
import { PROFILES, closeInspector, folder, guard, open } from './helpers';

test.describe('golden path and shell', () => {
  test('Block Wildcard CTA denies *:* by SOD-001 and synthesizes a 1h scoped grant', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const g = guard(page);
    await open(page);
    await page.getByTestId('cta-block-wildcard').click();
    await expect(page.getByTestId('vault')).toHaveAttribute('data-view', 'evaluator');
    const drawer = page.getByTestId('inspector');
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('detail-level-less')).toHaveAttribute('aria-pressed', 'true');
    const summary = page.getByTestId('inspector-verdict');
    await expect(summary).toContainText('Blocked before human review');
    await expect(summary).toContainText('No wildcards');
    await expect(summary).toContainText('1-hour read-only');
    await expect(summary).toContainText('Teammate sign-off required');
    await expect(drawer).toContainText('Safe replacement summary');
    await expect(drawer).toContainText('Signed audit pack');
    await expect(drawer).not.toContainText(/EXPLICIT_DENY|SOD-001|Terraform|AWS CLI|Winning statement/);
    for (const id of ['provenance', 'diff', 'policy', 'cedar', 'terraform', 'cli']) {
      await expect(page.getByTestId(`inspector-${id}`)).toBeHidden();
    }
    await expect(drawer.getByRole('button', { name: 'Verify', exact: true })).toBeVisible();
    await expect(page.getByTestId('inspector-export-zip')).toBeVisible();
    const toggle = page.getByTestId('inspector-detail-toggle');
    await expect(toggle).toHaveText('Show technical proof (Cedar, Ed25519, AWS IAM JSON)');
    await toggle.click();
    await expect(toggle).toHaveText('Switch to plain-English summary');
    await expect(page.getByTestId('detail-level-more')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('inspector-cedar')).toContainText('Cedar policy');
    await expect(page.getByTestId('inspector-cedar')).toContainText('Matches AWS IAM (EXPLICIT_DENY)');
    await expect(page.getByTestId('inspector-policy')).toContainText('AegisJitScoped1h');
    await expect(drawer).toContainText('genesis 0x00');
    await expect(page.getByTestId('inspector-verdict')).toContainText('EXPLICIT_DENY');
    await expect(page.getByTestId('inspector-verdict')).toContainText('SOD-001');
    await expect(page.getByTestId('inspector-provenance')).toContainText('identity-policy');
    await expect(page.getByTestId('inspector-provenance')).toContainText('BootstrapEverything');
    await expect(page.getByTestId('inspector-provenance-pattern')).toHaveText('*:*');
    const diff = page.getByTestId('inspector-diff');
    await expect(diff).toContainText('"Action": "*:*"');
    await expect(diff).toContainText('sts:GetCallerIdentity');
    await expect(page.getByTestId('inspector-terraform')).toContainText('aws_iam_role_policy');
    await expect(page.getByTestId('inspector-cli')).toContainText('aws iam put-role-policy');

    // Copy prints a small-caps COPIED annotation in the margin, not a toast.
    await page.getByTestId('inspector-terraform-copy').click();
    const note = page.getByTestId('inspector-terraform').getByTestId('copied-note');
    await expect(note).toHaveText(/copied/i);
    expect(await note.evaluate((el) => getComputedStyle(el).fontVariantCaps)).toBe('all-small-caps');

    // Glass header, matte body.
    const head = drawer.locator('.drawer-head');
    expect(await head.evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur(16px)');
    expect(await drawer.locator('.drawer-body').evaluate((el) => getComputedStyle(el).backdropFilter)).toBe('none');

    await closeInspector(page);
    await expect(page.getByTestId('iam-verdict-word')).toHaveText('EXPLICIT_DENY');
    expect(g.consoleErrors.concat(g.pageErrors)).toEqual([]);
  });

  test('every ?profile= preset loads cleanly', async ({ page }) => {
    const g = guard(page);
    for (const slug of PROFILES) {
      await open(page, `?profile=${slug}`);
      await expect(page.getByTestId('vault')).toHaveAttribute('data-loaded-profile', slug);
      await expect(page.getByTestId('rail-profile-switcher')).toHaveValue(slug);
      await expect(page.getByTestId('standfirst')).not.toBeEmpty();
      await expect(page.getByTestId('theorems').locator('.theorem')).toHaveCount(6);
    }
    expect(g.consoleErrors.concat(g.pageErrors, g.badResponses, g.external)).toEqual([]);
  });

  test('guardrail chips SOD-001..006 show live counts and open the formal rule in the inspector', async ({ page }) => {
    await open(page);
    const t = page.getByTestId('theorem-SOD-001');
    const badge = page.getByTestId('console-status-badge');
    await expect(badge).toHaveText('6/6 safety checks active · signatures verified');
    await expect(page.locator('#tele-guard')).toHaveText('Safety checks');
    await expect(page.getByTestId('theorems').locator('.theorem-label')).toHaveText([
      'No wildcards', '4h max limit', 'Peer approval', 'No departed', 'Tenant bound', 'Fresh proof',
    ]);
    await expect(t.locator('.theorem-label')).toHaveText('No wildcards');
    await expect(page.getByTestId('posture-signing')).toHaveText('Tamper-evident proof ready for offline verification');
    await t.click();
    await expect(page.getByTestId('inspector-title')).toHaveText('No wildcards');
    await expect(page.getByTestId('rule-proof')).toContainText('Provisioning Agent');
    await expect(page.getByTestId('inspector')).not.toContainText(/Action\(g\)|OWASP|NIST|SOC 2/);
    await closeInspector(page);
    await page.getByTestId('detail-level-more').click();
    await expect(badge).toHaveText('6/6 guardrails active · Ed25519 verified');
    await expect(page.locator('#tele-guard')).toHaveText('JIT guardrails');
    await expect(page.getByTestId('posture-signing')).toContainText('Ed25519');
    await expect(t.locator('.theorem-label')).toHaveText('Rule SOD-001');
    await expect(t.locator('.theorem-count')).toHaveText(/\d+ blocked|\d+ drift|holds/);
    // Chips replace the paragraph wall: compact, no highlighter fill anywhere on the canvas.
    const box = await t.boundingBox();
    expect(box!.height).toBeLessThan(80);
    expect(await page.locator('main .hl, main mark').count()).toBe(0);
    await t.click();
    await expect(page.getByTestId('inspector-title')).toHaveText('Rule SOD-001');
    await expect(page.getByTestId('rule-statement')).toContainText('Action(g)');
    await expect(page.getByTestId('rule-proof')).toContainText('Counterexample.');
    await expect(page.getByTestId('inspector')).toContainText('OWASP ASI02');
    await page.getByRole('button', { name: 'jit-001', exact: true }).click();
    await expect(page.getByTestId('inspector-provenance-pattern')).toHaveText('*:*');
    await page.getByTestId('inspector-detail-toggle').click();
    await expect(page.getByTestId('inspector')).toContainText('Blocked before human review');
    await expect(page.getByTestId('inspector').getByRole('table')).toBeVisible();
    await expect(page.getByTestId('inspector-diff')).toBeHidden();
  });

  test('risk ledger sits above the fold with segment pills, sorting, and Inspect & Scope', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const head = await page.getByTestId('identity-ledger').locator('tbody tr').first().boundingBox();
    expect(head!.y + head!.height).toBeLessThan(900);
    await expect(page.getByTestId('posture-strip').locator('.card')).toHaveCount(4);
    await page.getByTestId('segment-wildcard').click();
    const n = Number((await page.getByTestId('segment-wildcard').locator('.pill-count').textContent())!);
    await expect(page.getByTestId('identity-ledger').locator('tbody tr')).toHaveCount(n);
    await page.getByTestId('segment-all').click();
    await page.getByTestId('sort-name').click();
    await expect(page.getByTestId('identity-ledger').locator('th[aria-sort="ascending"]')).toHaveCount(1);
    const first = await page.getByTestId('identity-ledger').locator('tbody .row-link').first().textContent();
    const names = await page.getByTestId('identity-ledger').locator('tbody .row-link').allTextContents();
    expect(first).toBe([...names].sort((a, b) => a.localeCompare(b))[0]);
    await page.getByTestId('sort-risk').click();
    await page.getByTestId('inspect-ag-02').click();
    await expect(page.getByTestId('inspector')).toContainText('Grants');
    await expect(page.getByTestId('inspector-diff')).toBeHidden();
    await page.getByTestId('inspector-detail-toggle').click();
    await expect(page.getByTestId('inspector-diff')).toContainText('sts:GetCallerIdentity');
  });

  test('folders switch instantly, ?tab=architecture and the audit seal open the proof view', async ({ page }) => {
    await open(page, '?tab=architecture');
    await expect(page.getByTestId('view-architecture')).toBeVisible();
    await expect(page.getByTestId('proof-chain-status')).toHaveText('VERIFIED');
    for (const f of ['jit', 'evaluator', 'connectors', 'crosswalk', 'entitlements']) {
      const t0 = Date.now();
      await folder(page, f);
      expect(Date.now() - t0).toBeLessThan(2000);
    }
    await page.getByTestId('rail-audit-seal').click();
    await expect(page.getByTestId('view-architecture')).toBeVisible();
    await expect(page.getByTestId('rail-seal-state')).toHaveText('VERIFIED');
    expect(page.url()).toContain('tab=architecture');
  });

  test('"/" focuses the vault filter and narrows the ledger', async ({ page }) => {
    await open(page);
    await page.locator('body').press('/');
    await expect(page.getByTestId('vault-filter')).toBeFocused();
    await page.keyboard.type('agent');
    await expect(page.getByTestId('identity-count')).not.toContainText('25 of 25');
    const shown = Number((await page.getByTestId('identity-count').textContent())!.split(' ')[0]);
    expect(shown).toBeGreaterThanOrEqual(7);
    expect(shown).toBeLessThan(25);
  });

  test('rail collapses on desktop and the choice persists', async ({ page }) => {
    await open(page);
    await page.getByTestId('rail-toggle').click();
    await expect(page.getByTestId('vault')).toHaveAttribute('data-rail', 'collapsed');
    expect(await page.locator('.rail').evaluate((el) => el.getBoundingClientRect().width)).toBeLessThan(80);
    await page.reload();
    await expect(page.getByTestId('vault')).toHaveAttribute('data-rail', 'collapsed');
  });

  test('mobile slide-over navigation replaces the rail at 960px and below', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await expect(page.locator('.rail')).toBeHidden();
    await page.getByTestId('nav-menu').click();
    await expect(page.getByTestId('nav-drawer')).toBeVisible();
    await page.getByTestId('drawer-folder-crosswalk').click();
    await expect(page.getByTestId('nav-drawer')).toBeHidden();
    await expect(page.getByTestId('view-crosswalk')).toBeVisible();
  });
});
