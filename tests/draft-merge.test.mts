import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeDraftFields } from '../src/core.mjs';

const fields = (value: Record<string, unknown>) => new Map(Object.entries(value));

test('変更した側の値を引き継ぎ、両者で異なる値に変更した項目だけを比較する', () => {
  const base = fields({
    owner: 'A',
    name: '元の名称',
    notes: '元の本文',
    status: '未着手',
    url: 'https://example.test',
  });
  const mine = fields({ owner: 'A', name: '自分の名称', notes: '自分の本文', status: '完了', url: '' });
  const latest = fields({
    owner: 'B',
    name: '元の名称',
    notes: '最新版の本文',
    status: '完了',
    url: 'https://example.test',
  });
  const merged = mergeDraftFields(base, mine, latest);
  assert.deepEqual(Object.fromEntries(merged.values), {
    owner: 'B',
    name: '自分の名称',
    notes: '最新版の本文',
    status: '完了',
    url: '',
  });
  assert.deepEqual([...merged.conflicts], ['notes']);
});

test('複数選択の選択順だけが変わった場合は値の変更に数えない', () => {
  const merged = mergeDraftFields(
    fields({ depends: ['a', 'b'], related: ['x'] }),
    fields({ depends: ['b', 'a'], related: [] }),
    fields({ depends: ['b'], related: ['y'] }),
  );
  assert.deepEqual(merged.values.get('depends'), ['b']);
  assert.deepEqual([...merged.conflicts], ['related']);
});

test('最新版に対応する入力欄がなくなった場合は下書きを比較に残す', () => {
  const merged = mergeDraftFields(fields({ note: '元' }), fields({ note: '手元の値' }), new Map());
  assert.deepEqual([...merged.conflicts], ['note']);
  assert.ok(!merged.values.has('note'));
});

test('未選択の比較は再読み込み後も残り、使用を選んだ値が更新された場合は再確認する', () => {
  const base = fields({ name: '旧最新版の名称', notes: '旧最新版の本文', owner: 'A' });
  const draft = fields({ name: '旧最新版の名称', notes: '自分の本文', owner: 'B' });
  const latest = fields({ name: '新しい名称', notes: '旧最新版の本文', owner: 'A' });
  const merged = mergeDraftFields(
    base,
    draft,
    latest,
    new Map([['notes', {}]]),
    new Map([['name', 'latest']]),
  );
  assert.equal(merged.values.get('owner'), 'B');
  assert.deepEqual([...merged.conflicts], ['name', 'notes']);
});
