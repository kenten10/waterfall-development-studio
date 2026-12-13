import { readFile, writeFile, mkdir } from 'node:fs/promises';
const read = (n: string) => readFile(new URL('./src/' + n, import.meta.url), 'utf8');
let html = await read('index.html'),
  css = await read('style.css'),
  app = (await read('browser.mjs')).replace(/<\/script/gi, '<\\/script');
html = html
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`)
  .replace(
    '<script type="module" src="app.mjs"></script>',
    () => `<script type="module">\n${app}\n</script>`,
  );
const license = await readFile(new URL('./LICENSE', import.meta.url), 'utf8');
html = html.replace('<!doctype html>', () => `<!doctype html>\n<!--\n${license}\n-->`);
await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await writeFile(new URL('../dist/index.html', import.meta.url), html);
console.log('dist/index.html');
