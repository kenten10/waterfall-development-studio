import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('HTTP配信は埋め込み・スクリプト・HTTPメソッドを制限する', async (t) => {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });
  const [output] = await Promise.race([
 once(child.stdout,'data'),
 once(child,'exit').then(([code])=>{throw Error('Server exited before listening: '+code);})
 ]);
  const port = String(output).match(/:(\d+)/)![1];
  const base = `http://127.0.0.1:${port}`;
  for (const path of ['/', '/index.html', '/app.mjs', '/core.mjs', '/style.css']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.match(response.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
    assert.match(response.headers.get('content-security-policy')!, /script-src 'self';/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    const body = await response.text();
    assert.ok(body.length);
    if (path === '/' || path === '/index.html') {
      assert.match(body, /<title>WD Studio<\/title>/);
      assert.match(body, /class="logo" aria-hidden="true">WDS<\/span>/);
    }
  }
  assert.equal(await (await fetch(base, { method: 'HEAD' })).text(), '');
  for (const path of ['/missing', '/LICENSE', '/.git/config', '/package.json']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  const response = await fetch(base, { method: 'POST', body: 'unexpected' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, HEAD');
});
