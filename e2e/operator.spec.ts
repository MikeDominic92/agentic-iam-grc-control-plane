import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, closeInspector, folder, guard, open, policy, setIdentityPolicy } from './helpers';

test.describe('operator flows', () => {
  test('human gate approves a clean request, refuses self approval and blocked requests', async ({ page }) => {
    const g = guard(page);
    await open(page, '?tab=jit');
    await page.getByTestId('jit-row-jit-001').click();
    await closeInspector(page);
    await expect(page.getByTestId('approve-btn')).toBeDisabled();

    await page.getByTestId('jit-row-jit-007').click();
    await closeInspector(page);
    await page.getByTestId('approver-input').fill('Hannah Kowalski');
    await page.getByTestId('approve-btn').click();
    await expect(page.getByTestId('jit-error')).toContainText('SOD-003');

    await page.getByTestId('approver-input').fill('Avery Lin');
    await page.getByTestId('approve-hours').fill('1');
    await page.getByTestId('approve-btn').click();
    await expect(page.getByTestId('jit-verdict-jit-007')).toHaveText('APPROVED');
    await expect(page.getByTestId('revocation-countdown')).toHaveText(/^00:(59|60|00):\d\d$|^01:00:00$/);
    await expect(page.getByTestId('fresh-receipt-hash')).toBeVisible();
    await expect(page.getByTestId('chain-status')).toHaveText('VERIFIED');
    expect(g.consoleErrors.concat(g.pageErrors)).toEqual([]);
  });

  test('guardrail evaluation of a new request writes a receipt', async ({ page }) => {
    await open(page, '?tab=jit');
    await page.getByTestId('preset-wildcard').click();
    await page.getByTestId('evaluate-btn').click();
    await expect(page.getByTestId('eval-result')).toContainText('BLOCKED_WILDCARD');
    await expect(page.getByTestId('eval-result')).toContainText('receipt #12');
    await page.getByTestId('preset-duration').click();
    await page.getByTestId('evaluate-btn').click();
    await expect(page.getByTestId('eval-result')).toContainText('BLOCKED_DURATION');
  });

  test('IAM evaluator follows AWS matching rules', async ({ page }) => {
    await open(page, '?tab=evaluator');
    const word = page.getByTestId('iam-verdict-word');
    await expect(word).toHaveText('ALLOW');

    // Action matching is case-insensitive.
    await page.getByTestId('tuple-action').fill('S3:getobject');
    await expect(word).toHaveText('ALLOW');
    // Resource matching is case-sensitive: falls to an implicit deny at step 5.
    await page.getByTestId('tuple-action').fill('s3:GetObject');
    await page.getByTestId('tuple-resource').fill('arn:aws:s3:::Billing-Exports-Prod/invoices/2026-11.csv');
    await expect(word).toHaveText('IMPLICIT_DENY');
    await expect(page.getByTestId('iam-verdict-headline')).toContainText('step 5');
    await page.getByTestId('tuple-resource').fill('arn:aws:s3:::billing-exports-prod/invoices/2026-11.csv');

    // Boundary intersection: identity allows logs, boundary allows logs, SCP allows all.
    await setIdentityPolicy(page, policy('s3:PutObject'));
    await page.getByTestId('tuple-action').fill('s3:PutObject');
    await expect(word).toHaveText('IMPLICIT_DENY');
    await expect(page.getByTestId('iam-verdict-headline')).toContainText('step 6');

    // ${aws:username} expands only for Version 2012-10-17.
    await setIdentityPolicy(page, JSON.stringify({ Version: '2012-10-17', Statement: [{ Sid: 'Home', Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::billing-exports-prod/${aws:username}/*' }] }));
    await page.getByTestId('tuple-action').fill('s3:GetObject');
    await page.getByTestId('tuple-resource').fill('arn:aws:s3:::billing-exports-prod/provisioning-agent/a.csv');
    await expect(word).toHaveText('ALLOW');
    await setIdentityPolicy(page, JSON.stringify({ Version: '2008-10-17', Statement: [{ Sid: 'Home', Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::billing-exports-prod/${aws:username}/*' }] }));
    await expect(word).toHaveText('IMPLICIT_DENY');

    // Unsupported operators are INDETERMINATE, never guessed.
    await setIdentityPolicy(page, policy('s3:GetObject', { Condition: { 'ForAnyValue:StringLike': { 'aws:TagKeys': ['team*'] } } }));
    await expect(word).toHaveText('INDETERMINATE');
    // Supported IpAddress CIDR.
    await setIdentityPolicy(page, policy('s3:GetObject', { Condition: { IpAddress: { 'aws:SourceIp': '10.20.0.0/16' } } }));
    await expect(word).toHaveText('ALLOW');
    await setIdentityPolicy(page, policy('s3:GetObject', { Condition: { IpAddress: { 'aws:SourceIp': '192.168.0.0/16' } } }));
    await expect(word).toHaveText('IMPLICIT_DENY');
  });

  test('IAM guardrail overlay trips SOD-001 to SOD-006', async ({ page }) => {
    await open(page, '?tab=evaluator');
    const rules = page.getByTestId('iam-rules');
    await setIdentityPolicy(page, policy(['iam:PassRole', 'lambda:CreateFunction']));
    await expect(rules).toContainText('SOD-001');
    await setIdentityPolicy(page, JSON.stringify({ Version: '2012-10-17', Statement: [{ Sid: 'Inverse', Effect: 'Allow', NotAction: 'iam:*', Resource: '*' }] }));
    await expect(rules).toContainText('SOD-001');
    await setIdentityPolicy(page, policy(['iam:CreateUser', 'iam:AttachUserPolicy']));
    await expect(rules).toContainText('SOD-003');
    await setIdentityPolicy(page, policy('s3:GetObject'));
    await page.getByTestId('tuple-duration').fill('6');
    await expect(rules).toContainText('SOD-002');
    await page.getByTestId('tuple-duration').fill('1');
    await page.getByTestId('tuple-approver').fill('provisioning-agent');
    await expect(rules).toContainText('SOD-003');
    await page.getByTestId('tuple-approver').fill('avery.lin');
    await page.getByTestId('tuple-status').selectOption('terminated');
    await expect(rules).toContainText('SOD-004');
    await page.getByTestId('tuple-status').selectOption('active');
    await page.getByTestId('tuple-resource').fill('arn:aws:dynamodb:us-east-1:999999999999:table/payroll');
    await expect(rules).toContainText('SOD-005');
    await page.getByTestId('tuple-resource').fill('arn:aws:s3:::billing-exports-prod/x');
    await page.getByTestId('tuple-context').fill(JSON.stringify({ 'aegis:EvidenceCollectedAt': '2026-01-01T00:00:00Z', 'aws:MultiFactorAuthPresent': 'true' }));
    await expect(rules).toContainText('SOD-006');
  });

  test('connector drift diagnoses live payload edits and persists remediation state', async ({ page }) => {
    await open(page, '?tab=connectors');
    await expect(page.getByTestId('fault-category')).not.toBeEmpty();
    await page.getByTestId('payload-editor').fill('{"http_status": 429, "headers": {"Retry-After": "30"}, "error": "Too Many Requests"}');
    await expect(page.getByTestId('fault-category')).toHaveText('rate_limit_429');
    await page.getByTestId('payload-editor').fill('{"http_status": 429,');
    await expect(page.getByRole('alert')).toContainText('Not valid JSON');
    const first = page.locator('[data-testid^="remediation-"]').first();
    await first.selectOption('fix-applied');
    await page.reload();
    await expect(page.locator('[data-testid^="remediation-"]').first()).toHaveValue('fix-applied');
    await page.getByTestId('connector-ledger').locator('.row-link').first().click();
    await expect(page.getByTestId('inspector-fix')).toContainText('curl');
  });

  test('OSCAL packs list 15 controls and open control evidence', async ({ page }) => {
    await open(page, '?tab=crosswalk&profile=tines-grc-automation');
    await expect(page.getByTestId('crosswalk-table').locator('tbody tr')).toHaveCount(15);
    await expect(page.getByTestId('claim-banner')).toContainText('Questionnaire claims');
    await page.getByTestId('crosswalk-table').locator('tbody .row-link').first().click();
    await expect(page.getByTestId('inspector-sql')).toContainText('SELECT');
  });

  test('every data-claim matches claims.json and the eval dialog opens', async ({ page }) => {
    const claims = JSON.parse(readFileSync(resolve(REPO, 'claims.json'), 'utf8')) as { claims: Record<string, string> };
    await open(page, '?tab=architecture');
    const els = page.locator('[data-claim]');
    expect(await els.count()).toBeGreaterThanOrEqual(Object.keys(claims.claims).length);
    for (const el of await els.all()) {
      const k = (await el.getAttribute('data-claim'))!;
      await expect(el).toHaveText(claims.claims[k]);
    }
    await page.getByTestId('utility-trigger').click();
    await page.getByTestId('open-evals').click();
    await expect(page.getByTestId('eval-status')).toBeVisible();
    await expect(page.getByTestId('browser-evals')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('utility-trigger').click();
    await page.getByTestId('open-walkthrough').click();
    await expect(page.getByTestId('walkthrough')).toBeVisible();
  });

  test('theme toggle switches between Executive Midnight dark default and Arctic Slate light', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(9, 14, 26)');
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(244, 247, 251)');
    await folder(page, 'evaluator');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(9, 14, 26)');
  });
});
