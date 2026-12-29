import test from 'node:test';
import assert from 'node:assert/strict';
import {
  template,
  validate,
  recordDefs,
  reportDefs,
  generateDocument,
  referenceUsers,
  removeRecord,
  documentsForPhase,
} from '../src/core.mjs';
const add = (p: ReturnType<typeof template>, k: string, fields = {}) => {
  const d = recordDefs[k];
  const r = {
    id: k + String(p.records[k].length + 1),
    code: d.prefix + String(p.records[k].length + 1),
    name: k + ' sample',
    ...Object.fromEntries(d.fields.map(([f]) => [f, ''])),
    ...fields,
  };
  p.records[k].push(r);
  return r;
};
test('v0.1.2データから共通データへ移行・既存情報保持', () => {
  const p = template('v', true);
  delete (p as Partial<typeof p>).projectInfo;
  delete (p as Partial<typeof p>).records;
  const q = validate(p);
  assert.equal(q.projectInfo.purpose, '');
  assert.deepEqual(q.records.screens, []);
  assert.deepEqual(q.features, p.features);
  assert.deepEqual(q.artifacts, p.artifacts);
});
test('全31種類の文書を空およびサンプルから生成可能', () => {
  assert.equal(Object.keys(reportDefs).length, 31);
  for (const p of [template('blank'), template('v', true)])
    for (const [k, [name]] of Object.entries(reportDefs)) {
      const text = generateDocument(p, k, '2026-12-09');
      assert.ok(text.startsWith('# ' + name), k);
      assert.match(text, /下書き/);
      assert.ok(!text.includes('undefined'), k);
    }
});
test('同じ情報が複数文書に反映・更新', () => {
  const p = template('v', true);
  p.projectInfo.purpose = '在庫精度向上';
  const r = add(p, 'screens', { featureId: p.features[0].id, name: '商品登録画面' });
  add(p, 'apis', { featureId: p.features[0].id, name: '商品登録API', path: '/items' });
  validate(p);
  for (const k of ['project', 'requirements']) assert.match(generateDocument(p, k), /在庫精度向上/);
  for (const k of ['basic', 'screens', 'trace']) assert.match(generateDocument(p, k), /商品登録画面/);
  r.name = '商品編集画面';
  assert.match(generateDocument(p, 'basic'), /商品編集画面/);
  assert.match(generateDocument(p, 'trace'), /商品編集画面/);
});
test('参照先削除・不正な外部キーを拒否', () => {
  const p = template('v', true);
  const a = add(p, 'tables', { name: '商品' });
  const b = add(p, 'tables', { name: '在庫' });
  add(p, 'columns', { tableId: a.id, physical: 'id', type: 'integer' });
  add(p, 'relations', { from: a.id, to: b.id, cardinality: '1:0..多' });
  validate(p);
  assert.equal(referenceUsers(p, 'tables', a.id).length, 2);
  assert.throws(() => removeRecord(p, 'tables', a.id), /関連付け/);
  assert.throws(() => validate({ ...p, records: { ...p.records, tables: [b] } }), /参照先/);
});
test('画面遷移とER図は登録した関係のみを出力', () => {
  const p = template();
  const a = add(p, 'screens', { name: '検索' }),
    b = add(p, 'screens', { name: '登録' });
  add(p, 'transitions', { from: a.id, to: b.id, condition: 'クリック' });
  const t = add(p, 'tables', { name: 'products' }),
    u = add(p, 'tables', { name: 'stock' });
  add(p, 'relations', { from: t.id, to: u.id, cardinality: '1:0..多' });
  validate(p);
  assert.match(generateDocument(p, 'navigation'), /S1 -->\|"クリック"\| S2/);
  assert.match(generateDocument(p, 'er'), /T1 \|\|--o\{ T2/);
  assert.match(generateDocument(p, 'er'), /products/);
});
test('週次報告は期限と今後7日間を区別し過去実績を推測しない', () => {
  const p = template();
  Object.assign(p.tasks[0], { name: '遅延タスク', start: '2026-12-01', end: '2026-12-08' });
  Object.assign(p.tasks[1], { name: '直近予定', start: '2026-12-10', end: '2026-12-12' });
  Object.assign(p.tasks[2], { name: '遠い予定', start: '2026-12-20', end: '2026-12-21' });
  const md = generateDocument(p, 'weekly', '2026-12-09');
  assert.match(md, /遅延タスク/);
  assert.match(md, /直近予定/);
  assert.doesNotMatch(md, /遠い予定/);
  assert.match(md, /前週比は自動算出しません/);
});
test('工程順序変更・改名後も成果物定義を維持', () => {
  const p = template();
  const ph = p.phases.find((x) => x.id === 'p2');
  assert.ok(ph);
  ph.name = '外部仕様';
  p.phases.reverse();
  assert.ok(documentsForPhase(ph).includes('basic'));
  assert.ok(documentsForPhase(ph).includes('er'));
});
test('テストレベル別集計・非機能要件と登録済不具合の反映', () => {
  const p = template('v', true);
  p.testCases[0].level = '単体';
  add(p, 'nonfunctional', { name: '性能基準', target: '1秒以内' });
  add(p, 'defects', { name: '登録エラー', caseId: p.testCases[0].id });
  validate(p);
  assert.match(generateDocument(p, 'plan'), /性能基準/);
  assert.match(generateDocument(p, 'results'), /登録エラー/);
  const unit = generateDocument(p, 'unitResults');
  assert.match(unit, /TC-001/);
  assert.doesNotMatch(unit, /TC-002/);
  assert.match(unit, /登録エラー/);
});
test('不正な共通データや重複管理番号を拒否', () => {
  const p = template();
  add(p, 'screens', { code: 'DUP' });
  add(p, 'screens', { code: 'DUP' });
  assert.throws(() => validate(p), /重複/);
  p.records.screens.pop();
  p.projectInfo.releaseDate = '2026-02-30';
  assert.throws(() => validate(p), /不正/);
});

test('週次報告の終了予定は月末をまたいでも当日から7暦日だけ', () => {
  const p = template();
  Object.assign(p.tasks[0], { name: '当日締切', end: '2026-12-29' });
  Object.assign(p.tasks[1], { name: '七日目締切', end: '2027-01-04' });
  Object.assign(p.tasks[2], { name: '八日目締切', end: '2027-01-05' });
  const md = generateDocument(p, 'weekly', '2026-12-29');
  assert.match(md, /当日締切/);
  assert.match(md, /七日目締切/);
  assert.doesNotMatch(md, /八日目締切/);
});
