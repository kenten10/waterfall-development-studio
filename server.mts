import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/core.mjs', ['core.mjs', 'text/javascript; charset=utf-8']],
  ['/draft.mjs', ['draft.mjs', 'text/javascript; charset=utf-8']],
]);

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);

const handleShared =
  process.env.WORKBENCH_MODE === 'shared'
    ? await (await import('./backend/shared.mjs')).createSharedApp(process.env)
    : null;

const server = createServer({ requestTimeout: 10000, headersTimeout: 10000 }, async (req, res) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src " +
      (handleShared ? "'self'" : "'none'") +
      "; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cache-Control', 'no-cache');
  let url;
  try {
    if (!req.url.startsWith('/') || req.url.startsWith('//')) throw Error('Invalid request target');
    url = new URL(req.url, 'http://localhost');
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  if (handleShared && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/'))) {
    await handleShared(req, res, url);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method not allowed');
    return;
  }

  const entry = files.get(url.pathname);
  if (!entry) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const [filename, contentType] = entry;
  try {
    let content: Buffer | string = await readFile(new URL('./src/' + filename, import.meta.url));
    if (handleShared && filename === 'index.html') {
      content = content
        .toString('utf8')
        .replace(
          '<meta name="workbench-mode" content="local">',
          '<meta name="workbench-mode" content="shared">',
        );
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch {
    res.writeHead(500);
    res.end('Read failed');
  }
});
server.maxRequestsPerSocket = 100;
server.listen(port, host, () =>
  console.log(`Listening on ${host}:${(server.address() as import('node:net').AddressInfo).port}`),
);
