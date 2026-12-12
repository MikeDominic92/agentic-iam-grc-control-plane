import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { builtinModules } from 'node:module';

const result = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: ['server.mjs'],
  outfile: 'dist/server.bundle.mjs',
  bundle: true,
  minifySyntax: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  define: { AEGISJIT_BUNDLED: 'true' },
  // CommonJS dependencies of the SDK can still require Node built-ins in ESM.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  metafile: true,
});
for (const output of Object.values(result.metafile.outputs)) {
  for (const { path } of output.imports) {
    if (!builtinModules.includes(path.replace(/^node:/, ''))) throw new Error(`Unbundled dependency: ${path}`);
  }
}
