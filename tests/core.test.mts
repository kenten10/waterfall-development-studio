import test from 'node:test';
import assert from 'node:assert/strict';
import {
  template,
  validate,
  moveItem,
  moveItemBefore,
  cycle,
  removePhase,
  removeTask,
  removeArtifact,
  phaseState,
  phaseFlow,
  progress,
  safeUrl,
  warnings,
  dateOffset,
} from '../src/core.mjs';
import { copyProcessPhases, projectFromProcess } from '../src/core.mjs';

test('工程テンプレート未選択では空で開始し、保存済み工程は順序と関係をコピーする', () => {
  const empty = validate(projectFromProcess('空のプロジェクト', null));
  assert.deepEqual(empty.phases, []);
  assert.deepEqual(empty.tasks, []);
  assert.deepEqual(empty.artifacts, []);
  assert.equal(validate(projectFromProcess('標準', 'linear')).phases.length, 11);

  const source = template('v', true);
  const reversed = source.phases.reverse();
  Object.assign(reversed[0], { projectOnly: '保存対象外' });
  const phases = copyProcessPhases(reversed);
  const created = validate(projectFromProcess('テンプレートから作成', phases));
  assert.deepEqual(created.phases, phases);
  assert.deepEqual(
    created.phases.map((phase) => phase.id),
    reversed.map((phase) => phase.id),
  );
  assert.equal(Object.hasOwn(created.phases[0], 'projectOnly'), false);
  assert.equal(created.phases.find((phase) => phase.id === 'p7')!.verifies[0], 'p2');
  assert.deepEqual(created.tasks, []);
  assert.deepEqual(created.artifacts, []);
  assert.deepEqual(created.features, []);
  created.phases[0].depends.pop();
  assert.equal(phases[0].depends.length, 1);
});
test('長い依存チェーンをスタックオーバーフローなしで検証する', () => {
  const chain = Array.from({ length: 20000 }, (_, i) => ({
    id: String(i),
    depends: i ? [String(i - 1)] : [],
  })).reverse();
  assert.equal(cycle(chain), false);
  chain.at(-1)!.depends = [chain[0].id];
  assert.equal(cycle(chain), true);
});
test('過大なインポートを重い検証の前に拒否する', () => {
  const p = template();
  p.tasks = Array.from({ length: 10001 }, (_, i) => ({ ...p.tasks[0], id: `task-${i}` }));
  assert.throws(() => validate(p), /10000件/);
});
test('全テンプレートが妥当でV字モデルは4組の検証関係を持つ', () => {
  for (const type of ['v', 'linear', 'blank']) validate(template(type));
  const p = template('v');
  assert.equal(p.phases.flatMap((x) => x.verifies).length, 4);
  assert.deepEqual(p.phases.find((x) => x.id === 'p4')!.depends, ['p1']);
  assert.deepEqual(p.phases.find((x) => x.id === 'p5')!.depends, ['p3']);
});
test('表示順変更は依存関係を破壊しない', () => {
  const p = template();
  const after = moveItem(p.phases, 'p1', 1);
  assert.equal(after[2].id, 'p1');
  assert.deepEqual(after[2].depends, ['p0']);
  validate({ ...p, phases: after });
});
test('循環依存を拒否し検証関係は実行依存と独立', () => {
  const p = template();
  p.phases[0].depends = ['p1'];
  assert.throws(() => validate(p), /循環/);
  assert.equal(cycle([{ id: 'a', depends: [] }]), false);
});
test('タスク依存の循環も拒否', () => {
  const p = template();
  p.tasks[0].depends = [p.tasks[1].id];
  p.tasks[1].depends = [p.tasks[0].id];
  assert.throws(() => validate(p), /循環/);
});
test('工程削除は参照と関連データを整理', () => {
  const p = template();
  p.artifacts[1].related = [p.artifacts[0].id];
  p.tasks[1].depends = [p.tasks[0].id];
  const q = removePhase(p, 'p0');
  validate(q);
  assert.equal(q.phases.length, p.phases.length - 1);
  assert.deepEqual(q.tasks[0].depends, []);
  assert.deepEqual(q.artifacts[0].related, []);
  assert.deepEqual(q.phases[0].depends, []);
});
test('タスク削除時は成果物を残し参照を解除', () => {
  const p = template();
  const q = removeTask(p, p.tasks[0].id);
  validate(q);
  assert.equal(q.artifacts.length, p.artifacts.length);
  assert.equal(q.artifacts[0].taskId, '');
});
test('成果物削除で関係を整理', () => {
  const p = template();
  p.artifacts[1].related = [p.artifacts[0].id];
  const q = removeArtifact(p, p.artifacts[0].id);
  validate(q);
  assert.deepEqual(q.artifacts[0].related, []);
});
test('不正な日付と開始終了の逆転を拒否', () => {
  const p = template();
  p.tasks[0].start = '2026-02-30';
  assert.throws(() => validate(p));
  p.tasks[0].start = '2026-12-10';
  p.tasks[0].end = '2026-12-01';
  assert.throws(() => validate(p));
});
test('外部リンクはHTTP(S)に限定', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('https://example.org/'), 'https://example.org/');
  const p = template();
  p.artifacts[0].url = 'data:text/html,hello';
  assert.throws(() => validate(p));
});
test('進捗と工程完了は成果物承認を区別', () => {
  const p = template();
  p.tasks[0].status = '完了';
  assert.equal(progress(p), 8);
  assert.equal(phaseState(p, 'p0'), '進行中');
  p.artifacts[0].status = '承認済';
  assert.equal(phaseState(p, 'p0'), '完了');
});
test('期限超過と依存関係を検出', () => {
  const p = template();
  p.tasks[1].status = '進行中';
  p.tasks[1].end = dateOffset(-1);
  p.tasks[1].depends = [p.tasks[0].id];
  const ws = warnings(p);
  assert.ok(ws.some((x) => x.includes('期限超過')));
  assert.ok(ws.some((x) => x.includes('先行タスク未完了')));
  assert.ok(ws.some((x) => x.includes('先行工程未完了')));
});
test('JSONラウンドトリップと破損データの拒否', () => {
  const p = template('v', true);
  assert.deepEqual(validate(JSON.parse(JSON.stringify(p))), p);
  assert.throws(() => validate({ ...p, version: 99 }));
  assert.throws(() => validate({ ...p, tasks: [...p.tasks, p.tasks[0]] }));
});
test('現在工程・並行着手可能・次工程を区別', () => {
  const p = template('v', true),
    f = phaseFlow(p);
  assert.deepEqual(
    f.current.map((r) => r.id),
    ['p2'],
  );
  assert.deepEqual(
    f.ready.map((r) => r.id),
    ['p4'],
  );
  assert.deepEqual(
    f.next.map((r) => r.id),
    ['p3'],
  );
  assert.equal(f.rows.find((r) => r.id === 'p5')!.role, 'waiting');
});
test('並べ替えと実行依存は独立', () => {
  const p = template('v', true);
  p.phases.reverse();
  const f = phaseFlow(p);
  assert.equal(f.current[0].id, 'p2');
  assert.equal(f.next[0].id, 'p3');
});
test('未着手プロジェクト、完了後、複数進行中', () => {
  const p = template('v');
  assert.deepEqual(
    phaseFlow(p).ready.map((r) => r.id),
    ['p0'],
  );
  assert.deepEqual(
    phaseFlow(p).next.map((r) => r.id),
    ['p1'],
  );
  for (const t of p.tasks) t.status = '完了';
  for (const a of p.artifacts) a.status = '承認済';
  assert.ok(phaseFlow(p).rows.every((r) => r.role === 'done'));
  const q = template('v', true);
  q.tasks.find((t) => t.phaseId === 'p4')!.status = '進行中';
  assert.deepEqual(
    phaseFlow(q).current.map((r) => r.id),
    ['p2', 'p4'],
  );
  assert.deepEqual(phaseFlow(template('blank')).rows, []);
});

test('工程を離れた位置へ挿入しても中間の順序と依存・検証関係を保つ', () => {
  const project = template('v', true);
  const phases = project.phases;
  const moved = moveItemBefore(phases, 'p1', 'p5');
  assert.deepEqual(
    moved.slice(0, 6).map((phase) => phase.id),
    ['p0', 'p2', 'p3', 'p4', 'p1', 'p5'],
  );
  assert.strictEqual(moved[4], phases[1]);
  const first = moveItemBefore(moved, 'p6', 'p0');
  assert.strictEqual(first[0], phases[6]);
  const last = moveItemBefore(first, 'p6');
  assert.strictEqual(last.at(-1), phases[6]);
  assert.equal(phases[0].id, 'p0');
  assert.deepEqual(
    phaseFlow(validate({ ...project, phases: last })).next.map((row) => row.id),
    ['p3'],
  );
});

test('同じ位置または無効な移動先へのドロップは工程一覧を変更しない', () => {
  const { phases } = template('v');
  assert.strictEqual(moveItemBefore(phases, 'p1', 'p1'), phases);
  assert.strictEqual(moveItemBefore(phases, 'p1', 'p2'), phases);
  assert.strictEqual(moveItemBefore(phases, phases.at(-1)!.id), phases);
  assert.strictEqual(moveItemBefore(phases, 'p1', 'missing'), phases);
  assert.strictEqual(moveItemBefore(phases, 'missing', 'p1'), phases);
});
