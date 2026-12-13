import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { template, validate } from '../src/core.mjs';

const app = await readFile(new URL('../src/app.mjs', import.meta.url), 'utf8');
const saveFunction = app.slice(app.indexOf('async function save('), app.indexOf('function go('));

function tab(
  project: ReturnType<typeof template>,
  snapshot: string | null,
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  navigator = {},
) {
  const context = {
    p: project,
    savedData: snapshot,
    loadError: '',
    key: 'test',
    validate,
    busy: false,
    localStorage: storage,
    navigator,
    $: () => ({}),
    render() {},
  };
  runInNewContext(saveFunction, context);
  return context as typeof context & {
    save(project: ReturnType<typeof template>, recover?: boolean): Promise<void>;
  };
}

test('保存失敗では現在のプロジェクトを維持し、明示的な復元で読み込みエラーを解除する', async () => {
  const original = template();
  let stored = '破損JSON';
  const storage = {
    getItem: () => stored,
    setItem() {
      throw Error('quota');
    },
  };
  const context = tab(original, stored, storage);
  await assert.rejects(context.save({ ...original, name: '更新' }), /保存できません/);
  assert.strictEqual(context.p, original);
  context.localStorage.setItem = (key, value) => {
    stored = value;
  };
  context.loadError = '破損';
  await assert.rejects(context.save(original), /読み込みに失敗/);
  assert.equal(stored, '破損JSON');
  await context.save({ ...original, name: '復元' }, true);
  assert.equal(JSON.parse(stored!).name, '復元');
  assert.equal(context.loadError, '');
});

test('別タブの保存済み変更を古いタブから上書きできない', async () => {
  const original = template();
  let stored: string | null = null;
  const storage = {
    getItem: () => stored,
    setItem: (_: string, value: string) => {
      stored = value;
    },
  };
  const first = tab(original, stored, storage);
  const second = tab(original, stored, storage);
  await first.save({ ...original, name: '一つ目' });
  await assert.rejects(second.save({ ...original, name: '二つ目' }), /別のタブ/);
  await assert.rejects(second.save({ ...original, name: '復元' }, true), /別のタブ/);
  assert.equal(JSON.parse(stored!).name, '一つ目');
  assert.strictEqual(second.p, original);
  const reopened = tab(JSON.parse(stored!), stored, storage);
  await reopened.save({ ...reopened.p, name: '開き直して保存' });
  assert.equal(JSON.parse(stored!).name, '開き直して保存');
});

test('Web Locks対応時は同時に保存しても確定する書き込みは一件', async () => {
  const original = template();
  let stored = JSON.stringify(original);
  const storage = {
    getItem: () => stored,
    setItem: (_: string, value: string) => {
      stored = value;
    },
  };
  let resolve!: () => void;
  let pending = new Promise<void>((release) => {
    resolve = release;
  });
  let requests = 0;
  const navigator = {
    locks: {
      request(name: string, write: () => Promise<void>) {
        assert.equal(name, 'test');
        requests++;
        const operation = pending.then(write);
        pending = operation.catch(() => {});
        return operation;
      },
    },
  };
  const first = tab(original, stored, storage, navigator);
  const second = tab(original, stored, storage, navigator);
  const resultsPromise = Promise.allSettled([
    first.save({ ...original, name: '先行保存' }),
    second.save({ ...original, name: '競合した保存' }),
  ]);
  assert.equal(requests, 2);
  assert.equal(JSON.parse(stored!).name, original.name);
  resolve();
  const results = await resultsPromise;
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason?.message, /別のタブ/);
  assert.equal(JSON.parse(stored!).name, '先行保存');
});
