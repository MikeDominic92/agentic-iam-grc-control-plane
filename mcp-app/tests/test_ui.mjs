// Optional Chromium checks. The protocol suite runs independently of Playwright.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const browser = await chromium.launch();
const client = new Client({ name: 'aegisjit-browser-test', version: '1.0.0' });
const page = await browser.newPage();
const errors = [];
page.setDefaultTimeout(4000);
page.on('console', event => { if (event.type() === 'error') errors.push(event.text()); });
page.on('pageerror', error => errors.push(error.message));
page.on('request', request => { if (/^https?:/.test(request.url())) errors.push(request.url()); });

async function standalone() {
  const sizes = [[320, 728], [360, 800], [390, 844], [430, 932], [768, 1024], [1024, 768],
    [1280, 800], [1440, 900], [1920, 1080]];
  for (const theme of ['light', 'dark']) {
    for (const surface of ['inline', 'aux_pane', 'global']) {
      await page.goto(new URL(`../dist/app.html?theme=${theme}&surface=${surface}`, import.meta.url).href);
      await page.locator(`html[data-theme="${theme}"] [data-surface="${surface}"] main`).waitFor();
      assert.equal(await page.locator('footer').count(), 0);
      for (const view of ['Policy', 'Blast', 'JIT', 'Chain']) {
        await page.getByRole('button', { name: view, exact: true }).click();
        await page.getByRole('main', { name: view }).waitFor();
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          const layout = await page.evaluate(() => {
            const app = document.querySelector('.mcp-app');
            const header = document.querySelector('header');
            const main = document.querySelector('main');
            const textSizes = Array.from(document.querySelectorAll('body *'))
              .filter(e => e.getClientRects().length && Array.from(e.childNodes).some(n => n.nodeType === 3 && n.textContent.trim()))
              .map(e => getComputedStyle(e).fontSize);
            return {
              fits: [document.documentElement, app, main, header].every(e => e.scrollWidth <= e.clientWidth),
              height: app.offsetHeight, body: main.clientHeight,
              rail: document.querySelector('.rail-seal').offsetHeight > 0,
              header: header.offsetWidth, sizes: [...new Set(textSizes)],
            };
          });
          const key = [theme, surface, view, width, JSON.stringify(layout)].join(' ');
          assert.ok(layout.fits, key);
          assert.ok(layout.sizes.every(size => ['13px', '14px', '18px'].includes(size)), key);
          assert.equal(layout.rail, surface === 'global' && width >= 860, key);
          if (layout.rail) assert.equal(layout.header, 224, key);
          if (surface === 'inline') assert.ok(layout.height <= 760 && layout.body <= 610, key);
          else assert.equal(layout.height, height, key);
        }
      }
    }
  }
  console.log('PASS 216 browser layouts across nine sizes, three surfaces, two themes and four views');
}

async function hosted() {
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL('../dist/server.bundle.mjs', import.meta.url))],
  }));
  const html = (await client.readResource({ uri: 'ui://aegisjit/app.html' })).contents[0].text;
  const { outputFiles } = await build({
    write: false, bundle: true, platform: 'browser', format: 'iife', globalName: 'Host',
    stdin: {
      contents: 'export { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge"',
      resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    },
  });
  const calls = [];
  await page.exposeFunction('invoke', params => {
    calls.push(params.name);
    return client.callTool(params);
  });
  const frame = page.frameLocator('iframe');
  async function embed(capabilities, name = 'open_aegisjit') {
    const result = await client.callTool({ name, arguments: {} });
    await page.goto('about:blank');
    await page.setContent('<body style="margin:0"><iframe sandbox="allow-scripts" style="width:100%;height:100%;border:0"></iframe></body>');
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate(async ({ result, html, capabilities }) => {
      const iframe = document.querySelector('iframe');
      const hostContext = { theme: 'dark', styles: { variables: { '--color-text-primary': '#aabbcc' } } };
      const bridge = window.bridge = new Host.AppBridge(null, { name: 'QA', version: '1' }, capabilities, { hostContext });
      bridge.oninitialized = async () => {
        await bridge.sendToolInput({ arguments: {} });
        await bridge.sendToolResult(result);
      };
      bridge.oncalltool = params => window.invoke(params);
      bridge.onupdatemodelcontext = async () => ({});
      bridge.onmessage = async value => { window.chat = value; return {}; };
      const transport = new Host.PostMessageTransport(iframe.contentWindow, iframe.contentWindow);
      await bridge.connect(transport);
      // Read extension metadata before generic SDK schema validation.
      const receive = transport.onmessage;
      transport.onmessage = (data, ...args) => {
        if (data.method === 'ui/update-model-context') window.proof = data.params;
        return receive(data, ...args);
      };
      iframe.srcdoc = html;
    }, { html, result, capabilities });
    await frame.locator('main').waitFor();
  }

  await page.setViewportSize({ width: 940, height: 820 });
  await embed({ serverTools: {}, updateModelContext: { text: {}, structuredContent: {} }, message: { text: {} } });
  await frame.locator('[data-surface="aux_pane"] footer').waitFor();
  assert.equal(await frame.locator('.mcp-app').evaluate(el => getComputedStyle(el).color), 'rgb(170, 187, 204)');
  await page.evaluate(() => window.bridge.setHostContext({ theme: 'light', containerDimensions: { maxHeight: 500 } }));
  await frame.locator('html[data-theme="light"] [data-surface="inline"] footer').waitFor();
  assert.ok(await frame.locator('.mcp-app').evaluate(el => el.offsetHeight <= 500));
  await frame.getByText('Attach proof').click();
  await page.waitForFunction(() => !!window.proof);
  assert.equal(await page.evaluate(() => window.proof._meta['com.google.antigravity/ui'].label), 'AegisJIT verdict');
  await frame.getByText('Send fix to chat').click();
  await page.waitForFunction(() => !!window.chat);
  assert.match(await page.evaluate(() => window.chat.content[0].text), /SOD-001/);
  for (const mode of ['AWS IAM JSON', 'Cedar']) {
    await frame.getByText(mode, { exact: true }).click();
    await frame.getByText('Apply 1h scoped policy').click();
    await frame.getByText('ALLOW', { exact: true }).waitFor();
    await frame.getByText('Restore original policy').click();
  }
  await frame.getByLabel('Cedar policy').fill('{');
  await frame.getByRole('alert').first().waitFor();
  await frame.locator('nav').getByText('JIT').click();
  const request = id => frame.locator('.request').filter({ hasText: id }).click();
  await request('jit-001');
  assert.equal(await frame.getByText(/Approve \dh/).count(), 0);
  await request('jit-007');
  await frame.getByText('Approve 1h').click();
  await frame.getByText(/Receipt #12/).waitFor();
  await frame.locator('nav').getByText('Chain').click();
  await frame.getByText('Recompute from genesis').click();
  await frame.getByText(/Verified all 12/).waitFor();
  await frame.getByLabel('Workspace profile').selectOption('default');
  await frame.locator('main').getByText('VERIFIED · 12 links').waitFor();
  for (const tool of ['app_evaluate_workbench', 'app_decide_jit', 'app_verify_chain', 'app_switch_profile']) {
    assert.ok(calls.includes(tool));
  }
  await embed({ serverTools: {} }, 'inspect_blast_radius');
  await frame.locator('[data-surface="global"] svg[aria-label="Blast radius"]').waitFor();
  assert.equal(await frame.locator('footer').count(), 0);
  await frame.getByLabel('Simulate 1h JIT').click();
  await frame.locator('svg').getByText('*:*', { exact: true }).click();
  await frame.locator('.node-detail').getByText('*:*', { exact: true }).waitFor();
  await frame.getByText('1-Hop').click();
  assert.ok(await frame.locator('svg .danger').count());
  assert.equal(await frame.getByRole('button', { name: 'Okta Corp' }).count(), 0);
  await embed({ message: { text: {} } }, 'evaluate_policy');
  assert.equal(await frame.locator('footer button').count(), 1);
  assert.equal(await frame.getByText('Attach proof').count(), 0);
  await embed({ updateModelContext: { text: {} } });
  assert.equal(await frame.locator('footer button').count(), 1);
  await frame.getByText('Attach proof').waitFor();
  await page.evaluate(() => window.bridge.sendToolCancelled({ reason: 'Review cancelled' }));
  await frame.getByText('Review cancelled').waitFor();
  await page.goto('about:blank');
  await page.setContent('<iframe sandbox="allow-scripts"></iframe>');
  await page.locator('iframe').evaluate((iframe, text) => { iframe.srcdoc = text; }, html);
  await frame.locator('[data-surface="inline"]').getByText('EXPLICIT_DENY').waitFor();
  await frame.getByRole('button', { name: 'JIT', exact: true }).click();
  await request('jit-007');
  await frame.getByText('Approve 1h').click();
  await frame.getByText(/Receipt #12/).waitFor();
  console.log('PASS sandboxed SDK lifecycle, host styling, capability gates, conversation actions and live tool calls');
}

try {
  await standalone();
  await hosted();
  assert.deepEqual(errors, []);
} finally {
  await client.close();
  await browser.close();
}
