import { copyFile } from 'node:fs/promises';

for (const asset of ['src/index.html', 'src/style.css', 'backend/schema.sql', 'LICENSE']) {
  await copyFile(new URL('../' + asset, import.meta.url), new URL(asset, import.meta.url));
}
