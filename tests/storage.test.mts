import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { maxProjectJsonBytes, template, validate } from '../src/core.mjs';

const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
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

// Exercise the UI handlers with an isolated file input and storage, without a browser profile.
function recoveryTab(initial: string | null, failFirstRead = false) {
  let change!: (event: unknown) => Promise<void>;
  const input = {
    value: '',
    files: [] as File[],
    addEventListener(_: string, handler: typeof change) {
      change = handler;
    },
  };
  const state = {
    stored: initial,
    failWrite: false,
    failRead: false,
    confirmations: 0,
    confirm: () => true,
    downloads: [] as string[],
    alerts: [] as string[],
  };
  const context = {
    key: 'test',
    sharedMode: false,
    busy: false,
    submitting: false,
    template,
    validate,
    maxProjectJsonBytes,
    navigator: {},
    localStorage: {
      getItem() {
        if (failFirstRead || state.failRead) {
          failFirstRead = false;
          throw Error('unavailable');
        }
        return state.stored;
      },
      setItem(_: string, value: string) {
        if (state.failWrite) throw Error('quota');
        state.stored = value;
      },
    },
    $: (selector: string) => (selector === '#importFile' ? input : {}),
    confirm() {
      state.confirmations++;
      return state.confirm();
    },
    download: (_: string, data: string) => state.downloads.push(data),
    filename: String,
    alert: (message: string) => state.alerts.push(message),
    asError: (error: unknown) => error,
    go() {},
    render() {},
  };
  function section(start: string, end: string) {
    const from = app.indexOf(start);
    const to = app.indexOf(end, from);
    assert.ok(from >= 0 && to > from, start);
    return app.slice(from, to);
  }
  const dispatch = runInNewContext(
    [
      section('let p,', 'let page ='),
      section('function recoverySnapshot(', 'function go('),
      section('async function persist(', 'async function showWorkspace('),
      section("$('#importFile').addEventListener", 'for (const button of'),
      section('async function dispatchAction(', 'async function handleWorkspaceAction('),
      'dispatchAction',
    ].join('\n'),
    context,
  ) as (action: string) => Promise<void>;
  return {
    state,
    dispatch,
    async restore(text = JSON.stringify({ ...template(), name: '復元済み' })) {
      input.files = [new File([text], 'project.json')];
      await change({ target: input });
    },
  };
}

test('破損時の通常出力を止め、原本だけをそのまま退避し、復元後は通常出力に戻る', async () => {
  const raw = ' 破損\n';
  const { state, dispatch, restore } = recoveryTab(raw);
  await dispatch('export');
  assert.equal(state.downloads.length, 0);
  assert.match(state.alerts[0], /通常のJSON出力/);
  await dispatch('rescue-original');
  assert.deepEqual(state.downloads, [raw]);
  await restore();
  await dispatch('export');
  assert.equal(JSON.parse(state.downloads[1]).name, '復元済み');
});

test('初回取得失敗後に保存先を読み直し、空でも既存データありでも復元できる', async () => {
  for (const initial of [null, '既存']) {
    const { state, restore } = recoveryTab(initial, true);
    await restore();
    assert.equal(state.confirmations, 1);
    assert.equal(JSON.parse(state.stored!).name, '復元済み');
  }
});

test('初回取得失敗後の確認中に別タブが保存した内容を上書きしない', async () => {
  const { state, restore } = recoveryTab('原本', true);
  state.confirm = () => {
    state.stored = '別タブ';
    return true;
  };
  await restore();
  assert.equal(state.stored, '別タブ');
  assert.match(state.alerts[0], /別のタブ/);
});

test('不正な入力、取消、保存失敗でも原本を維持し、再試行できる', async () => {
  const { state, restore, dispatch } = recoveryTab('原本');
  await restore('invalid');
  assert.equal(state.confirmations, 0);
  state.confirm = () => false;
  await restore();
  assert.equal(state.stored, '原本');
  state.confirm = () => true;
  state.failWrite = true;
  await restore();
  assert.match(state.alerts.at(-1)!, /保存できません/);
  assert.equal(state.stored, '原本');
  await dispatch('rescue-original');
  assert.deepEqual(state.downloads, ['原本']);
  state.failWrite = false;
  await restore();
  assert.equal(JSON.parse(state.stored!).name, '復元済み');
});

test('再取得も失敗した場合は確認や書き込みを行わず、取得可能になってから退避する', async () => {
  const { state, restore, dispatch } = recoveryTab('原本', true);
  state.failRead = true;
  await restore();
  assert.equal(state.confirmations, 0);
  assert.equal(state.stored, '原本');
  assert.match(state.alerts[0], /取得できません/);
  state.failRead = false;
  await dispatch('rescue-original');
  assert.deepEqual(state.downloads, ['原本']);
});
