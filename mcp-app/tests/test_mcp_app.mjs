import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const uri = 'ui://aegisjit/app.html';
const mimeType = 'text/html;profile=mcp-app';
const client = new Client({ name: 'aegisjit-test', version: '1.0.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('../dist/server.bundle.mjs', import.meta.url))],
});
const framingErrors = [];
client.onerror = error => framingErrors.push(error.message);

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, result.content[0]?.text);
  assert.ok(result.content[0].text.trim());
  assert.ok(result.structuredContent);
  return result.structuredContent;
}

function checkChain(chain, length) {
  assert.equal(chain.valid, true);
  assert.equal(chain.count, length);
  assert.equal(chain.receipts.length, length);
  assert.equal(chain.genesis_hash, '0'.repeat(64));
  let previous = chain.genesis_hash;
  for (const [index, receipt] of chain.receipts.entries()) {
    const { receipt_hash, ...body } = receipt;
    assert.equal(body.prev_hash, previous);
    assert.equal(body.seq, index + 1);
    previous = createHash('sha256').update(JSON.stringify(body, Object.keys(body).sort())).digest('hex');
    assert.equal(receipt_hash, previous);
  }
  assert.match(chain.head_hash, /^[a-f0-9]{64}$/);
  assert.equal(chain.head_hash, previous);
}

try {
  await client.connect(transport);
  const resource = (await client.listResources()).resources.find(r => r.uri === uri);
  assert.equal(resource.mimeType, mimeType);
  assert.deepEqual(resource._meta.ui, { prefersBorder: false });
  const [app] = (await client.readResource({ uri })).contents;
  assert.equal(app.mimeType, mimeType);
  assert.equal(app._meta.ui.prefersBorder, false);
  const bytes = Buffer.byteLength(app.text);
  assert.ok(bytes > 0 && bytes < 10 * 1024 * 1024);
  assert.ok(/^<!doctype html>/i.test(app.text));
  assert.ok(/<script\b[^>]*type="module"[^>]*>\S/i.test(app.text), 'missing inline JavaScript');
  assert.ok(/<style\b[^>]*>[^<]*\.mcp-app/i.test(app.text), 'missing inline CSS');
  assert.ok(!/<(?:script\b[^>]*\bsrc|link\b[^>]*\bhref)\s*=/i.test(app.text), 'external asset in app');
  console.log(`PASS self-contained HTML (${bytes} bytes)`);

  const tools = Object.fromEntries((await client.listTools()).tools.map(t => [t.name, t]));
  for (const name of ['open_aegisjit', 'evaluate_policy', 'inspect_blast_radius']) {
    assert.equal(tools[name]._meta.ui.resourceUri, uri);
    assert.deepEqual(tools[name].inputSchema.required ?? [], []);
  }
  assert.deepEqual(tools.open_aegisjit._meta['com.google.antigravity/ui'].entrypoints, [
    { type: 'aux_pane', title: 'AegisJIT', hideFloatingComposer: true },
    { type: 'global', title: 'AegisJIT' },
  ]);
  for (const name of ['app_evaluate_workbench', 'app_decide_jit', 'app_verify_chain', 'app_switch_profile']) {
    assert.deepEqual(tools[name]._meta.ui, { visibility: ['app'] });
  }
  console.log('PASS SEP-1865 resources, entrypoints and tool visibility');

  const state = await call('open_aegisjit');
  const stateBytes = Buffer.byteLength(JSON.stringify(state));
  assert.ok(stateBytes < 1024 * 1024);
  assert.equal(state.profile, 'conductorone-agentic-iga');
  assert.equal(state.principal_id, 'ag-02');
  assert.equal(state.evaluation.input.principal_id, 'ag-02');
  assert.equal(state.evaluation.provenance.pattern, '*:*');
  assert.equal(state.evaluation.verdict, 'EXPLICIT_DENY');
  assert.equal(state.evaluation.rule, 'SOD-001');
  assert.equal(state.blast_radius.identityId, 'ag-02');
  assert.equal(state.jit_requests.filter(r => r.status === 'pending').length, 5);
  checkChain(state.chain, 11);
  console.log(`PASS empty launch (${stateBytes} bytes) and 11 verified receipts`);

  const iam = await call('evaluate_policy', { mode: 'iam' });
  assert.equal(iam.verdict, 'EXPLICIT_DENY');
  assert.equal(iam.guardrails[0].rule, 'SOD-001');
  assert.ok(iam.synthesis.diff.length);
  assert.equal((await call('evaluate_policy', { mode: 'cedar' })).rule, 'SOD-001');
  const scenarios = ['agent-wildcard', 'duration', 'self-approval', 'terminated', 'cross-tenant', 'expired'];
  for (const mode of ['iam', 'cedar']) {
    for (const [index, scenario] of scenarios.entries()) {
      const result = await call('app_evaluate_workbench', { mode, scenario });
      assert.equal(result.rule, `SOD-00${index + 1}`);
    }
    assert.equal((await call('app_evaluate_workbench', { mode, scenario: 's3-read' })).verdict, 'ALLOW');
    const invalid = await call('app_evaluate_workbench', { mode, policy_text: '{', action: 's3:GetObject' });
    assert.ok(invalid.errors.length);
    assert.notEqual(invalid.verdict, 'ALLOW');
  }
  console.log('PASS IAM and Cedar edits, all six guardrails and parse errors');

  const radius = await call('inspect_blast_radius', { principal_id: 'ag-02', simulate_1h: true });
  const { beforeTargets, afterTargets, riskBefore, riskAfter } = radius.simulation;
  assert.deepEqual([beforeTargets, afterTargets, riskBefore, riskAfter], [7, 3, 73, 25]);
  assert.equal(radius.hopDepth, 2);
  const standing = await call('inspect_blast_radius', { hop_depth: 1, simulate_1h: false });
  assert.ok(standing.nodes.some(n => n.wildcard));
  assert.ok(!standing.nodes.some(n => n.kind === 'target'));
  console.log('PASS blast radius 7 -> 3 targets, 73 -> 25 risk, both hop depths');

  const profiles = tools.app_switch_profile.inputSchema.properties.profile.enum;
  assert.equal(profiles.length, 6);
  for (const profile of profiles) assert.equal((await call('app_switch_profile', { profile })).profile, profile);
  const approve = { request_id: 'jit-007', decision: 'approve', approver: 'Avery Lin', approved_hours: 1 };
  for (const attempt of [
    ...state.jit_requests.filter(r => r.status === 'blocked').map(r => ({ request_id: r.id })),
    { approver: 'Hannah Kowalski' }, { approver: 'h-15' }, { approver: 'ag-02' }, { approver: 'Unknown' },
    { approver: 'Noah Petrakis' }, { approved_hours: 0 }, { approved_hours: 5 }, { approved_hours: 1.5 },
    { approved_hours: 2 }, { profile_id: 'tines-grc-automation' },
  ]) {
    const blocked = await client.callTool({ name: 'app_decide_jit', arguments: { ...approve, ...attempt } });
    assert.equal(blocked.isError, true, JSON.stringify(attempt));
  }
  const initial = await call('app_verify_chain');
  checkChain(initial, 11);
  assert.equal(initial.head_hash, state.chain.head_hash);
  console.log('PASS six profiles and rejected approvals leave the chain intact');

  const result = await call('app_decide_jit', approve);
  assert.equal(result.status, 'approved');
  assert.equal(result.revocation_timer_minutes, 60);
  assert.equal(result.receipt.seq, 12);
  assert.equal(result.receipt.prev_hash, initial.head_hash);
  assert.equal(result.receipt.actor, 'human:Avery Lin');
  assert.equal(result.receipt_chain.valid, true);
  checkChain(await call('app_verify_chain'), 12);
  assert.ok((await client.callTool({ name: 'app_decide_jit', arguments: approve })).isError);
  const switched = await call('app_switch_profile', { profile: 'default' });
  checkChain(switched.chain, 12);
  assert.equal(switched.jit_requests.find(r => r.id === approve.request_id).status, 'approved');
  const denied = await call('app_decide_jit', { ...approve, request_id: 'jit-009', decision: 'deny' });
  assert.equal(denied.status, 'denied');
  checkChain(denied.chain, 13);
  assert.deepEqual(framingErrors, []);
  console.log('PASS receipt #12, duplicate rejection, denial and clean stdio');
} finally {
  await client.close();
}

// Check the direct source entrypoint and the alternative plugin HTML path.
const scratch = await mkdtemp(fileURLToPath(new URL('../dist/path with spaces ', import.meta.url)));
const override = join(scratch, 'preview.html');
const direct = new Client({ name: 'source-test', version: '1.0.0' });
try {
  await direct.connect(new StdioClientTransport({
    command: process.execPath, cwd: scratch,
    args: [fileURLToPath(new URL('../server.mjs', import.meta.url))],
    env: { AEGISJIT_MCP_APP_HTML: override },
  }));
  const launch = await direct.callTool({ name: 'open_aegisjit', arguments: {} });
  checkChain(launch.structuredContent.chain, 11);
  const preview = '<!doctype html><p>AegisJIT</p>';
  await writeFile(override, preview);
  assert.equal((await direct.readResource({ uri })).contents[0].text, preview);
  for (const size of [0, 10 * 1024 * 1024]) {
    await truncate(override, size);
    await assert.rejects(direct.readResource({ uri }), /10 MiB/);
  }
  console.log('PASS source entrypoint, HTML override and exclusive size limits');
} finally {
  await direct.close();
  await rm(scratch, { recursive: true, force: true });
}
