import { copyFile } from 'node:fs/promises';

for (const asset of ['src/index.html', 'src/style.css', 'backend/schema.sql', 'LICENSE']) {
  await copyFile(new URL('../' + asset, import.meta.url), new URL(asset, import.meta.url));
}

import { build } from 'esbuild';
await build({
  entryPoints: ['out/src/app.mjs'],
  outfile: 'out/src/browser.mjs',
  bundle: true,
  format: 'esm',
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'inline',
  minify: true,
});
