export const projectWriters = ['owner', 'admin', 'editor'];
export function canWriteProject(role?: string) {
  return projectWriters.includes(role ?? '');
}
export const VERSION = 1;
export const maxProjectJsonBytes = 24 * 1024 * 1024;
export const builtInProcessTemplates = [
  ['v', 'V字モデル'],
  ['linear', '標準ウォーターフォール'],
];
export const maxProcessTemplateName = 120;

export function processTemplateName(value: unknown) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > maxProcessTemplateName)
    throw Error('テンプレート名を1〜120文字で入力してください。');
  return name;
}

export function copyProcessPhases(phases: Phase[]) {
  return phases.map(({ id, name, why, how, artifact, outline, check, depends, verifies }) => ({
    id,
    name,
    why,
    how,
    artifact,
    outline,
    check,
    depends: [...depends],
    verifies: [...verifies],
  }));
}

export function projectFromProcess(name: string, process: string | Phase[] | null) {
  const project = template(typeof process === 'string' ? process : 'blank');
  if (Array.isArray(process)) project.phases = copyProcessPhases(process);
  return { ...project, name };
}

export function mergeDraftFields(
  base: ReadonlyMap<string, unknown>,
  draft: ReadonlyMap<string, unknown>,
  latest: ReadonlyMap<string, unknown>,
  pending = new Map(),
  decisions = new Map(),
) {
  const equal = (left: unknown, right: unknown) => {
    if (!Array.isArray(left) || !Array.isArray(right)) return left === right;
    if (left.length !== right.length) return false;
    const values = new Set(right);
    return left.every((value) => values.has(value));
  };
  const values = new Map(latest);
  const conflicts = new Set<string>();
  for (const [name, value] of draft) {
    if (equal(value, latest.get(name))) continue;
    if (pending.has(name) || (decisions.has(name) && !equal(base.get(name), latest.get(name)))) {
      conflicts.add(name);
      continue;
    }
    if (equal(value, base.get(name))) continue;
    if (!latest.has(name) || !equal(base.get(name), latest.get(name))) conflicts.add(name);
    else values.set(name, value);
  }
  return { values, conflicts };
}
export const uid = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const statuses = ['未着手', '進行中', 'レビュー待ち', '完了'];
export const artifactStatuses = ['下書き', 'レビュー待ち', '承認済'];
const guides = [
  [
    '企画・要求整理',
    '解決したい課題とプロジェクトの目的を明確にする。',
    '関係者を特定し、現状の課題、目的、対象範囲、成功条件を整理する。',
    'プロジェクト計画書',
    '目的／対象範囲／関係者／制約／成功条件',
    '目的・対象範囲・制約が関係者間で合意されている。',
  ],
  [
    '要件定義',
    '利用者の要求を検証可能な要件へ落とし込む。',
    '業務フロー、機能要件、非機能要件、受入条件を整理し、要求との対応を確認する。',
    '要件定義書',
    '背景／業務フロー／機能要件／非機能要件／受入条件',
    '要件が識別可能で、検証条件が明確である。',
  ],
  [
    '基本設計',
    '要件を実現するシステムの外部仕様と構成を決める。',
    '画面一覧、画面遷移、データモデル、外部連携、権限を設計する。',
    '基本設計書',
    '構成図／画面一覧／データモデル／外部連携／認可',
    '要件との対応、例外系、セキュリティが確認されている。',
  ],
  [
    '詳細設計',
    '実装可能な粒度まで設計を具体化する。',
    'API、テーブル、処理フロー、トランザクション、エラー処理を定義する。',
    '詳細設計書',
    'API仕様／テーブル定義／処理フロー／エラー処理',
    '実装者が仕様を判断でき、単体テスト条件が明確である。',
  ],
  [
    'テスト設計',
    '実装前から検証方法を計画する。',
    '各要件・設計に対応する正常系、異常系、境界値、テストデータを整理する。',
    'テスト計画書',
    '対象／テストレベル／ケース／データ／終了条件',
    '要件・設計との対応および終了条件が確認されている。',
  ],
  [
    '実装',
    '設計に従いコードを実装する。',
    '実装、コードレビュー、静的解析、単体テストの準備を行う。',
    '実装記録',
    'リポジトリ／変更内容／レビュー／検証結果',
    'コードレビューと必要な検証が完了している。',
  ],
  [
    '単体テスト',
    '個々の処理が詳細設計を満たすことを確認する。',
    'テストケースを実行し、期待値・実績・不具合を記録する。',
    '単体テスト結果',
    'ケースID／期待値／実績／判定／不具合',
    '必須ケースが合格し、残存不具合が評価されている。',
  ],
  [
    '結合テスト',
    '構成要素間の連携を確認する。',
    'API、データ連携、認可、障害時の振る舞いを確認する。',
    '結合テスト結果',
    'ケースID／連携対象／期待値／実績／判定',
    '主要連携と異常系の検証が完了している。',
  ],
  [
    'システムテスト',
    'システム全体が要件を満たすことを確認する。',
    '業務シナリオ、性能、セキュリティ、運用条件を検証する。',
    'システムテスト結果',
    '要件ID／シナリオ／期待値／実績／判定',
    '要件との対応と終了条件を確認している。',
  ],
  [
    '受入テスト',
    '利用者の目的を満たすことを確認する。',
    '利用者と受入条件を確認し、合否・残課題を記録する。',
    '受入結果',
    '受入条件／実施者／結果／残課題／承認',
    '受入条件の合否と残課題の扱いが合意されている。',
  ],
  [
    'リリース',
    '安全に本番環境へ移行する。',
    '移行、バックアップ、切戻し、動作確認、連絡体制を準備する。',
    'リリース手順書',
    '手順／担当／バックアップ／切戻し／確認',
    '切戻し条件と実施責任が明確である。',
  ],
  [
    '運用・保守',
    '安定運用と継続改善を可能にする。',
    '監視、障害対応、問い合わせ、バックアップ、保守体制を整える。',
    '運用手順書',
    '監視／障害対応／連絡先／復旧／保守',
    '運用担当へ必要な情報が引き継がれている。',
  ],
];
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function dateOffset(n: number, base = new Date()) {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return iso(d);
}
export interface Phase {
  id: string;
  name: string;
  why: string;
  how: string;
  artifact: string;
  outline: string;
  check: string;
  depends: string[];
  verifies: string[];
}
export type Project = ReturnType<typeof template>;
export function template(type = 'v', demo = false) {
  const defs: Phase[] = guides.map((g, i) => ({
    id: `p${i}`,
    name: g[0],
    why: g[1],
    how: g[2],
    artifact: g[3],
    outline: g[4],
    check: g[5],
    depends: i ? [`p${i - 1}`] : [],
    verifies: [],
  }));
  defs[5].depends = ['p3'];
  defs[4].depends = ['p1'];
  defs[6].depends = ['p4', 'p5'];
  for (const [a, b] of [
    [6, 3],
    [7, 2],
    [8, 1],
    [9, 0],
  ])
    defs[a].verifies = [`p${b}`];
  let phases = type === 'blank' ? [] : defs;
  if (type === 'linear') {
    phases = defs
      .filter((p) => p.id !== 'p4')
      .map((p, i, arr) => ({ ...p, depends: i ? [arr[i - 1].id] : [], verifies: p.verifies }));
  }
  const tasks = phases.map((p, i) => ({
    id: uid(),
    phaseId: p.id,
    name: `${p.artifact}を作成する`,
    owner: demo ? ['佐藤', '田中', '山田'][i % 3] : '',
    status: demo && i < 2 ? '完了' : demo && i === 2 ? '進行中' : '未着手',
    start: demo ? dateOffset(i * 4 - 8) : '',
    end: demo ? dateOffset(i * 4 - 5) : '',
    notes: '',
    depends: [] as string[],
  }));
  const artifacts = phases.map((p, i) => ({
    id: uid(),
    phaseId: p.id,
    taskId: tasks[i].id,
    name: p.artifact,
    status: demo && i < 2 ? '承認済' : '下書き',
    body: `# ${p.artifact}\n\n${p.outline
      .split('／')
      .map((s) => `## ${s}\n\n`)
      .join('\n')}`,
    provider: 'local',
    url: '',
    related: [] as string[],
  }));
  const features = demo
    ? [
        {
          id: 'demo-f1',
          code: 'F-001',
          name: '在庫登録',
          actor: '倉庫担当者',
          description: '商品と数量を登録する',
          acceptance: '正の整数の数量を登録できる',
          priority: '高',
        },
        {
          id: 'demo-f2',
          code: 'F-002',
          name: '在庫検索',
          actor: '倉庫担当者',
          description: '商品名で在庫を検索する',
          acceptance: '一致する商品と数量が表示される',
          priority: '中',
        },
      ]
    : [];
  const testCases = demo
    ? [
        {
          id: 'demo-t1',
          code: 'TC-001',
          featureId: 'demo-f1',
          level: 'システム',
          name: '正常な在庫登録',
          steps: '商品A、数量10を入力して登録',
          expected: '登録成功、数量10が表示される',
          owner: '',
          status: '未実施',
          actual: '',
          executedOn: '',
          defect: '',
        },
        {
          id: 'demo-t2',
          code: 'TC-002',
          featureId: 'demo-f1',
          level: 'システム',
          name: '負の数量を拒否',
          steps: '数量-1を入力して登録',
          expected: '入力エラー、登録されない',
          owner: '',
          status: '未実施',
          actual: '',
          executedOn: '',
          defect: '',
        },
      ]
    : [];
  return {
    version: VERSION,
    name: demo ? '在庫管理システム（サンプル）' : '新規プロジェクト',
    phases,
    tasks,
    artifacts,
    features,
    testCases,
    projectInfo: emptyProjectInfo(),
    records: emptyRecords(),
    testPlan: { environment: '', approach: '', criteria: '' },
    updatedAt: new Date().toISOString(),
  };
}
export function moveItem<T extends { id: string }>(arr: T[], id: string, delta: number) {
  const i = arr.findIndex((x) => x.id === id);
  if (i < 0 || i + delta < 0 || i + delta >= arr.length) return arr;
  const next = [...arr];
  [next[i], next[i + delta]] = [next[i + delta], next[i]];
  return next;
}
export function moveItemBefore<T extends { id: string }>(
  items: T[],
  id: string,
  beforeId: string | null = null,
) {
  const from = items.findIndex((item) => item.id === id);
  const before = beforeId === null ? items.length : items.findIndex((item) => item.id === beforeId);
  const to = from < before ? before - 1 : before;
  if (from < 0 || before < 0 || from === to) return items;
  const reordered = [...items];
  reordered.splice(from, 1);
  reordered.splice(to, 0, items[from]);
  return reordered;
}
export function cycle(items: { id: string; depends: string[] }[]) {
  const pending = new Map<string, number>(items.map((item) => [item.id, item.depends?.length ?? 0]));
  const dependents = new Map<string, string[]>(items.map((item) => [item.id, []]));
  for (const item of items) {
    for (const dependency of item.depends ?? []) dependents.get(dependency)?.push(item.id);
  }
  const ready = items.filter((item) => pending.get(item.id) === 0).map((item) => item.id);
  for (let index = 0; index < ready.length; index++) {
    for (const id of dependents.get(ready[index])!) {
      const count = pending.get(id)! - 1;
      pending.set(id, count);
      if (count === 0) ready.push(id);
    }
  }
  return ready.length !== items.length;
}
export const safeUrl = (s: string) => {
  try {
    const u = new URL(s);
    return ['https:', 'http:'].includes(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
};
export function phaseState(p: Project, id: string) {
  const phase = p.phases.find((x) => x.id === id);
  if (!phase) return '未着手';
  const t = p.tasks.filter((x) => x.phaseId === id),
    a = p.artifacts.filter((x) => x.phaseId === id);
  if (
    t.length &&
    t.every((x) => x.status === '完了') &&
    a.every((x) => x.status === '承認済') &&
    (!phase.artifact || a.length)
  )
    return '完了';
  return t.some((x) => x.status !== '未着手') || a.some((x) => x.status !== '下書き') ? '進行中' : '未着手';
}
export function validate(input: unknown): Project {
  let p = input as Project;
  const fail = (m: string) => {
    throw Error(m);
  };
  if (
    !p ||
    p.version !== VERSION ||
    typeof p.name !== 'string' ||
    !p.name.trim() ||
    !Array.isArray(p.phases) ||
    !Array.isArray(p.tasks) ||
    !Array.isArray(p.artifacts)
  )
    fail('プロジェクト形式が不正です');
  const collections = [
    p.phases,
    p.tasks,
    p.artifacts,
    p.features ?? [],
    p.testCases ?? [],
    ...Object.values(p.records ?? {}),
  ];
  if (
    p.phases.length > 500 ||
    collections.reduce((sum, rows) => sum + (Array.isArray(rows) ? rows.length : 0), 0) > 10000
  )
    fail('工程は500件、全データは合計10000件以内にしてください');
  const relationships = [...p.phases, ...p.tasks, ...p.artifacts].reduce(
    (sum, row) =>
      sum +
      ['depends', 'verifies', 'related'].reduce(
        (count, key) =>
          count + (Array.isArray(row && Reflect.get(row, key)) ? Reflect.get(row, key).length : 0),
        0,
      ),
    0,
  );
  if (relationships > 20000) fail('依存・検証・関連付けは合計20000件以内にしてください');
  const taskById = new Map<string, { phaseId: string }>(p.tasks.map((task) => [task?.id, task]));
  const fields = (x: object, keys: string[]) => keys.every((k) => typeof Reflect.get(x, k) === 'string');
  const checkIds = (arr: { id: string }[]) => {
    if (
      arr.some((x) => !x || typeof x.id !== 'string' || !x.id) ||
      new Set(arr.map((x) => x.id)).size !== arr.length
    )
      fail('IDが不正または重複しています');
    return new Set(arr.map((x) => x.id));
  };
  const ps = checkIds(p.phases),
    ts = checkIds(p.tasks),
    as = checkIds(p.artifacts);
  const refs = (v: unknown, set: Set<string>, id: string) =>
    Array.isArray(v) &&
    v.every((x) => typeof x === 'string' && set.has(x) && x !== id) &&
    new Set(v).size === v.length;
  for (const x of p.phases)
    if (
      !fields(x, ['name', 'why', 'how', 'artifact', 'outline', 'check']) ||
      !x.name.trim() ||
      !refs(x.depends, ps, x.id) ||
      !refs(x.verifies, ps, x.id)
    )
      fail('工程定義が不正です');
  const date = (s: string) =>
    s === '' ||
    (/^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s);
  for (const x of p.tasks)
    if (
      !fields(x, ['name', 'phaseId', 'owner', 'status', 'start', 'end', 'notes']) ||
      !x.name.trim() ||
      !ps.has(x.phaseId) ||
      !statuses.includes(x.status) ||
      !date(x.start) ||
      !date(x.end) ||
      (x.start && x.end && x.start > x.end) ||
      !refs(x.depends, ts, x.id)
    )
      fail('タスク定義が不正です');
  for (const x of p.artifacts)
    if (
      !fields(x, ['name', 'phaseId', 'taskId', 'status', 'body', 'provider', 'url']) ||
      !x.name.trim() ||
      !ps.has(x.phaseId) ||
      (x.taskId && (!ts.has(x.taskId) || taskById.get(x.taskId)!.phaseId !== x.phaseId)) ||
      !artifactStatuses.includes(x.status) ||
      !['local', 'google-drive', 'onedrive', 'dropbox', 'github', 'notion', 'other'].includes(x.provider) ||
      (x.url && !safeUrl(x.url)) ||
      !refs(x.related, as, x.id)
    )
      fail('成果物定義が不正です');
  if (cycle(p.phases) || cycle(p.tasks)) fail('実行依存関係に循環があります');
  // Older v1 backups have no structured requirements or test records.
  p = {
    ...p,
    features: p.features === undefined ? [] : p.features,
    testCases: p.testCases === undefined ? [] : p.testCases,
    testPlan: p.testPlan === undefined ? { environment: '', approach: '', criteria: '' } : p.testPlan,
  };
  if (
    !Array.isArray(p.features) ||
    !Array.isArray(p.testCases) ||
    !p.testPlan ||
    !fields(p.testPlan, ['environment', 'approach', 'criteria'])
  )
    fail('テスト・機能一覧の形式が不正です');
  const fs = checkIds(p.features);
  checkIds(p.testCases);
  for (const arr of [p.features, p.testCases])
    if (new Set(arr.map((x) => x.code)).size !== arr.length) fail('管理番号が重複しています');
  for (const f of p.features)
    if (
      !fields(f, ['code', 'name', 'actor', 'description', 'acceptance', 'priority']) ||
      !f.code.trim() ||
      !f.name.trim() ||
      !['高', '中', '低'].includes(f.priority)
    )
      fail('機能定義が不正です');
  for (const t of p.testCases)
    if (
      !fields(t, [
        'code',
        'featureId',
        'level',
        'name',
        'steps',
        'expected',
        'owner',
        'status',
        'actual',
        'executedOn',
        'defect',
      ]) ||
      !t.code.trim() ||
      !t.name.trim() ||
      !t.expected.trim() ||
      !fs.has(t.featureId) ||
      !testLevels.includes(t.level) ||
      !testStatuses.includes(t.status) ||
      !date(t.executedOn) ||
      (t.status !== '未実施' && (!t.actual.trim() || !t.executedOn)) ||
      (t.status === '未実施' && (t.actual || t.executedOn || t.defect))
    )
      fail('テストケースまたは実績が不正です');
  return validateKnowledge(p);
}
export function removePhase(p: Project, id: string) {
  const tasks = new Set(p.tasks.filter((t) => t.phaseId === id).map((t) => t.id)),
    artifacts = new Set(p.artifacts.filter((a) => a.phaseId === id).map((a) => a.id));
  return {
    ...p,
    phases: p.phases
      .filter((x) => x.id !== id)
      .map((x) => ({
        ...x,
        depends: x.depends.filter((d) => d !== id),
        verifies: x.verifies.filter((d) => d !== id),
      })),
    tasks: p.tasks
      .filter((t) => !tasks.has(t.id))
      .map((t) => ({ ...t, depends: t.depends.filter((d) => !tasks.has(d)) })),
    artifacts: p.artifacts
      .filter((a) => !artifacts.has(a.id))
      .map((a) => ({ ...a, related: a.related.filter((d) => !artifacts.has(d)) })),
  };
}
export function removeTask(p: Project, id: string) {
  return {
    ...p,
    tasks: p.tasks
      .filter((t) => t.id !== id)
      .map((t) => ({ ...t, depends: t.depends.filter((d) => d !== id) })),
    artifacts: p.artifacts.map((a) => (a.taskId === id ? { ...a, taskId: '' } : a)),
  };
}
export function removeArtifact(p: Project, id: string) {
  return {
    ...p,
    artifacts: p.artifacts
      .filter((a) => a.id !== id)
      .map((a) => ({ ...a, related: a.related.filter((d) => d !== id) })),
  };
}
export function progress(p: Project) {
  return p.tasks.length
    ? Math.round((100 * p.tasks.filter((t) => t.status === '完了').length) / p.tasks.length)
    : 0;
}
export function warnings(p: Project) {
  const result = [];
  for (const t of p.tasks) {
    if (t.status !== '完了' && t.end && t.end < dateOffset(0)) result.push(`期限超過：${t.name}`);
    if (t.status !== '未着手' && t.depends.some((id) => p.tasks.find((x) => x.id === id)?.status !== '完了'))
      result.push(`先行タスク未完了：${t.name}`);
    for (const id of t.depends) {
      const d = p.tasks.find((x) => x.id === id);
      if (d?.end && t.start && d.end > t.start) result.push(`日程の依存関係に注意：${t.name}`);
    }
  }
  for (const ph of p.phases) {
    if (phaseState(p, ph.id) !== '未着手' && ph.depends.some((id) => phaseState(p, id) !== '完了'))
      result.push(`先行工程未完了：${ph.name}`);
    if (ph.artifact && !p.artifacts.some((a) => a.phaseId === ph.id)) result.push(`成果物未登録：${ph.name}`);
  }
  return result;
}
// Integration boundary: external links are references, not uploaded files.
export const referenceAdapter = {
  id: 'reference',
  openUrl: (artifact: { url: string }) => safeUrl(artifact.url),
};

// Navigation is derived from actual completion and dependency edges, not display order.
export function phaseFlow(p: Project) {
  const states = new Map(p.phases.map((ph) => [ph.id, phaseState(p, ph.id)]));
  const rows = p.phases.map((ph, index) => ({
    id: ph.id,
    index,
    state: states.get(ph.id),
    unmet: ph.depends.filter((id) => states.get(id) !== '完了'),
  }));
  const current = rows.filter((r) => r.state === '進行中');
  const ready = rows.filter((r) => r.state === '未着手' && !r.unmet.length);
  const focus = new Set((current.length ? current : ready).map((r) => r.id));
  const next = rows.filter(
    (r) => r.state === '未着手' && r.unmet.length > 0 && r.unmet.every((id) => focus.has(id)),
  );
  const nextIds = new Set(next.map((r) => r.id));
  return {
    current,
    ready,
    next,
    rows: rows.map((r) => ({
      ...r,
      role:
        r.state === '完了'
          ? 'done'
          : r.state === '進行中'
            ? 'current'
            : !r.unmet.length
              ? 'ready'
              : nextIds.has(r.id)
                ? 'next'
                : 'waiting',
    })),
  };
}

export const testLevels = ['単体', '結合', 'システム', '受入', 'その他'];
export const testStatuses = ['未実施', '合格', '不合格', '実施不能'];
export const documentGroups = {
  planning: '企画・管理',
  requirements: '要件定義',
  basic: '基本設計',
  detail: '詳細設計',
  implementation: '実装',
  testing: 'テスト・品質',
  release: 'リリース・運用',
};
// All report definitions share the same source records. Group and default phase are independent of display order.
export const reportDefs: Record<string, string[]> = {
  project: ['プロジェクト計画書', 'planning', 'p0'],
  wbs: ['WBS', 'planning', 'p0'],
  weekly: ['週次進捗報告書', 'planning', 'p0'],
  risks: ['リスク管理表', 'planning', 'p0'],
  issues: ['課題管理表', 'planning', 'p0'],
  changes: ['変更要求一覧', 'planning', 'p0'],
  requirements: ['要件定義書', 'requirements', 'p1'],
  features: ['機能一覧', 'requirements', 'p1'],
  nonfunctional: ['非機能要件一覧', 'requirements', 'p1'],
  business: ['業務フロー', 'requirements', 'p1'],
  basic: ['基本設計書', 'basic', 'p2'],
  screens: ['画面一覧', 'basic', 'p2'],
  navigation: ['画面遷移図', 'basic', 'p2'],
  interfaces: ['外部インターフェース一覧', 'basic', 'p2'],
  er: ['ER図', 'basic', 'p2'],
  detail: ['詳細設計書', 'detail', 'p3'],
  apis: ['API仕様書', 'detail', 'p3'],
  tables: ['テーブル定義書', 'detail', 'p3'],
  implementation: ['実装記録', 'implementation', 'p5'],
  plan: ['テスト計画書', 'testing', 'p4'],
  testSpec: ['テスト仕様書', 'testing', 'p4'],
  trace: ['要件・テスト対応表', 'testing', 'p4'],
  results: ['テスト結果報告書', 'testing', 'p8'],
  unitResults: ['単体テスト結果', 'testing', 'p6'],
  integrationResults: ['結合テスト結果', 'testing', 'p7'],
  acceptanceResults: ['受入結果', 'testing', 'p9'],
  defects: ['不具合一覧', 'testing', 'p8'],
  quality: ['品質分析報告書', 'testing', 'p8'],
  release: ['リリース計画書', 'release', 'p10'],
  migration: ['移行手順書', 'release', 'p10'],
  operation: ['運用手順書', 'release', 'p11'],
};
export const documentKinds = Object.fromEntries(Object.entries(reportDefs).map(([k, v]) => [k, v[0]]));
export function testSummary(p: Project) {
  const counts = Object.fromEntries(
    testStatuses.map((s) => [s, p.testCases.filter((t) => t.status === s).length]),
  );
  const total = p.testCases.length,
    executed = counts['合格'] + counts['不合格'];
  const uncovered = p.features.filter((f) => !p.testCases.some((t) => t.featureId === f.id));
  return {
    counts,
    total,
    executed,
    coverage: p.features.length
      ? Math.round((100 * (p.features.length - uncovered.length)) / p.features.length)
      : null,
    passRate: executed ? Math.round((100 * counts['合格']) / executed) : null,
    uncovered,
  };
}
const mdCell = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '<br>');
const mdTable = (heads: string[], rows: unknown[][]) =>
  [heads, heads.map(() => '---'), ...rows].map((row) => '| ' + row.map(mdCell).join(' | ') + ' |').join('\n');
export function generateDocument(p: Project, kind: string, day = dateOffset(0)): string {
  if (!Object.hasOwn(documentKinds, kind)) throw Error('不明な文書種別');
  const level = (
    { unitResults: '単体', integrationResults: '結合', acceptanceResults: '受入' } as Record<string, string>
  )[kind];
  if (level) {
    const subset = {
      ...p,
      testCases: p.testCases.filter((t) => t.level === level),
      records: {
        ...p.records,
        defects: recordList(p, 'defects').filter((r) =>
          p.testCases.some((t) => t.id === r.caseId && t.level === level),
        ),
      },
    };
    return generateDocument(subset, 'results', day).replace(
      '# テスト結果報告書',
      `# ${documentKinds[kind]}（${level}のみ）`,
    );
  }
  const { counts, total, executed, coverage, passRate, uncovered } = testSummary(p),
    code = (id: string) => p.features.find((f) => f.id === id)?.code ?? '—';
  const header = `# ${documentKinds[kind]}\n\n${mdTable(
    ['項目', '内容'],
    [
      ['プロジェクト', p.name],
      ['生成日', day],
      ['状態', '自動生成した下書き（要レビュー）'],
    ],
  )}\n\n`;
  const missing = uncovered.length ? uncovered.map((f) => f.code + ' ' + f.name).join('、') : 'なし';
  const coverageText = `## 機能とテストの対応\n\nテストケース登録済み機能: ${p.features.length - uncovered.length}/${p.features.length}（${coverage === null ? '算出不可' : coverage + '%'}）\n\n${mdTable(
    ['項目', '内容'],
    [
      ['未対応機能', missing],
      ['注意', 'ケースの登録率であり、テストの網羅性や品質を保証しない'],
    ],
  )}\n`;
  if (!['features', 'plan', 'results'].includes(kind)) return header + generateExtended(p, kind, day);
  if (kind === 'features')
    return (
      header +
      `## 機能一覧（${p.features.length}件）\n\n` +
      mdTable(
        ['機能ID', '機能名', '利用者', '概要', '受入条件', '優先度'],
        p.features.map((f) => [f.code, f.name, f.actor, f.description, f.acceptance, f.priority]),
      ) +
      '\n'
    );
  if (kind === 'plan')
    return (
      header +
      `## 目的・方針・終了条件\n\n` +
      mdTable(
        ['項目', '内容'],
        [
          ['目的', '登録された機能の受入条件・期待結果を検証する'],
          ['環境', p.testPlan.environment || '未設定（要確認）'],
          ['方針', p.testPlan.approach || '未設定（要確認）'],
          ['終了条件', p.testPlan.criteria || '未設定（要確認）'],
        ],
      ) +
      `\n\n## テスト対象\n\n` +
      mdTable(
        ['機能ID', '機能名', '受入条件'],
        p.features.map((f) => [f.code, f.name, f.acceptance]),
      ) +
      `\n\n## テストケース（${total}件）\n\n` +
      mdTable(
        ['ケースID', '機能ID', 'レベル', '名称', '手順', '期待結果', '担当'],
        p.testCases.map((t) => [
          t.code,
          code(t.featureId),
          t.level,
          t.name,
          t.steps,
          t.expected,
          t.owner || '未割当',
        ]),
      ) +
      `\n\n## テスト関連タスク（日程）\n\n` +
      mdTable(
        ['タスク', '担当', '開始', '終了'],
        p.tasks
          .filter(
            (t) =>
              ['p4', 'p6', 'p7', 'p8', 'p9'].includes(t.phaseId) ||
              /テスト/.test(p.phases.find((ph) => ph.id === t.phaseId)?.name ?? ''),
          )
          .map((t) => [t.name, t.owner, t.start || '未設定', t.end || '未設定']),
      ) +
      '\n\n' +
      coverageText +
      '\n' +
      recSection(p, 'nonfunctional')
    );
  return (
    header +
    `## 実施結果の集計\n\n` +
    mdTable(
      ['項目', '結果'],
      [
        ['登録ケース', total],
        ['実施済（合格＋不合格）', executed],
        ...testStatuses.map((s) => [s, counts[s]]),
        ['合格率（合格／実施済）', passRate === null ? '算出不可' : passRate + '%'],
        ['終了条件', p.testPlan.criteria || '未設定（要確認）'],
        ['総合判定', '未判定（責任者レビューが必要）'],
      ],
    ) +
    `\n\n## ケース別結果\n\n` +
    mdTable(
      ['ケースID', '機能ID', '名称', '期待結果', '判定', '実績', '実施日', '不具合・残課題'],
      p.testCases.map((t) => [
        t.code,
        code(t.featureId),
        t.name,
        t.expected,
        t.status,
        t.actual,
        t.executedOn,
        t.defect,
      ]),
    ) +
    '\n\n' +
    coverageText +
    '\n' +
    recSection(p, 'defects')
  );
}

// Declarative source-data registry. Fields: key, label, optional reference target or input type.
export const projectFields = [
  ['purpose', '目的'],
  ['scope', '対象範囲'],
  ['outOfScope', '対象外'],
  ['stakeholders', '関係者・体制'],
  ['constraints', '制約・前提'],
  ['success', '成功条件'],
  ['architecture', 'システム構成・設計方針'],
  ['releaseDate', 'リリース予定日', 'date'],
  ['releaseCriteria', 'リリース判定条件'],
  ['rollback', '切戻し条件・方針'],
  ['weeklyNotes', '進捗報告補足（手入力）'],
];
export const recordDefs: Record<string, { name: string; group: string; prefix: string; fields: string[][] }> =
  {
    nonfunctional: {
      name: '非機能要件',
      group: 'requirements',
      prefix: 'NFR-',
      fields: [
        ['category', '分類'],
        ['target', '目標・要求'],
        ['verification', '検証方法'],
      ],
    },
    business: {
      name: '業務ステップ',
      group: 'requirements',
      prefix: 'B-',
      fields: [
        ['actor', '担当・利用者'],
        ['input', '入力'],
        ['output', '出力'],
        ['featureId', '関連機能', '@features'],
        ['exception', '例外・分岐'],
      ],
    },
    screens: {
      name: '画面',
      group: 'basic',
      prefix: 'SCR-',
      fields: [
        ['featureId', '関連機能', '@features'],
        ['actor', '利用者'],
        ['path', 'URL・画面識別子'],
        ['description', '表示・操作仕様'],
      ],
    },
    transitions: {
      name: '画面遷移',
      group: 'basic',
      prefix: 'TR-',
      fields: [
        ['from', '遷移元', '@screens'],
        ['to', '遷移先', '@screens'],
        ['condition', '操作・条件'],
      ],
    },
    interfaces: {
      name: '外部インターフェース',
      group: 'basic',
      prefix: 'IF-',
      fields: [
        ['featureId', '関連機能', '@features'],
        ['system', '接続先'],
        ['direction', '方向・方式'],
        ['format', 'データ形式'],
        ['failure', '異常時の扱い'],
      ],
    },
    apis: {
      name: 'API',
      group: 'detail',
      prefix: 'API-',
      fields: [
        ['featureId', '関連機能', '@features'],
        ['method', 'HTTPメソッド'],
        ['path', 'パス'],
        ['auth', '認証・認可'],
        ['request', 'リクエスト'],
        ['response', 'レスポンス'],
        ['errors', 'エラー仕様'],
      ],
    },
    tables: {
      name: 'テーブル',
      group: 'detail',
      prefix: 'TBL-',
      fields: [
        ['physical', '物理名'],
        ['description', '用途・制約'],
      ],
    },
    columns: {
      name: 'カラム',
      group: 'detail',
      prefix: 'COL-',
      fields: [
        ['tableId', '所属テーブル', '@tables'],
        ['physical', '物理名'],
        ['type', 'データ型'],
        ['constraints', 'PK・FK・NULL・既定値等'],
      ],
    },
    relations: {
      name: 'テーブル間関係',
      group: 'detail',
      prefix: 'REL-',
      fields: [
        ['from', '左テーブル', '@tables'],
        ['to', '右テーブル', '@tables'],
        ['cardinality', '多重度', 'cardinality'],
        ['condition', '外部キー・関連条件'],
      ],
    },
    implementation: {
      name: '実装記録',
      group: 'implementation',
      prefix: 'IMP-',
      fields: [
        ['featureId', '関連機能', '@features'],
        ['repository', 'リポジトリ・PR'],
        ['summary', '変更内容'],
        ['review', 'レビュー・検証結果'],
      ],
    },
    defects: {
      name: '不具合',
      group: 'testing',
      prefix: 'BUG-',
      fields: [
        ['caseId', '関連テストケース', '@testCases'],
        ['severity', '重大度'],
        ['status', '状態'],
        ['owner', '担当'],
        ['description', '事象・再現手順'],
        ['resolution', '対応・再検証結果'],
      ],
    },
    release: {
      name: 'リリース・移行ステップ',
      group: 'release',
      prefix: 'RELSTEP-',
      fields: [
        ['stage', '区分'],
        ['owner', '担当'],
        ['scheduled', '予定日時'],
        ['procedure', '実施手順'],
        ['verification', '確認方法'],
        ['rollback', '失敗時・切戻し手順'],
      ],
    },
    operation: {
      name: '運用作業',
      group: 'release',
      prefix: 'OPS-',
      fields: [
        ['owner', '担当・連絡先'],
        ['frequency', '頻度・発動条件'],
        ['procedure', '手順'],
        ['verification', '確認・復旧方法'],
      ],
    },
    risks: {
      name: 'リスク',
      group: 'planning',
      prefix: 'RISK-',
      fields: [
        ['impact', '影響'],
        ['likelihood', '発生可能性'],
        ['owner', '担当'],
        ['mitigation', '対策'],
        ['status', '状態'],
      ],
    },
    issues: {
      name: '課題',
      group: 'planning',
      prefix: 'ISS-',
      fields: [
        ['owner', '担当'],
        ['due', '期限', 'date'],
        ['description', '内容・対応方針'],
        ['status', '状態'],
      ],
    },
    changes: {
      name: '変更要求',
      group: 'planning',
      prefix: 'CR-',
      fields: [
        ['featureId', '関連機能', '@features'],
        ['reason', '変更理由・内容'],
        ['impact', '影響範囲'],
        ['owner', '担当'],
        ['status', '判断・承認状態'],
      ],
    },
  };
export const emptyProjectInfo = () => Object.fromEntries(projectFields.map(([k]) => [k, '']));
export const emptyRecords = (): Record<string, (Record<string, string> & { id: string; code: string })[]> =>
  Object.fromEntries(Object.keys(recordDefs).map((k) => [k, []]));
export const cardinalities = ['1:1', '1:0..1', '1:多', '1:0..多', '多:多'];
const requiredRefs: Record<string, string[]> = {
  transitions: ['from', 'to'],
  columns: ['tableId'],
  relations: ['from', 'to'],
};
export const recordList = (
  p: Project,
  k: string,
): (Record<string, string> & { id: string; code: string })[] =>
  k === 'features' || k === 'testCases' ? (p[k] ?? []) : (p.records?.[k] ?? []);
export function recordLabel(p: Project, target: string, id: string) {
  const r = recordList(p, target).find((x) => x.id === id);
  return r ? `${r.code} ${r.name}` : '未設定（要確認）';
}
export function validateKnowledge(p: Project) {
  const fail = (m: string) => {
    throw Error(m);
  };
  const info = p.projectInfo === undefined ? emptyProjectInfo() : p.projectInfo;
  const records = p.records === undefined ? emptyRecords() : p.records;
  if (
    !info ||
    typeof info !== 'object' ||
    Array.isArray(info) ||
    !records ||
    typeof records !== 'object' ||
    Array.isArray(records)
  )
    fail('共通データの形式が不正です');
  const dateValid = (s: string) =>
    !s ||
    (/^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s);
  const normalizedInfo = { ...emptyProjectInfo(), ...info };
  for (const [k, l, t] of projectFields)
    if (typeof normalizedInfo[k] !== 'string' || (t === 'date' && !dateValid(normalizedInfo[k])))
      fail(`${l}が不正です`);
  const normalizedRecords = { ...emptyRecords(), ...records };
  for (const k of Object.keys(normalizedRecords))
    if (!Object.hasOwn(recordDefs, k)) fail('未対応のデータ種別：' + k);
  const q = { ...p, projectInfo: normalizedInfo, records: normalizedRecords };
  const referenceIds = new Map();
  for (const definition of Object.values(recordDefs)) {
    for (const [, , type] of definition.fields) {
      if (type?.startsWith('@') && !referenceIds.has(type)) {
        const rows = recordList(q, type.slice(1));
        if (!Array.isArray(rows)) fail('参照先データの形式が不正です');
        referenceIds.set(type, new Set(rows.map((row) => row?.id)));
      }
    }
  }
  for (const [k, d] of Object.entries(recordDefs)) {
    const rows = q.records[k];
    if (!Array.isArray(rows)) fail(d.name + 'の形式が不正です');
    for (const r of rows) {
      if (!r || ['id', 'code', 'name'].some((f) => typeof r[f] !== 'string' || !r[f].trim()))
        fail(d.name + 'のID・名称が不正です');
    }
    if (
      new Set(rows.map((r) => r.id)).size !== rows.length ||
      new Set(rows.map((r) => r.code)).size !== rows.length
    )
      fail(d.name + 'のID・管理番号が重複しています');
    for (const r of rows)
      for (const [f, l, t] of d.fields) {
        if (typeof r[f] !== 'string') fail(l + 'の形式が不正です');
        if (t === 'date' && !dateValid(r[f])) fail(l + 'の日付が不正です');
        if (t === 'cardinality' && !cardinalities.includes(r[f])) fail('多重度が不正です');
        if (
          t?.startsWith('@') &&
          ((!r[f] && requiredRefs[k]?.includes(f)) || (r[f] && !referenceIds.get(t).has(r[f])))
        )
          fail(l + 'の参照先が不正です');
      }
  }
  return q;
}
export function referenceUsers(p: Project, target: string, id: string) {
  return Object.entries(recordDefs).flatMap(([k, d]) =>
    recordList(p, k)
      .filter((r) => d.fields.some(([f, , t]) => t === '@' + target && r[f] === id))
      .map((r) => `${d.name} ${r.code} ${r.name}`),
  );
}
export function removeRecord(p: Project, k: string, id: string) {
  if (!Object.hasOwn(recordDefs, k)) throw Error('不明なデータ種別');
  const refs = referenceUsers(p, k, id);
  if (refs.length) throw Error('先に関連付けを解除してください：' + refs.join('、'));
  return { ...p, records: { ...p.records, [k]: recordList(p, k).filter((r) => r.id !== id) } };
}
export function documentsForPhase(ph: Phase) {
  return Object.keys(reportDefs).filter(
    (k) => reportDefs[k][2] === ph.id || reportDefs[k][0] === ph.artifact,
  );
}
const section = (title: string, body: string) => `## ${title}\n\n${body}\n\n`;
const unset = (v: string) => v || '未設定（要確認）';
const showInfo = (p: Project, keys: string[]) =>
  mdTable(
    ['項目', '内容'],
    projectFields.filter(([k]) => keys.includes(k)).map(([k, l]) => [l, unset(p.projectInfo?.[k])]),
  );
const recTable = (p: Project, k: string) => {
  const d = recordDefs[k],
    rows = recordList(p, k);
  return rows.length
    ? mdTable(
        ['ID', '名称', ...d.fields.map((f) => f[1])],
        rows.map((r) => [
          r.code,
          r.name,
          ...d.fields.map(([f, , t]) =>
            t?.startsWith('@') ? recordLabel(p, t.slice(1), r[f]) : unset(r[f]),
          ),
        ]),
      )
    : '未登録（要確認）';
};
const recSection = (p: Project, k: string) => section(recordDefs[k].name + '一覧', recTable(p, k));
const phaseLabel = (p: Project, id: string) => p.phases.find((x) => x.id === id)?.name ?? '未設定';
const taskRows = (p: Project, rows: Project['tasks']) =>
  rows.length
    ? mdTable(
        ['工程', 'タスク', '担当', '開始予定', '終了予定', '状態', '先行タスク'],
        rows.map((t) => [
          phaseLabel(p, t.phaseId),
          t.name,
          unset(t.owner),
          unset(t.start),
          unset(t.end),
          t.status,
          t.depends.map((id) => p.tasks.find((x) => x.id === id)?.name ?? id).join('、') || 'なし',
        ]),
      )
    : '未登録（要確認）';
const featureTable = (p: Project) =>
  p.features.length
    ? mdTable(
        ['機能ID', '名称', '利用者', '概要', '受入条件', '優先度'],
        p.features.map((f) => [
          f.code,
          f.name,
          unset(f.actor),
          unset(f.description),
          unset(f.acceptance),
          f.priority,
        ]),
      )
    : '未登録（要確認）';
// Generated diagrams only use internal numeric node identifiers. User-entered labels are sanitized.
const diagramLabel = (v: string) =>
  String(v)
    .replace(/["<>`#&\[\]{}\\\r\n]/g, ' ')
    .trim()
    .slice(0, 160) || '未設定';
const fence = (lines: string[]) => '```mermaid\n' + lines.join('\n') + '\n```\n';
function screenDiagram(p: Project) {
  const rows = recordList(p, 'screens'),
    edges = recordList(p, 'transitions');
  if (!rows.length) return '画面が未登録（要確認）';
  const id = new Map(rows.map((r, i) => [r.id, `S${i + 1}`]));
  return (
    fence([
      'flowchart LR',
      ...rows.map((r) => `  ${id.get(r.id)}["${diagramLabel(r.code + ' ' + r.name)}"]`),
      ...edges
        .filter((r) => id.has(r.from) && id.has(r.to))
        .map(
          (r) =>
            `  ${id.get(r.from)} -->|"${diagramLabel(r.condition || r.name).replace(/\|/g, ' ')}"| ${id.get(r.to)}`,
        ),
    ]) +
    '\n' +
    recTable(p, 'transitions')
  );
}
function erDiagram(p: Project) {
  const rows = recordList(p, 'tables'),
    edges = recordList(p, 'relations');
  if (!rows.length) return 'テーブルが未登録（要確認）';
  const id = new Map(rows.map((r, i) => [r.id, `T${i + 1}`]));
  const symbols: Record<string, string> = {
    '1:1': '||--||',
    '1:0..1': '||--o|',
    '1:多': '||--|{',
    '1:0..多': '||--o{',
    '多:多': '}|--|{',
  };
  return (
    fence([
      'erDiagram',
      ...rows.map((r) => `  ${id.get(r.id)}`),
      ...edges
        .filter((r) => id.has(r.from) && id.has(r.to))
        .map(
          (r) => `  ${id.get(r.from)} ${symbols[r.cardinality]} ${id.get(r.to)} : "${diagramLabel(r.name)}"`,
        ),
    ]) +
    '\n' +
    mdTable(
      ['図中ID', 'テーブルID', '名称', '物理名'],
      rows.map((r) => [id.get(r.id), r.code, r.name, unset(r.physical)]),
    ) +
    '\n\n' +
    recTable(p, 'relations')
  );
}
function businessDiagram(p: Project) {
  const rows = recordList(p, 'business');
  if (!rows.length) return '業務ステップが未登録（要確認）';
  return (
    '登録順を直列の業務フローとして表示します。分岐は表の記載を確認してください。\n\n' +
    fence([
      'flowchart TD',
      ...rows.map((r, i) => `  B${i + 1}["${diagramLabel(r.code + ' ' + r.name)}"]`),
      ...rows.slice(1).map((r, i) => `  B${i + 1} --> B${i + 2}`),
    ]) +
    '\n' +
    recTable(p, 'business')
  );
}
function generateExtended(p: Project, k: string, day: string) {
  const R = (t: string) => recSection(p, t),
    I = (keys: string[]) => showInfo(p, keys),
    F = () => section('機能要件', featureTable(p)),
    T = (rows: Project['tasks']) => taskRows(p, rows),
    phases = () =>
      mdTable(
        ['工程', '状態', '先行工程'],
        p.phases.map((ph) => [
          ph.name,
          phaseState(p, ph.id),
          ph.depends.map((id) => phaseLabel(p, id)).join('、') || 'なし',
        ]),
      );
  const tables = () => R('tables') + R('columns') + R('relations');
  const summary = testSummary(p);
  switch (k) {
    case 'project':
      return (
        section(
          '目的・範囲・体制',
          I(['purpose', 'scope', 'outOfScope', 'stakeholders', 'constraints', 'success', 'releaseDate']),
        ) +
        section('開発工程', phases()) +
        section('スケジュール', T(p.tasks)) +
        R('risks') +
        R('issues')
      );
    case 'wbs':
      return section(
        '作業一覧（工程・タスクの2階層）',
        T(p.phases.flatMap((ph) => p.tasks.filter((t) => t.phaseId === ph.id))),
      );
    case 'weekly': {
      const last = dateOffset(7, new Date(day + 'T12:00:00'));
      return (
        section(
          '報告基準日と現時点の進捗',
          mdTable(
            ['項目', '内容'],
            [
              ['基準日', day],
              ['タスク完了率', p.tasks.length ? progress(p) + '%' : '算出不可'],
              ['完了タスク', p.tasks.filter((t) => t.status === '完了').length],
              ['総タスク', p.tasks.length],
            ],
          ),
        ) +
        section('工程別状況', phases()) +
        section('期限超過（未完了）', T(p.tasks.filter((t) => t.status !== '完了' && t.end && t.end < day))) +
        section(
          '今後7日間の終了予定（未完了）',
          T(p.tasks.filter((t) => t.status !== '完了' && t.end >= day && t.end <= last)),
        ) +
        section('報告補足', I(['weeklyNotes'])) +
        R('issues') +
        R('risks') +
        '注：完了日・過去時点の履歴は未管理のため、週内の実績や前週比は自動算出しません。\n'
      );
    }
    case 'risks':
    case 'issues':
    case 'changes':
    case 'nonfunctional':
    case 'screens':
    case 'interfaces':
    case 'apis':
    case 'implementation':
    case 'defects':
      return R(k);
    case 'requirements':
      return (
        section('背景・対象範囲', I(['purpose', 'scope', 'outOfScope', 'constraints', 'success'])) +
        F() +
        R('nonfunctional') +
        section('業務フロー', businessDiagram(p))
      );
    case 'business':
      return section('業務フロー', businessDiagram(p));
    case 'basic':
      return (
        section('システム構成・設計方針', I(['architecture'])) +
        F() +
        R('screens') +
        section('画面遷移', screenDiagram(p)) +
        R('interfaces') +
        section('データモデル', erDiagram(p))
      );
    case 'navigation':
      return section('画面遷移図', screenDiagram(p));
    case 'er':
      return section('ER図（Mermaid）', erDiagram(p));
    case 'detail':
      return R('apis') + tables();
    case 'tables':
      return tables();
    case 'testSpec':
      return section(
        'テストケース',
        p.testCases.length
          ? mdTable(
              ['ケースID', '機能', 'レベル', '名称', '手順', '期待結果', '担当'],
              p.testCases.map((t) => [
                t.code,
                recordLabel(p, 'features', t.featureId),
                t.level,
                t.name,
                unset(t.steps),
                t.expected,
                unset(t.owner),
              ]),
            )
          : '未登録（要確認）',
      );
    case 'trace':
      return (
        section(
          '機能と設計・テストの対応',
          p.features.length
            ? mdTable(
                ['機能ID', '機能名', '画面', 'API', 'テストケース・判定'],
                p.features.map((f) => [
                  f.code,
                  f.name,
                  ...['screens', 'apis'].map(
                    (k) =>
                      recordList(p, k)
                        .filter((r) => r.featureId === f.id)
                        .map((r) => r.code + ' ' + r.name)
                        .join('、') || '未登録',
                  ),
                  p.testCases
                    .filter((t) => t.featureId === f.id)
                    .map((t) => t.code + ' ' + t.status)
                    .join('、') || '未登録',
                ]),
              )
            : '機能が未登録（要確認）',
        ) + '注：現在は機能単位の対応。非機能要件の検証方法は非機能要件一覧で確認してください。\n'
      );
    case 'quality':
      return (
        section(
          'テスト集計',
          mdTable(
            ['項目', '結果'],
            [
              ['総数', summary.total],
              ...testStatuses.map((s) => [s, summary.counts[s]]),
              ['合格率', summary.passRate === null ? '算出不可' : summary.passRate + '%'],
              ['ケース未登録機能', summary.uncovered.map((f) => f.code + ' ' + f.name).join('、') || 'なし'],
              ['総合判定', '未判定（要レビュー）'],
            ],
          ),
        ) +
        R('defects') +
        section(
          '依存関係・不足の警告',
          warnings(p).length
            ? mdTable(
                ['警告'],
                warnings(p).map((w) => [w]),
              )
            : '警告なし（品質保証ではありません）',
        )
      );
    case 'release':
      return (
        section('予定・判定・切戻し', I(['releaseDate', 'releaseCriteria', 'rollback'])) +
        R('release') +
        section(
          '関連タスク',
          T(p.tasks.filter((t) => t.phaseId === 'p10' || /リリース|移行/.test(phaseLabel(p, t.phaseId)))),
        ) +
        R('issues')
      );
    case 'migration':
      return section('切戻し方針', I(['rollback'])) + R('release');
    case 'operation':
      return R('operation');
    default:
      throw Error('未対応の文書種別');
  }
}
