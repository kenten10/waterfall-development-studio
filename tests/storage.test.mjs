import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { template, validate } from '../src/core.mjs';

const app = await readFile(new URL('../src/app.mjs', import.meta.url), 'utf8');
const saveFunction = app.slice(app.indexOf('function save('), app.indexOf('function go('));

test('保存失敗では現在のプロジェクトを維持し、明示的な復元で読み込みエラーを解除する', () => {
 const original = template();
 let stored;
 const context = {
  p: original, loadError: '', key: 'test', validate,
  $: () => ({}), render() {},
  localStorage: {setItem() {throw Error('quota');}},
 };
 runInNewContext(saveFunction, context);
 assert.throws(() => context.save({...original, name: '更新'}), /保存できません/);
 assert.strictEqual(context.p, original);
 context.localStorage.setItem = (key, value) => {stored = value;};
 context.loadError = '破損';
 assert.throws(() => context.save(original), /読み込みに失敗/);
 assert.equal(stored, undefined);
 context.save({...original, name: '復元'}, true);
 assert.equal(JSON.parse(stored).name, '復元');
 assert.equal(context.loadError, '');
});
