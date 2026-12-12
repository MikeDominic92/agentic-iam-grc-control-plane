import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

// Direct source execution resolves extensionless TS imports in memory. esbuild
// removes this development branch and includes the same module in the plugin.
async function loadSource() {
  const { build } = await import('esbuild');
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./src/workspace.ts', import.meta.url))],
    bundle: true, write: false, platform: 'node', format: 'esm',
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const engine = typeof AEGISJIT_BUNDLED !== 'undefined' ? await import('./src/workspace.ts') : await loadSource();
const server = new McpServer({ name: 'aegisjit', version: '1.0.0' });
const resourceUri = 'ui://aegisjit/app.html';
const resource = { mimeType: 'text/html;profile=mcp-app', _meta: { ui: { prefersBorder: false } } };
const maxHtml = 10 * 1024 * 1024;

async function readHtml() {
  let path = process.env.AEGISJIT_MCP_APP_HTML ?? new URL('app.html', import.meta.url);
  if (!process.env.AEGISJIT_MCP_APP_HTML && typeof AEGISJIT_BUNDLED === 'undefined') {
    try { await stat(path); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      path = new URL('dist/app.html', import.meta.url);
    }
  }
  const { size } = await stat(path);
  if (!size || size >= maxHtml) throw new Error('App HTML must be non-empty and smaller than 10 MiB.');
  const text = await readFile(path, 'utf8');
  if (!text.trim() || Buffer.byteLength(text) >= maxHtml) throw new Error('Invalid app HTML size.');
  return text;
}

server.registerResource('AegisJIT', resourceUri, resource, async () => ({
  contents: [{ uri: resourceUri, ...resource, text: await readHtml() }],
}));

const ui = { resourceUri };
const appOnly = { ui: { visibility: ['app'] } };
const profile = z.enum(engine.PROFILES.map(p => p.id));
const principal_id = z.string().min(1).max(80).optional();
const policy = {
  mode: z.enum(['iam', 'cedar']).optional(),
  policy_text: z.string().max(50_000).optional(),
  action: z.string().max(512).optional(),
  resource: z.string().max(2048).optional(),
  duration_hours: z.number().optional(),
  approver_id: z.string().max(128).optional(),
  principal_status: z.enum(['active', 'suspended', 'terminated']).optional(),
};

function response(structuredContent, text) {
  return { structuredContent, content: [{ type: 'text', text }] };
}

function open(args) {
  const state = engine.openWorkspace(args);
  if (Buffer.byteLength(JSON.stringify(state)) >= 1024 * 1024) throw new Error('Workspace exceeds 1 MiB.');
  const { evaluation, chain, jit_requests } = state;
  const pending = jit_requests.filter(r => r.status === 'pending').length;
  return response(state, `${state.principal_id} · ${evaluation.verdict} ${evaluation.rule ?? ''}. ${pending} requests pending. ${chain.count} SHA-256 links ${chain.valid ? 'verified' : 'invalid'}.`);
}

server.registerTool('open_aegisjit', {
  description: 'Open the synthetic AegisJIT workspace with policy, blast radius, JIT queue and receipt chain.',
  inputSchema: { profile: profile.optional(), view: z.enum(engine.views).optional(), principal_id },
  _meta: {
    ui,
    'com.google.antigravity/ui': {
      entrypoints: [
        { type: 'aux_pane', title: 'AegisJIT', hideFloatingComposer: true },
        { type: 'global', title: 'AegisJIT' },
      ],
    },
  },
}, open);

function evaluate(args) {
  const result = engine.evaluate(args);
  return response(result, [result.verdict, result.rule, result.headline.slice(0, 360)].filter(Boolean).join(' · '));
}

server.registerTool('evaluate_policy', {
  description: 'Evaluate IAM JSON or Cedar under SOD-001 through SOD-006. Defaults to the provisioning agent wildcard.',
  inputSchema: policy, _meta: { ui },
}, evaluate);

server.registerTool('inspect_blast_radius', {
  description: 'Compare standing access and one hour of scoped access for a synthetic principal.',
  inputSchema: {
    principal_id, simulate_1h: z.boolean().optional(),
    hop_depth: z.union([z.literal(1), z.literal(2)]).optional(), profile: profile.optional(),
  },
  _meta: { ui },
}, args => {
  const result = engine.inspect(args);
  return response(result, `${result.principal_id} · ${result.simulation.plainSummary}`);
});

server.registerTool('app_evaluate_workbench', {
  description: 'Evaluate the current editor and request, including statement provenance and the proposed scope.',
  inputSchema: { ...policy, principal_id, scenario: z.enum(engine.scenarios.map(p => p.id)).optional() },
  _meta: appOnly,
}, evaluate);

server.registerTool('app_decide_jit', {
  description: 'Record a named human peer decision in the synthetic queue and append a SHA-256 receipt.',
  inputSchema: {
    request_id: z.string().min(1).max(80), decision: z.enum(['approve', 'deny']),
    approver: z.string().trim().min(1).max(128),
    approved_hours: z.number().int().min(1).max(engine.MAX_JIT_HOURS).optional(),
    profile_id: profile.optional(),
  },
  _meta: appOnly,
}, args => {
  const result = engine.decide(args);
  return response(result, `${result.request.id} ${result.status} by ${result.request.decided_by}. Receipt #${result.receipt.seq}.`);
});

server.registerTool('app_verify_chain', {
  description: 'Recompute SHA-256 links starting at the 64-zero genesis hash.',
  inputSchema: {}, _meta: appOnly,
}, () => {
  const chain = engine.verify();
  return response(chain, `${chain.count} links ${chain.valid ? 'verified' : 'invalid'}. Head ${chain.head_hash}.`);
});

server.registerTool('app_switch_profile', {
  description: 'Load a synthetic profile while preserving session decisions and receipts.',
  inputSchema: { profile }, _meta: appOnly,
}, open);

await server.connect(new StdioServerTransport());
