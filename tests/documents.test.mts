import test from 'node:test';
import assert from 'node:assert/strict';
import { template, validate, generateDocument, testSummary } from '../src/core.mjs';
test('旧版バックアップを移行し既存成果物を保持', () => {
  const p = template();
  delete (p as Partial<typeof p>).features;
  delete (p as Partial<typeof p>).testCases;
  delete (p as Partial<typeof p>).testPlan;
  const q = validate(p);
  assert.deepEqual(q.artifacts, p.artifacts);
  assert.deepEqual(q.features, []);
  assert.deepEqual(q.testCases, []);
});
test('機能一覧とテスト計画を登録データから生成', () => {
  const p = template('v', true);
  p.testPlan.environment = '検証環境';
  const plan = generateDocument(p, 'plan', '2026-12-09');
  assert.match(plan, /検証環境/);
  assert.match(plan, /TC-001/);
  assert.match(plan, /F-002/);
  assert.match(plan, /未設定（要確認）/);
  assert.match(generateDocument(p, 'features'), /在庫検索/);
});
test('未実施・実施不能を合格率の分母から除外', () => {
  const p = template('v', true);
  assert.equal(testSummary(p).passRate, null);
  Object.assign(p.testCases[0], { status: '合格', actual: '期待通り', executedOn: '2026-12-09' });
  Object.assign(p.testCases[1], { status: '実施不能', actual: '環境停止', executedOn: '2026-12-09' });
  validate(p);
  const s = testSummary(p);
  assert.equal(s.passRate, 100);
  assert.equal(s.executed, 1);
  assert.equal(s.counts['実施不能'], 1);
  assert.equal(s.coverage, 50);
  assert.match(generateDocument(p, 'results'), /未判定（責任者レビューが必要）/);
});
test('実績・日付の欠落および未登録の機能参照を拒否', () => {
  const p = template('v', true);
  p.testCases[0].status = '合格';
  assert.throws(() => validate(p));
  p.testCases[0].status = '未実施';
  p.testCases[0].featureId = 'missing';
  assert.throws(() => validate(p));
});
test('重複ID・管理番号を拒否', () => {
  const p = template('v', true);
  p.features[1].code = p.features[0].code;
  assert.throws(() => validate(p), /重複/);
});
test('Markdownの表区切り・改行・HTMLをエスケープ', () => {
  const p = template('v', true);
  p.features[0].name = 'A|B\n<script>';
  const md = generateDocument(p, 'features');
  assert.ok(md.includes('A\\|B<br>&lt;script&gt;'));
});
test('空プロジェクトの合格率・機能登録率は算出不可', () => {
  const p = template('blank');
  assert.equal(testSummary(p).coverage, null);
  assert.match(generateDocument(p, 'results'), /算出不可/);
  assert.throws(() => generateDocument(p, 'invalid'));
});
