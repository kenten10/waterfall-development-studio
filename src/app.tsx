import { canWriteProject } from './core.mjs';
import { createRoot } from 'react-dom/client';
import { Children, Fragment, type ReactNode, type ComponentType } from 'react';
import { flushSync } from 'react-dom';
import { Roadmap } from './Roadmap.js';
import {
  uid,
  statuses,
  artifactStatuses,
  template,
  mergeDraftFields,
  moveItem,
  moveItemBefore,
  validate,
  maxProjectJsonBytes,
  removePhase,
  removeTask,
  removeArtifact,
  phaseState,
  phaseFlow,
  warnings,
  safeUrl,
  dateOffset,
  testLevels,
  testStatuses,
  documentKinds,
  testSummary,
  generateDocument,
  documentGroups,
  reportDefs,
  projectFields,
  recordDefs,
  recordList,
  recordLabel,
  cardinalities,
  referenceUsers,
  removeRecord,
  documentsForPhase,
} from './core.mjs';
import {
  conflictDraftSlot,
  forgetConflictDraftSlot,
  writeConflictDraft,
  readConflictDraft,
  deleteConflictDraft,
} from './draft.mjs';
import {
  builtInProcessTemplates,
  copyProcessPhases,
  maxProcessTemplateName,
  processTemplateName,
  projectFromProcess,
} from './core.mjs';
interface Elements {
  '#dialog': HTMLDialogElement;
  '#dialogLatest': HTMLAnchorElement;
  '#editor': HTMLFormElement;
  '#loadDialogLatest': HTMLButtonElement;
  '#editor [type=submit]': HTMLButtonElement;
  'meta[name="workbench-mode"]': HTMLMetaElement;
}
const $ = <K extends string>(s: K) =>
    document.querySelector<K extends keyof Elements ? Elements[K] : HTMLElement>(s)!,
  key = 'waterfall-workbench-v1';
const processTemplatesKey = 'wds-process-templates-v1';
const sharedMode = $('meta[name="workbench-mode"]')?.content === 'shared';
import type { Project, Phase } from './core.mjs';
type ProjectEntry = { id: string; name: string; role: string; revision: number };
type Member = { id: string; email: string; role: string };
type Invitation = Member & { name: string; projectId: string };
type ProcessTemplate = { id: string; name: string; phaseCount?: number; phases: Phase[] };
let workspace: {
    email: string;
    sessionTag: string;
    draftKey: string;
    projects: ProjectEntry[];
    invitations: Invitation[];
    processTemplates: ProcessTemplate[];
  } | null = null,
  activeProject: ProjectEntry | null = null,
  sharing: { members: Member[]; invitations: Invitation[] } | null = null,
  workspaceError = '',
  busy = false,
  submitting = false;

const menus = [
  ['dashboard', '▦', 'ホーム'],
  ['process', '◇', '開発プロセス'],
  ['tasks', '☷', 'タスク・WBS'],
  ['schedule', '▤', 'スケジュール'],
  ['artifacts', '▧', '成果物'],
  ['data', '▤', '設計・管理データ'],
  ['documents', '▤', '文書生成・テスト'],
  ['quality', '✓', '品質・検証'],
  ['settings', '⚙', '設定・連携'],
];
let p: import('./core.mjs').Project,
  savedData: string | null | undefined,
  loadError = '';
try {
  savedData = sharedMode ? null : localStorage.getItem(key);
  p =
    savedData === null ? template(sharedMode ? 'blank' : 'v', !sharedMode) : validate(JSON.parse(savedData));
} catch {
  p = template('v', true);
  loadError = '保存データを読み込めないためサンプルを表示しています。設定で原本を退避し、JSONバックアップから復元してください。';
}
let page = 'dashboard',
  selected: string | undefined = p.phases[0]?.id,
  taskView = 'table',
  filter = '',
  dialogSave: SaveDialog | null = null,
  reportGroup = 'requirements',
  dataGroup = 'basic',
  recordKind = 'screens';
const providers: Record<string, string> = {
  local: 'アプリ内',
  'google-drive': 'Google Drive / Docs / Sheets',
  onedrive: 'OneDrive / Microsoft 365',
  dropbox: 'Dropbox',
  github: 'GitHub',
  notion: 'Notion',
  other: 'その他の外部サービス',
};
const phaseName = (id: string) => p.phases.find((x) => x.id === id)?.name ?? '—';
const taskName = (id: string) => p.tasks.find((x) => x.id === id)?.name ?? '—';
const artifactName = (id: string) => p.artifacts.find((x) => x.id === id)?.name ?? '—';

function nonEmpty(rows: ReactNode[]) {
  return rows.length ? Children.toArray(rows) : null;
}
function disabledAction(action: string) {
  return (
    !mayEdit() &&
    /^(edit-|new-|delete-|record-(up|down)$|phase-document$|generate-document$|case-result$|project-info$|rename$)/.test(
      action,
    ) &&
    action !== 'new-project'
  );
}
const btn = (label: string, action: string, id = '', extra = '') => (
  <>
    <button
      disabled={disabledAction(action)}
      className={`btn ${extra}`}
      onClick={() => dispatchAction(action, id)}
      data-action={action}
      data-id={id}
    >
      {label}
    </button>
  </>
);
const chip = (s: string) => (
  <>
    <span
      className={`chip ${['完了', '承認済'].includes(s) ? 'done' : s === '進行中' ? 'doing' : s === 'レビュー待ち' ? 'review' : ''}`}
    >
      {s}
    </span>
  </>
);
const empty = (s: string) => (
  <>
    <div className="empty">{s}</div>
  </>
);
const head = (ey: string, title: string, desc: string, actions: ReactNode = null) => (
  <>
    <div className="page-head">
      <div>
        <div className="eyebrow">{ey}</div>
        <h1>{title}</h1>
        <p className="muted">{desc}</p>
      </div>
      <div className="actions">{actions}</div>
    </div>
  </>
);
// undefined means the initial read failed. null means the key was absent.
function recoverySnapshot() {
  if (savedData === undefined) {
    try {
      savedData = localStorage.getItem(key);
    } catch {
      throw Error('保存データを取得できません。ブラウザの設定を確認してから再試行してください。');
    }
  }
  return savedData;
}

function confirmReplacement() {
  if (!loadError) return confirm('現在のプロジェクトを置き換えますか？');
  const original = recoverySnapshot();
  // save() compares this snapshot again inside the write lock after confirmation.
  return confirm(
    original === null
      ? '保存先にデータはありません。このプロジェクトを保存しますか？'
      : '保存先にデータがあります。必要ならキャンセルして「原本を退避」を選んでください。上書きしますか？',
  );
}

function exportProject(rescue: boolean) {
  if (rescue) {
    if (!loadError) return;
    const original = recoverySnapshot();
    if (original === null) throw Error('退避できる保存データがありません。');
    download('waterfall-original.json', original, 'application/json');
    return;
  }
  if (loadError) throw Error('読み込み失敗中は通常のJSON出力ができません。設定から原本を退避してください。');
  download(filename(p.name) + '.json', JSON.stringify(p), 'application/json');
}

async function save(next: import('./core.mjs').Project, allowRecovery = false) {
  if (busy) throw Error('保存中です。完了してから操作してください。');
  if (loadError && !allowRecovery)
    throw Error(
      '保存データの読み込みに失敗しています。設定からJSONを復元するか、新規プロジェクトを作成してください。',
    );
  const validated = { ...validate(next), updatedAt: new Date().toISOString() };
  const serialized = JSON.stringify(validated);
  function write() {
    let current;
    try {
      current = localStorage.getItem(key);
      if (current === savedData) localStorage.setItem(key, serialized);
    } catch {
      throw Error('保存できませんでした。ブラウザの保存容量・設定を確認してください。');
    }
    if (current !== savedData)
      throw Error('別のタブで保存データが更新されました。ページを再読み込みしてから編集してください。');
    savedData = serialized;
    p = validated;
    loadError = '';
  }
  busy = true;
  try {
    if (navigator.locks) await navigator.locks.request(key, write);
    else write();
  } catch (error) {
    $('#saveState').textContent = '保存失敗';
    throw error;
  } finally {
    busy = false;
  }
  $('#saveState').textContent = 'ローカル保存済み';
  render();
}
function go(next: string) {
  page = next;
  filter = '';
  render();
}
const mayManageSharing = () => ['owner', 'admin'].includes(activeProject?.role ?? '');
const mayEdit = () => !sharedMode || canWriteProject(activeProject?.role);
const sessions =
  sharedMode && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('wds-session') : null;
function refreshSession() {
  document.body.hidden = true;
  window.removeEventListener('beforeunload', warnBeforeLosingDraft);
  location.reload();
}
if (sessions)
  sessions.onmessage = ({ data }) => {
    if (workspace && data !== workspace.sessionTag) refreshSession();
  };
const roleName = (role: string) =>
  (({ owner: '所有者', admin: '管理者', editor: '編集者', viewer: '閲覧者' }) as Record<string, string>)[
    role
  ];
const managedRoles = () =>
  activeProject?.role === 'owner' ? ['admin', 'editor', 'viewer'] : ['editor', 'viewer'];

async function api(path: string, method = 'GET', body?: unknown) {
  const res = await fetch(path, {
    method,
    cache: 'no-store',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(workspace ? { 'X-WDS-Session': workspace.sessionTag } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await res.json();
  if (!res.ok) {
    if (res.status === 401) {
      if (workspace) refreshSession();
      workspace = null;
      activeProject = null;
      sharing = null;
      p = template('blank');
      if ($('#dialog').open) $('#dialog').close();
      render();
    }
    throw Object.assign(Error(result.error || 'サーバーへの接続に失敗しました。'), { status: res.status });
  }
  return result;
}

async function persist(next: Project, allowRecovery = false) {
  if (!sharedMode) return save(next, allowRecovery);
  if (!activeProject || !mayEdit()) throw Error('このプロジェクトは閲覧専用です。');
  if (busy) throw Error('保存中です。完了してから操作してください。');
  busy = true;
  $('#saveState').textContent = '保存中';
  try {
    const result = await api('/api/projects/' + requireProject().id, 'PUT', {
      data: next,
      revision: requireProject().revision,
    });
    requireProject().revision = result.revision;
    p = result.data;
    $('#saveState').textContent = '共有プロジェクトに保存済み';
    render();
  } catch (error) {
    $('#saveState').textContent = '保存失敗';
    if (error instanceof Error && 'status' in error && error.status === 409)
      Object.assign(error, { projectSaveConflict: true });
    throw error;
  } finally {
    busy = false;
  }
}

async function showWorkspace() {
  try {
    workspace = await api('/api/workspace');
    sessions?.postMessage(workspace?.sessionTag);
    workspaceError = '';
  } catch (caught) {
    const error = asError(caught);
    if (error.status !== 401) workspaceError = error.message;
  }
  activeProject = null;
  sharing = null;
  p = template('blank');
  go('workspace');
}

async function openSharedProject(id: string) {
  activateSharedProject(await api('/api/projects/' + id));
}

async function openSharedHome() {
  busy = true;
  try {
    await showWorkspace();
    const id = new URLSearchParams(location.search).get('project');
    if (await restoreConflictDraft(id)) return;
    if (id && workspace?.projects.some((project) => project.id === id)) await openSharedProject(id);
  } finally {
    busy = false;
  }
}

function activateSharedProject(project: ProjectEntry & { data: Project }) {
  activeProject = project;
  p = project.data;
  selected = undefined;
  sharing = null;
  $('#saveState').textContent = roleName(project.role);
  go('dashboard');
}

async function createSharedProject(data: Project) {
  activateSharedProject(await api('/api/projects', 'POST', { data }));
}

function readLocalProcessTemplates() {
  const entries = JSON.parse(localStorage.getItem(processTemplatesKey) ?? '[]');
  if (
    !Array.isArray(entries) ||
    entries.some(
      (item) =>
        !item || typeof item.id !== 'string' || typeof item.name !== 'string' || !Array.isArray(item.phases),
    )
  )
    throw Error('工程テンプレートを読み込めませんでした。');
  return entries;
}

async function changeLocalProcessTemplates(change: (entries: ProcessTemplate[]) => ProcessTemplate[]) {
  function write() {
    localStorage.setItem(processTemplatesKey, JSON.stringify(change(readLocalProcessTemplates())));
  }
  if (navigator.locks) await navigator.locks.request(processTemplatesKey, write);
  else write();
}

function processTemplateSection(templates: ProcessTemplate[], action: string) {
  const rows = nonEmpty(
    templates.map((item) => (
      <>
        <div className="list-row">
          <div>
            <strong>{item.name}</strong> {chip((item.phaseCount ?? item.phases.length) + '工程')}
          </div>
          {btn('削除', action, item.id, 'danger')}
        </div>
      </>
    )),
  );
  return (
    <>
      <section className="card space sharing-list">
        <h2>自分の工程テンプレート</h2>
        <p className="muted">「開発プロセス」の「テンプレートとして保存」から作成できます。</p>
        {rows || empty('保存した工程テンプレートはありません。')}
      </section>
    </>
  );
}

function localProcessTemplateSection() {
  try {
    return processTemplateSection(readLocalProcessTemplates(), 'delete-process-template');
  } catch {
    return (
      <>
        <section className="card">
          <h2>自分の工程テンプレート</h2>
          <p className="notice">工程テンプレートを読み込めませんでした。</p>
        </section>
      </>
    );
  }
}

async function openNewProjectDialog() {
  const personal: ProcessTemplate[] = sharedMode
    ? (await api('/api/workspace')).processTemplates
    : readLocalProcessTemplates();
  const options = [
    ['', 'テンプレートなし（工程0件）'],
    ...builtInProcessTemplates,
    ...personal.map((item) => [item.id, '自分のテンプレート：' + item.name]),
  ];
  openDialog(() =>
    editor(
      '新規プロジェクト',
      <>
        {inp('name', 'プロジェクト名', '新規プロジェクト', 'text', true)}
        {select('template', '工程テンプレート（任意）', options, '')}
        {sharedMode ? (
          ''
        ) : (
          <>
            <p className="notice">
              現在のデータは置き換わります。必要なら先に{loadError ? '原本を退避' : 'JSONを出力'}してください。
            </p>
          </>
        )}
      </>,
      async (form: FormData) => {
        const name = String(form.get('name') ?? '');
        const choice = String(form.get('template') ?? '');
        if (sharedMode) {
          activateSharedProject(await api('/api/projects', 'POST', { name, templateId: choice || null }));
          return;
        }
        const saved = readLocalProcessTemplates().find((item) => item.id === choice);
        if (choice && !saved && !builtInProcessTemplates.some(([id]) => id === choice)) {
          throw Error('工程テンプレートが見つかりません。選び直してください。');
        }
        if (!confirmReplacement()) throw Error('作成を中止しました');
        await persist(projectFromProcess(name, saved?.phases ?? (choice || null)), true);
        go('dashboard');
      },
    ),
  );
}

function openSaveProcessTemplateDialog() {
  if (!mayEdit() || !p.phases.length) return;
  const form = (
    <>
      <label>
        テンプレート名
        <input name="name" type="text" required maxLength={maxProcessTemplateName} />
      </label>
      <p className="muted">
        工程の順序、ガイド、依存関係と検証関係を保存します。新規プロジェクトの作成時に選べます。
      </p>
    </>
  );
  openDialog(() =>
    editor('工程テンプレートを保存', form, async (input) => {
      const name = processTemplateName(input.get('name'));
      if (sharedMode) await api('/api/process-templates', 'POST', { name, projectId: requireProject().id });
      else
        await changeLocalProcessTemplates((entries) => {
          if (entries.some((item) => item.name === name))
            throw Error('同じ名前の工程テンプレートがすでにあります。');
          return [...entries, { id: uid(), name, phases: copyProcessPhases(p.phases) }];
        });
      $('#saveState').textContent = '工程テンプレートを保存しました';
    }),
  );
}

async function showSharing() {
  sharing = await api('/api/projects/' + requireProject().id + '/sharing');
  go('sharing');
}

const mainRoot = createRoot($('#main'));
const navRoot = createRoot($('#nav'));
const formRoot = createRoot($('#dialogBody'));
const choicesRoot = createRoot($('#conflictChoices'));
const screens: Record<string, ComponentType> = {
  process: ProcessPage,
  phaseDetail: PhaseDetailPage,
  tasks: TasksPage,
  schedule: SchedulePage,
  artifacts: ArtifactsPage,
  documents: DocumentsPage,
  data: DataPage,
  quality: QualityPage,
  settings: SettingsPage,
  sharing: SharingPage,
  workspace: WorkspacePage,
};
function Navigation({ active }: { active: string }) {
  return (
    <>
      {menus.map(([id, icon, name]) => (
        <button
          key={id}
          onClick={() => dispatchAction('nav', id)}
          data-action="nav"
          data-id={id}
          className={active === id ? 'active' : ''}
          aria-current={active === id ? 'page' : undefined}
        >
          <span className="nav-icon" aria-hidden="true">
            {icon}
          </span>
          {name}
        </button>
      ))}
      {sharedMode && btn('プロジェクト一覧', 'workspace')}
      {sharedMode && mayManageSharing() && btn('共有', 'shared-sharing')}
    </>
  );
}
function render() {
  clearPhaseDrag();
  const inWorkspace = sharedMode && (!activeProject || page === 'workspace');
  $('.header-actions [data-action="export"]').hidden = inWorkspace || !!loadError;
  $('#saveState').hidden = inWorkspace;
  $('#projectName').textContent = inWorkspace ? 'プロジェクト一覧' : p.name;
  if (!inWorkspace && !p.phases.some((phase) => phase.id === selected)) {
    selected = p.phases[0]?.id;
    if (page === 'phaseDetail') page = 'process';
  }
  const Screen = screens[inWorkspace ? 'workspace' : page];
  flushSync(() => {
    navRoot.render(inWorkspace ? null : <Navigation active={page === 'phaseDetail' ? 'process' : page} />);
    mainRoot.render(
      !inWorkspace && page === 'dashboard' ? (
        <Roadmap onAction={dispatchAction} project={p} loadError={loadError} />
      ) : (
        <Screen />
      ),
    );
  });
}
function inp(name: string, label: string, val = '', type = 'text', required = false) {
  return (
    <label>
      {label}
      <input name={name} type={type} defaultValue={val} required={required} />
    </label>
  );
}
function area(name: string, label: string, val = '', cls = '') {
  return (
    <label>
      {label}
      <textarea name={name} className={cls} defaultValue={val} />
    </label>
  );
}
function select(name: string, label: string, options: string[][], val: string | string[], multiple = false) {
  return (
    <label>
      {label}
      <select name={name} multiple={multiple} defaultValue={val}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
let formRevision = 0;
function mountFields(body: ReactNode) {
  formRevision++;
  flushSync(() => formRoot.render(<Fragment key={formRevision}>{body}</Fragment>));
}
function WorkspacePage() {
  if (workspaceError)
    return (
      <>
        <section className="card">
          <h1>プロジェクト</h1>
          <p className="notice">{workspaceError}</p>
          {btn('再試行', 'workspace')}
        </section>
      </>
    );
  if (!workspace)
    return (
      <>
        <section className="card">
          <h1>WD Studio</h1>
          <p>ログインしてプロジェクトを開きます。</p>
          <a className="btn primary" href="/auth/login">
            ログイン
          </a>
        </section>
      </>
    );
  const projects = nonEmpty(
    workspace.projects.map((item) => (
      <>
        <div className="list-row">
          <div>
            <strong>{item.name}</strong> {chip(roleName(item.role))}
          </div>
          {btn('開く', 'shared-open', item.id)}
        </div>
      </>
    )),
  );
  const invitations = nonEmpty(
    workspace.invitations.map((item) => (
      <>
        <div className="list-row">
          <div>
            {item.name} {chip(roleName(item.role))}
          </div>
          {btn('招待を承認', 'shared-accept', item.id)}
        </div>
      </>
    )),
  );
  return (
    <>
      {head(
        '',
        'プロジェクト',
        workspace.email,
        <>
          {btn('新規プロジェクト', 'new-project', '', 'primary')}
          {btn('JSONから作成', 'import')}
          {btn('ログアウト', 'shared-logout')}
        </>,
      )}
      <section className="card">
        <h2>プロジェクト一覧</h2>
        {projects || empty('プロジェクトがありません。')}
      </section>
      <section className="card space">
        <h2>届いた招待</h2>
        {invitations || empty('現在、有効な招待はありません。')}
      </section>
      {processTemplateSection(workspace.processTemplates, 'shared-template-remove')}
    </>
  );
}

function SharingPage() {
  const allowed = managedRoles();
  const members = nonEmpty(
    requireSharing().members.map((member) => (
      <>
        <div className="list-row">
          <div>
            {member.email} {chip(roleName(member.role))}
          </div>
          {allowed.includes(member.role) ? (
            <>
              <div className="actions">
                {btn('権限を変更', 'shared-role', member.id)}
                {btn('共有を解除', 'shared-remove', member.id, 'danger')}
              </div>
            </>
          ) : (
            ''
          )}
        </div>
      </>
    )),
  );
  const invitations = nonEmpty(
    requireSharing().invitations.map((invitation) => (
      <>
        <div className="list-row">
          <div>
            {invitation.email} {chip(roleName(invitation.role))}
          </div>
          {allowed.includes(invitation.role) ? btn('招待を取り消す', 'shared-revoke', invitation.id) : ''}
        </div>
      </>
    )),
  );
  return (
    <>
      {head('', 'プロジェクト共有', p.name, btn('招待する', 'shared-invite', '', 'primary'))}
      <section className="card sharing-list">
        <h2>メンバー</h2>
        {members}
      </section>
      <section className="card space sharing-list">
        <h2>承認待ちの招待</h2>
        {invitations || empty('現在、有効な招待はありません。')}
      </section>
    </>
  );
}

function ProcessPage() {
  const canReorder = mayEdit() && p.phases.length > 1;
  const actions = (
    <>
      {btn('＋ 工程', 'edit-phase', '', 'primary')}
      {mayEdit() && p.phases.length ? btn('テンプレートとして保存', 'save-process-template') : ''}
    </>
  );
  return (
    <>
      {head(
        'PROCESS DESIGN',
        '開発プロセス',
        '工程の目的や手順を確認し、プロジェクトに合わせて工程を編集します。',
        actions,
      )}
      <section className="card" aria-labelledby="phase-list-title">
        <h2 id="phase-list-title">工程一覧</h2>
        {canReorder ? (
          <>
            <p id="phase-sort-help" className="muted">
              ハンドルをドラッグして並べ替えます。キーボードではハンドルにフォーカスして上下キーで移動できます。
            </p>
          </>
        ) : (
          ''
        )}
        {p.phases.length ? (
          <>
            <ol
              onPointerDown={startDrag}
              onPointerMove={moveDrag}
              onPointerUp={finishDrag}
              onPointerCancel={cancelDrag}
              onLostPointerCapture={cancelDrag}
              className="phase-list"
              role="list"
            >
              {nonEmpty(
                p.phases.map((phase, index) => (
                  <>
                    <li className="phase-row" data-phase-id={phase.id}>
                      {canReorder ? (
                        <>
                          <button
                            type="button"
                            className="phase-handle"
                            aria-label={`${index + 1}番目、${phase.name}の並べ替え`}
                            aria-describedby="phase-sort-help"
                            aria-keyshortcuts="ArrowUp ArrowDown"
                          >
                            <span aria-hidden="true"></span>
                          </button>
                        </>
                      ) : (
                        ''
                      )}
                      <button
                        type="button"
                        className="phase-select"
                        onClick={() => dispatchAction('phase', phase.id)}
                        data-action="phase"
                        data-id={phase.id}
                      >
                        <span className="phase-position" aria-hidden="true">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <strong>{phase.name}</strong>
                        {chip(phaseState(p, phase.id))}
                        <span className="phase-chevron" aria-hidden="true">
                          ›
                        </span>
                      </button>
                    </li>
                  </>
                )),
              )}
            </ol>
          </>
        ) : (
          empty('工程を追加してください')
        )}
      </section>
    </>
  );
}

function PhaseDetailPage() {
  const ph = p.phases.find((phase) => phase.id === selected);
  if (!ph) return <ProcessPage />;
  return (
    <>
      <div className="actions phase-back">{btn('← 工程一覧に戻る', 'phase-list')}</div>
      <section className="card phase-detail" aria-labelledby="phase-detail-title">
        <div className="page-head">
          <div>
            <div className="eyebrow">PHASE GUIDE</div>
            <h1 id="phase-detail-title" tabIndex={-1}>
              {ph.name} {chip(phaseState(p, ph.id))}
            </h1>
          </div>
          <div className="actions">
            {btn('編集', 'edit-phase', ph.id)}
            {btn('削除', 'delete-phase', ph.id, 'danger')}
          </div>
        </div>
        <div className="guide-block">
          <h2>目的 / WHY</h2>
          <p>{ph.why || '未設定'}</p>
        </div>
        <div className="guide-block">
          <h2>進め方 / HOW</h2>
          <p>{ph.how || '未設定'}</p>
        </div>
        <div className="guide-block">
          <h2>成果物 / OUTPUT</h2>
          <p>
            {ph.artifact || '指定なし'}
            {ph.outline ? (
              <>
                <br />
                <span className="muted">記載項目：{ph.outline}</span>
              </>
            ) : (
              ''
            )}
          </p>
          {nonEmpty(
            p.artifacts
              .filter((a) => a.phaseId === ph.id)
              .map((a) => (
                <>
                  <div className="list-row">
                    <span>
                      {a.name} {chip(a.status)}
                    </span>
                    {btn('編集', 'edit-artifact', a.id)}
                  </div>
                </>
              )),
          )}
          {btn('＋ 成果物', 'new-artifact', ph.id)}
          {phaseDocumentPanel(ph)}
        </div>
        <div className="guide-block">
          <h2>完了条件 / CHECK</h2>
          <p>{ph.check || '未設定'}</p>
        </div>
        <div className="guide-block">
          <h2>実行依存・検証関係</h2>
          <p>先行工程：{ph.depends.map(phaseName).join('、') || 'なし'}</p>
          <p>検証対象：{ph.verifies.map(phaseName).join('、') || 'なし'}</p>
        </div>
        <div className="guide-block">
          <h2>関連タスク</h2>
          {nonEmpty(
            p.tasks
              .filter((t) => t.phaseId === ph.id)
              .map((t) => (
                <>
                  <div className="list-row">
                    <span>
                      {t.name} {chip(t.status)}
                    </span>
                    {btn('編集', 'edit-task', t.id)}
                  </div>
                </>
              )),
          )}
          {btn('＋ タスク', 'new-task', ph.id)}
        </div>
      </section>
    </>
  );
}

function showPhaseList() {
  go('process');
  const card = [...document.querySelectorAll<HTMLElement>('.phase-select')].find(
    (button) => button.dataset.id === selected,
  );
  (card ?? $('#main')).focus();
}

interface PhaseDrag {
  handle: HTMLElement;
  source: HTMLElement;
  list: HTMLElement;
  pointerId: number;
  x: number;
  y: number;
  active?: boolean;
  frame?: number;
  target?: { row: HTMLElement; position: string } | null;
}
let phaseDrag: PhaseDrag | null = null;

function clearPhaseDrag() {
  const drag = phaseDrag;
  if (!drag) return;
  phaseDrag = null;
  if (drag.frame !== undefined) cancelAnimationFrame(drag.frame);
  drag.source.classList.remove('phase-dragging');
  drag.target?.row.removeAttribute('data-drop-position');
  if (drag.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
}

function updatePhaseDrop(drag: PhaseDrag) {
  const bounds = drag.list.getBoundingClientRect();
  let target;
  if (drag.x >= bounds.left && drag.x <= bounds.right && drag.y >= bounds.top && drag.y <= bounds.bottom) {
    const row = [...drag.list.children].find((item) => drag.y <= item.getBoundingClientRect().bottom);
    if (row instanceof HTMLElement) {
      const { top, height } = row.getBoundingClientRect();
      const position = drag.y < top + height / 2 ? 'before' : 'after';
      target = { row, position };
    }
  }
  if (drag.target?.row === target?.row && drag.target?.position === target?.position) return;
  drag.target?.row.removeAttribute('data-drop-position');
  drag.target = target;
  if (target) target.row.dataset.dropPosition = target.position;
}

function scrollPhaseDrag() {
  const drag = phaseDrag;
  if (!drag?.active) return;
  const { left, right } = drag.list.getBoundingClientRect();
  if (drag.x >= left && drag.x <= right && drag.y >= 0 && drag.y <= window.innerHeight) {
    const edge = 48;
    const speed = drag.y < edge ? -16 : drag.y > window.innerHeight - edge ? 16 : 0;
    if (speed) {
      window.scrollBy(0, speed);
      updatePhaseDrop(drag);
    }
  }
  drag.frame = requestAnimationFrame(scrollPhaseDrag);
}

async function savePhaseOrder(phases: Phase[], id: string) {
  if (phases === p.phases) return;
  try {
    await persist({ ...p, phases });
  } catch (caught) {
    const error = asError(caught);
    alert(error.message);
    return;
  }
  const row = [...document.querySelectorAll<HTMLElement>('.phase-row')].find(
    (item) => item.dataset.phaseId === id,
  );
  row?.querySelector<HTMLElement>('.phase-handle')?.focus();
}

function startDrag(event: React.PointerEvent<HTMLOListElement>) {
  const handle = (event.target as Element).closest<HTMLElement>('.phase-handle');
  if (!handle || phaseDrag || !event.isPrimary || event.button !== 0) return;
  const source = handle.closest<HTMLElement>('.phase-row');
  if (!source?.parentElement) return;
  phaseDrag = {
    handle,
    source,
    list: source.parentElement,
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
  };
  handle.setPointerCapture(event.pointerId);
}

function moveDrag(event: React.PointerEvent<HTMLOListElement>) {
  const drag = phaseDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (!drag.active) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    drag.active = true;
    drag.source.classList.add('phase-dragging');
    drag.frame = requestAnimationFrame(scrollPhaseDrag);
  }
  drag.x = event.clientX;
  drag.y = event.clientY;
  updatePhaseDrop(drag);
}

function finishDrag(event: React.PointerEvent<HTMLOListElement>) {
  const drag = phaseDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (drag.active) {
    drag.x = event.clientX;
    drag.y = event.clientY;
    updatePhaseDrop(drag);
  }
  const target = drag.target;
  const id = drag.source.dataset.phaseId ?? '';
  clearPhaseDrag();
  if (!target) return;
  const before = target.position === 'before' ? target.row : target.row.nextElementSibling;
  savePhaseOrder(moveItemBefore(p.phases, id, (before as HTMLElement | null)?.dataset.phaseId ?? null), id);
}

function cancelDrag(event: React.PointerEvent<HTMLOListElement>) {
  if (phaseDrag?.pointerId === event.pointerId) clearPhaseDrag();
}
window.addEventListener('blur', clearPhaseDrag);
document.addEventListener('keydown', (event) => {
  if (phaseDrag && event.key === 'Escape') {
    clearPhaseDrag();
    return;
  }
  if (phaseDrag || !(event.target as Element).closest<HTMLElement>('.phase-handle')) return;
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  const id = (event.target as Element).closest<HTMLElement>('.phase-row')?.dataset.phaseId;
  if (!id) return;
  savePhaseOrder(moveItem(p.phases, id, event.key === 'ArrowUp' ? -1 : 1), id);
});

function TasksPage() {
  const ts = p.tasks.filter((t) => !filter || t.phaseId === filter);
  return (
    <>
      {head(
        'WORK BREAKDOWN',
        'タスク・WBS',
        '工程に紐づく作業を担当者・期日・進捗で管理します。',
        btn('＋ タスク', 'new-task', filter || selected || '', 'primary'),
      )}
      <section className="card">
        <div className="page-head">
          <div className="actions">
            {btn('一覧', 'task-view', 'table', taskView === 'table' ? 'primary' : '')}
            {btn('ボード', 'task-view', 'board', taskView === 'board' ? 'primary' : '')}
          </div>
          <label>
            工程フィルター
            <select
              id="filter"
              value={filter}
              onChange={(event) => {
                filter = event.currentTarget.value;
                render();
              }}
            >
              <option value="">すべて</option>
              {nonEmpty(
                p.phases.map((ph) => (
                  <>
                    <option value={ph.id}>{ph.name}</option>
                  </>
                )),
              )}
            </select>
          </label>
        </div>
        {taskView === 'table' ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>タスク名</th>
                    <th>工程</th>
                    <th>担当者</th>
                    <th>開始日</th>
                    <th>終了日</th>
                    <th>状態</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {nonEmpty(
                    ts.map((t) => (
                      <>
                        <tr>
                          <td>{t.name}</td>
                          <td>{phaseName(t.phaseId)}</td>
                          <td>{t.owner || '未割当'}</td>
                          <td>{t.start || '—'}</td>
                          <td>{t.end || '—'}</td>
                          <td>{chip(t.status)}</td>
                          <td>
                            {btn('編集', 'edit-task', t.id)} {btn('削除', 'delete-task', t.id, 'danger')}
                          </td>
                        </tr>
                      </>
                    )),
                  )}
                </tbody>
              </table>
            </div>
            {ts.length ? '' : empty('タスクがありません')}
          </>
        ) : (
          <>
            <div className="kanban">
              {nonEmpty(
                statuses.map((s) => (
                  <>
                    <div className="lane">
                      <h3>
                        {s} ({ts.filter((t) => t.status === s).length})
                      </h3>
                      {nonEmpty(
                        ts
                          .filter((t) => t.status === s)
                          .map((t) => (
                            <>
                              <button
                                className="task-card"
                                disabled={!mayEdit()}
                                onClick={() => dispatchAction('edit-task', t.id)}
                                data-action="edit-task"
                                data-id={t.id}
                              >
                                <strong>{t.name}</strong>
                                <div className="muted">
                                  {phaseName(t.phaseId)} · {t.owner || '未割当'}
                                </div>
                                <div className="muted">{t.end || '期日なし'}</div>
                              </button>
                            </>
                          )),
                      )}
                    </div>
                  </>
                )),
              )}
            </div>
          </>
        )}
      </section>
    </>
  );
}
const day = (s: string) => Date.parse(s) / 86400000;
function SchedulePage() {
  const ts = p.tasks.filter((t) => t.start && t.end),
    sorted = [...ts].sort((a, b) => a.start.localeCompare(b.start));
  const min = ts.length ? Math.min(...ts.map((t) => day(t.start))) : day(dateOffset(0)),
    max = ts.length ? Math.max(...ts.map((t) => day(t.end))) + 1 : min + 7,
    span = Math.max(7, max - min);
  const fmt = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
  return (
    <>
      {head(
        'TIMELINE',
        'スケジュール',
        '日付付きのタスクをガントチャートで表示。バーを押すと編集できます。',
        btn('タスクを編集', 'nav', 'tasks', 'primary'),
      )}
      <section className="card">
        <h2>ガントチャート</h2>
        {ts.length ? (
          <>
            <div className="table-wrap">
              <div className="gantt">
                <div className="muted">タスク / 担当</div>
                <div className="date-axis">
                  {nonEmpty(
                    [0, 0.25, 0.5, 0.75, 1].map((f) => (
                      <>
                        <span>{fmt(min + Math.floor((span - 1) * f))}</span>
                      </>
                    )),
                  )}
                </div>
                {nonEmpty(
                  sorted.map((t) => (
                    <>
                      <div className="gantt-label">
                        {t.name}
                        <div className="muted">{t.owner || '未割当'}</div>
                      </div>
                      <div className="timeline">
                        <button
                          className={`period ${t.status === '完了' ? 'done' : t.status === 'レビュー待ち' ? 'review' : ''}`}
                          style={{
                            left: (100 * (day(t.start) - min)) / span + '%',
                            width: (100 * (day(t.end) - day(t.start) + 1)) / span + '%',
                          }}
                          disabled={!mayEdit()}
                          onClick={() => dispatchAction('edit-task', t.id)}
                          data-action="edit-task"
                          data-id={t.id}
                          aria-label={t.name + ' ' + t.start + '〜' + t.end}
                          title={t.start + '〜' + t.end}
                        ></button>
                      </div>
                    </>
                  )),
                )}
              </div>
            </div>
          </>
        ) : (
          empty('開始日・終了日を両方設定したタスクがありません')
        )}
        <h2 className="space">未スケジュール ({p.tasks.length - ts.length})</h2>
        {nonEmpty(
          p.tasks
            .filter((t) => !t.start || !t.end)
            .map((t) => (
              <>
                <div className="list-row">
                  {t.name}
                  {btn('日程設定', 'edit-task', t.id)}
                </div>
              </>
            )),
        ) || empty('全タスクに日程が設定されています')}
      </section>
    </>
  );
}
function ArtifactsPage() {
  return (
    <>
      {head(
        'DELIVERABLES',
        '成果物',
        'Markdownによる作成、外部ストレージへの参照リンク、承認状態を管理します。',
        <>
          {btn('自動生成', 'nav', 'documents')}
          {btn('＋ 成果物', 'new-artifact', selected || '', 'primary')}
        </>,
      )}
      <div className="stack">
        {nonEmpty(
          p.artifacts.map((a) => (
            <>
              <section className="card">
                <div className="page-head">
                  <div>
                    <div className="eyebrow">{phaseName(a.phaseId)}</div>
                    <h2>
                      {a.name} {chip(a.status)}
                    </h2>
                    <p className="muted">
                      {providers[a.provider]} · {taskName(a.taskId)}
                    </p>
                  </div>
                  <div className="actions">
                    {btn('編集', 'edit-artifact', a.id)}
                    {btn('MD出力', 'export-md', a.id)}
                    {btn('削除', 'delete-artifact', a.id, 'danger')}
                  </div>
                </div>
                {safeUrl(a.url) ? (
                  <>
                    <p>
                      <a href={safeUrl(a.url)} target="_blank" rel="noopener noreferrer">
                        外部成果物を開く
                      </a>
                    </p>
                  </>
                ) : (
                  ''
                )}
                <div className="artifact-body">{a.body || '（本文なし）'}</div>
                {a.related.length ? (
                  <>
                    <p className="muted space">関連成果物：{a.related.map(artifactName).join('、')}</p>
                  </>
                ) : (
                  ''
                )}
              </section>
            </>
          )),
        ) || empty('成果物がありません')}
      </div>
    </>
  );
}
function QualityPage() {
  const pairs = p.phases.flatMap((ph) => ph.verifies.map((id) => [phaseName(id), ph.name]));
  return (
    <>
      {head(
        'VERIFICATION',
        '品質・検証',
        'V字モデルの対応関係、成果物の承認状況、依存関係の警告を確認します。',
        btn('テスト管理・報告書', 'nav', 'documents', 'primary'),
      )}
      <div className="split">
        <section className="card">
          <h2>設計・テストの検証関係</h2>
          <div className="vmodel">
            {nonEmpty(
              pairs.map(([a, b]) => (
                <>
                  <div className="vpair">
                    <div className="vnode">{a}</div>
                    <div className="vline">← 検証</div>
                    <div className="vnode">{b}</div>
                  </div>
                </>
              )),
            ) || empty('検証関係がありません')}
          </div>
          <h2 className="space">依存関係の警告</h2>
          {nonEmpty(
            warnings(p).map((w) => (
              <>
                <div className="notice">{w}</div>
              </>
            )),
          ) || empty('警告なし')}
        </section>
        <section className="card">
          <h2>未承認の成果物</h2>
          {nonEmpty(
            p.artifacts
              .filter((a) => a.status !== '承認済')
              .map((a) => (
                <>
                  <div className="list-row">
                    <div>
                      {a.name}
                      <div className="muted">
                        {phaseName(a.phaseId)} {chip(a.status)}
                      </div>
                    </div>
                    {btn('確認', 'edit-artifact', a.id)}
                  </div>
                </>
              )),
          ) || empty('未承認成果物なし')}
          <p className="muted space">
            承認状態は利用者が手動で設定します。権限管理・正式な承認履歴は未実装です。
          </p>
        </section>
      </div>
    </>
  );
}
function SettingsPage() {
  return (
    <>
      {head('WORKSPACE SETTINGS', '設定・外部連携', '保存先とJSONバックアップを管理できます。')}
      <div className="stack">
        <section className="card">
          <h2>プロジェクト</h2>
          <div className="setting-row">
            <div>
              <strong>{p.name}</strong>
              <div className="muted">現在のワークスペース</div>
            </div>
            {btn('名称変更', 'rename')}
          </div>
          <div className="setting-row">
            <div>
              <strong>新しいプロジェクト</strong>
              <div className="muted">標準ウォーターフォール・V字モデル・空の定義から開始</div>
            </div>
            {btn('作成', 'new-project', '', 'primary')}
          </div>
          <div className="setting-row">
            <div>
              <strong>JSONバックアップ</strong>
              <div className="muted">全工程・タスク・成果物を移行・復元</div>
            </div>
            <div className="actions">
              {loadError ? btn('原本を退避', 'rescue-original') : btn('出力', 'export')}
              {btn('読み込み', 'import')}
            </div>
          </div>
        </section>
        <section className="card">
          <h2>外部サービス参照</h2>
          <p className="muted">
            現在はURLの登録・外部ファイルを開く機能のみ。OAuth、APIによるファイル作成・同期は未実装です。
          </p>
          {nonEmpty(
            Object.entries(providers)
              .filter(([k]) => k !== 'local')
              .map(([k, v]) => (
                <>
                  <div className="setting-row">
                    <strong>{v}</strong>
                    <span className="chip">URL参照のみ</span>
                  </div>
                </>
              )),
          )}
        </section>
        {sharedMode ? '' : localProcessTemplateSection()}
        <section className="card">
          <h2>OSS情報</h2>
          <p>WD Studio v0.1.4 / MIT License</p>
          <p className="muted">
            Waterfall Development Studio（WDS）は、統合的ウォーターフォール開発ツールです。
          </p>
        </section>
      </div>
    </>
  );
}
const opts = (arr: { id: string; name: string }[]) => arr.map((x) => [x.id, x.name]);
const simple = (arr: string[]) => arr.map((x) => [x, x]);
function textFields(form: FormData) {
  return Object.fromEntries(Array.from(form, ([key, value]) => [key, String(value)] as const));
}
type SaveDialog = (form: FormData) => unknown;
type DraftControl = (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) & {
  options?: HTMLOptionsCollection;
  multiple?: boolean;
};
const editor = (title: string, body: ReactNode, save: SaveDialog | null) => ({ title, body, save });
type Comparison = { mine: unknown; label: string; mineText?: string };
type DialogState = {
  generation?: number;
  backupStarted?: boolean;
  build: (project: Project) => ReturnType<typeof editor>;
  recipe?: { kind: string; args: string[] };
  base: ReturnType<typeof draftValues>;
  projectName: string;
  conflicts: Map<string, Comparison>;
  decisions: Map<string, string>;
  needsLatest: boolean;
  recoveryFields?: Map<string, unknown>;
  recoveryLabels?: Map<string, string>;
};
let dialogDraft: DialogState | undefined;
function openDialog(
  build: (project: import('./core.mjs').Project) => ReturnType<typeof editor>,
  recipe?: { kind: string; args: string[] },
) {
  const { title, body, save } = build(p);
  $('#dialogTitle').textContent = title;
  mountFields(body);
  $('#dialogError').textContent = '';
  dialogSave = save;
  dialogDraft = {
    build,
    recipe,
    base: draftValues(draftControls()),
    projectName: p.name,
    conflicts: new Map(),
    decisions: new Map(),
    needsLatest: false,
  };
  $('#dialog').showModal();
  syncDraftActions();
}
function phaseEdit(p: Project, id: string) {
  const old = p.phases.find((x) => x.id === id),
    x = old ?? {
      id: uid(),
      name: '',
      why: '',
      how: '',
      artifact: '',
      outline: '',
      check: '',
      depends: [],
      verifies: [],
    },
    others = opts(p.phases.filter((y) => y.id !== x.id));
  if (id && !old) throw Error('編集対象は最新版で削除されています。入力はJSONに退避できます。');
  return editor(
    old ? '工程を編集' : '工程を追加',
    <>
      {inp('name', '工程名', x.name, 'text', true)}
      {area('why', '目的', x.why)}
      {area('how', '手順・解説', x.how)}
      {inp('artifact', '標準成果物名', x.artifact)}
      {area('outline', '記載項目（／区切り）', x.outline)}
      {area('check', '完了条件', x.check)}
      {select('depends', '先行工程（複数選択可）', others, x.depends, true)}
      {select('verifies', '検証対象工程（複数選択可）', others, x.verifies, true)}
    </>,
    async (f) => {
      const next = {
        ...x,
        ...textFields(f),
        depends: f.getAll('depends').map(String),
        verifies: f.getAll('verifies').map(String),
      };
      selected = x.id;
      await persist({
        ...p,
        phases: old ? p.phases.map((y) => (y.id === x.id ? next : y)) : [...p.phases, next],
      });
    },
  );
}
function taskEdit(p: Project, id: string, phid: string) {
  if (!p.phases.length) throw Error('先に工程を追加してください');
  const old = p.tasks.find((x) => x.id === id),
    x = old ?? {
      id: uid(),
      phaseId: phid || p.phases[0].id,
      name: '',
      owner: '',
      status: '未着手',
      start: '',
      end: '',
      notes: '',
      depends: [],
    };
  const phases =
    old && p.artifacts.some((a) => a.taskId === x.id)
      ? p.phases.filter((ph: Phase) => ph.id === x.phaseId)
      : p.phases;
  if (id && !old) throw Error('編集対象は最新版で削除されています。入力はJSONに退避できます。');
  return editor(
    old ? 'タスクを編集' : 'タスクを追加',
    <>
      {inp('name', 'タスク名', x.name, 'text', true)}
      {select('phaseId', '工程', opts(phases), x.phaseId)}
      <div className="form-grid">
        {inp('owner', '担当者', x.owner)}
        {select('status', '状態', simple(statuses), x.status)}
        {inp('start', '開始日', x.start, 'date')}
        {inp('end', '終了日', x.end, 'date')}
      </div>
      {area('notes', 'メモ・作業手順', x.notes)}
      {select(
        'depends',
        '先行タスク（複数選択可）',
        opts(p.tasks.filter((y) => y.id !== x.id)),
        x.depends,
        true,
      )}
    </>,
    async (f) => {
      const next = { ...x, ...textFields(f), depends: f.getAll('depends').map(String) };
      await persist({
        ...p,
        tasks: old ? p.tasks.map((y) => (y.id === x.id ? next : y)) : [...p.tasks, next],
      });
    },
  );
}
function artifactEdit(p: Project, id: string, phid: string) {
  if (!p.phases.length) throw Error('先に工程を追加してください');
  const old = p.artifacts.find((a) => a.id === id),
    ph = p.phases.find((x) => x.id === (old?.phaseId || phid)) ?? p.phases[0],
    x = old ?? {
      id: uid(),
      phaseId: ph.id,
      taskId: '',
      name: ph.artifact || '',
      status: '下書き',
      body: ph.outline
        ? `# ${ph.artifact}\n\n${ph.outline
            .split('／')
            .map((s: string) => `## ${s}\n\n`)
            .join('\n')}`
        : '',
      provider: 'local',
      url: '',
      related: [],
    };
  if (id && !old) throw Error('編集対象は最新版で削除されています。入力はJSONに退避できます。');
  return editor(
    old ? '成果物を編集' : '成果物を追加',
    <>
      <p className="muted">工程：{ph.name}</p>
      {inp('name', '成果物名', x.name, 'text', true)}
      {select(
        'taskId',
        '関連タスク',
        [['', 'なし'], ...opts(p.tasks.filter((t) => t.phaseId === ph.id))],
        x.taskId,
      )}
      {select('status', '承認状態', simple(artifactStatuses), x.status)}
      {select('provider', '保存先・参照先', Object.entries(providers), x.provider)}
      {inp('url', '外部URL（任意）', x.url, 'url')}
      {area('body', 'Markdown本文', x.body, 'body')}
      {select(
        'related',
        '関連成果物（複数選択可）',
        opts(p.artifacts.filter((a) => a.id !== x.id)),
        x.related,
        true,
      )}
    </>,
    async (f) => {
      const next = { ...x, ...textFields(f), related: f.getAll('related').map(String) };
      await persist({
        ...p,
        artifacts: old ? p.artifacts.map((a) => (a.id === x.id ? next : a)) : [...p.artifacts, next],
      });
    },
  );
}

const resetResult = (t: Project['testCases'][number]) => ({
  ...t,
  status: '未実施',
  actual: '',
  executedOn: '',
  defect: '',
});
const nextCode = (items: { code: string }[], prefix: string) => {
  let n = 1;
  while (items.some((x) => x.code === prefix + String(n).padStart(3, '0'))) n++;
  return prefix + String(n).padStart(3, '0');
};
function DocumentsPage() {
  const summary = testSummary(p),
    { counts, total, executed, coverage, passRate, uncovered } = summary;
  return (
    <>
      {head(
        'REQUIREMENTS & TESTS',
        '文書生成・機能・テスト',
        '共通データから文書を生成し、機能とテストの情報を管理します。',
        <>
          {btn('＋ 機能', 'new-feature', '', 'primary')}
          {btn('＋ テストケース', 'new-case')}
        </>,
      )}
      {reportCatalog()}
      <section className="card space">
        <div className="page-head">
          <div>
            <h2>機能一覧</h2>
            <p className="muted">要件定義で登録する機能と受入条件。機能IDをテストケースから参照します。</p>
          </div>
          {btn('＋ 機能', 'new-feature')}
        </div>
        {p.features.length ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>機能ID・名称</th>
                    <th>利用者・概要</th>
                    <th>受入条件</th>
                    <th>優先度</th>
                    <th>ケース数</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {nonEmpty(
                    p.features.map((f) => (
                      <>
                        <tr>
                          <td>
                            <strong>
                              {f.code} · {f.name}
                            </strong>
                          </td>
                          <td>
                            {f.actor}
                            <div className="muted">{f.description}</div>
                          </td>
                          <td>{f.acceptance || '未設定'}</td>
                          <td>{f.priority}</td>
                          <td>{p.testCases.filter((t) => t.featureId === f.id).length}</td>
                          <td>
                            <div className="actions">
                              {btn('編集', 'edit-feature', f.id)}
                              {btn('削除', 'delete-feature', f.id, 'danger')}
                            </div>
                          </td>
                        </tr>
                      </>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          empty('機能を登録してください')
        )}
      </section>
      <section className="card space">
        <div className="page-head">
          <div>
            <h2>テスト計画</h2>
            <p className="muted">テストケースとスケジュールは登録済みデータから取得します。</p>
          </div>
          {btn('計画条件を編集', 'edit-plan')}
        </div>
        <div className="doc-grid">
          {nonEmpty(
            [
              ['テスト環境', 'environment'],
              ['実施方針', 'approach'],
              ['終了条件', 'criteria'],
            ].map(([n, k]) => (
              <>
                <div className="doc-tile">
                  <strong>{n}</strong>
                  <p className="muted">{p.testPlan[k as keyof Project['testPlan']] || '未設定（要確認）'}</p>
                </div>
              </>
            )),
          )}
        </div>
      </section>
      <section className="card space">
        <div className="page-head">
          <div>
            <h2>テストケース・実施結果</h2>
            <p className="muted">合格率は合格・不合格のみを分母にします。未実施・実施不能は別集計です。</p>
          </div>
          {btn('＋ ケース', 'new-case', '', 'primary')}
        </div>
        <div className="doc-grid metrics-test">
          {nonEmpty(
            [
              ['合格', counts['合格']],
              ['不合格', counts['不合格']],
              ['未実施', counts['未実施']],
              ['実施不能', counts['実施不能']],
              ['合格率', passRate === null ? '—' : passRate + '%'],
              ['機能へのケース登録率', coverage === null ? '—' : coverage + '%'],
            ].map(([n, v]) => (
              <>
                <div className="doc-tile">
                  <span className="muted">{n}</span>
                  <div className="test-number">{v}</div>
                </div>
              </>
            )),
          )}
        </div>
        {uncovered.length ? (
          <>
            <p className="notice space">
              ケース未登録：{uncovered.map((f) => f.code + ' ' + f.name).join('、')}
            </p>
          </>
        ) : (
          ''
        )}
        {total ? (
          <>
            <div className="table-wrap space">
              <table>
                <thead>
                  <tr>
                    <th>ケースID・名称</th>
                    <th>機能・レベル</th>
                    <th>期待結果</th>
                    <th>担当</th>
                    <th>判定・実績</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {nonEmpty(
                    p.testCases.map((t) => (
                      <>
                        <tr>
                          <td>
                            <strong>
                              {t.code} · {t.name}
                            </strong>
                          </td>
                          <td>
                            {p.features.find((f) => f.id === t.featureId)?.code} · {t.level}
                          </td>
                          <td>{t.expected}</td>
                          <td>{t.owner || '未割当'}</td>
                          <td>
                            <span
                              className={`chip ${t.status === '合格' ? 'done' : t.status === '不合格' ? 'review' : ''}`}
                            >
                              {t.status}
                            </span>
                            <div className="muted">
                              {t.actual} {t.executedOn}
                            </div>
                          </td>
                          <td>
                            <div className="actions">
                              {btn('結果記録', 'case-result', t.id, 'primary')}
                              {btn('編集', 'edit-case', t.id)}
                              {btn('削除', 'delete-case', t.id, 'danger')}
                            </div>
                          </td>
                        </tr>
                      </>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          empty('テストケースを登録してください')
        )}
      </section>
    </>
  );
}
function reportCatalog() {
  return (
    <>
      <section className="card">
        <div className="page-head">
          <div>
            <h2>
              成果物カタログ <span className="muted">{Object.keys(reportDefs).length}種類</span>
            </h2>
            <p className="muted">登録した共通データを再利用。Markdownとして出力・保存できます。</p>
          </div>
          {btn('共通データを登録', 'nav', 'data', 'primary')}
        </div>
        <div className="category-tabs">
          {nonEmpty(
            Object.entries(documentGroups).map(([k, v]) =>
              btn(v, 'report-group', k, reportGroup === k ? 'primary' : ''),
            ),
          )}
        </div>
        <div className="doc-grid space">
          {nonEmpty(
            Object.entries(reportDefs)
              .filter(([k, v]) => v[1] === reportGroup)
              .map(([k, v]) => (
                <>
                  <div className="doc-tile">
                    <h3>{v[0]}</h3>
                    <div className="actions">
                      {btn('プレビュー・保存', 'generate-document', k, 'primary')}
                      {btn('MD出力', 'download-document', k)}
                    </div>
                  </div>
                </>
              )),
          )}
        </div>
        <p className="muted space">図はMermaid形式で出力します。未入力の情報は推測せず、承認は手動です。</p>
      </section>
    </>
  );
}
function phaseDocumentPanel(ph: Phase) {
  const kinds = documentsForPhase(ph);
  return kinds.length ? (
    <>
      <div className="space">
        <h3>登録データから作る成果物</h3>
        <div className="actions">
          {btn('必要なデータを登録', 'phase-data', ph.id, 'primary')}
          {ph.id === 'p1' ? btn('機能を登録', 'nav', 'documents') : ''}
        </div>
        <div className="phase-doc-list">
          {nonEmpty(
            kinds.map((k) => (
              <>
                <div className="list-row">
                  <span>{documentKinds[k]}</span>
                  {btn('自動生成', 'phase-document', k)}
                </div>
              </>
            )),
          )}
        </div>
      </div>
    </>
  ) : (
    ''
  );
}
function openPhaseData(id: string) {
  const ph = p.phases.find((x) => x.id === id);
  if (!ph) return;
  const k = documentsForPhase(ph)[0],
    group = reportDefs[k]?.[1];
  if (group === 'testing') {
    reportGroup = 'testing';
    go('documents');
    return;
  }
  dataGroup = group || 'planning';
  recordKind = Object.keys(recordDefs).find((k) => recordDefs[k].group === dataGroup) || '';
  go('data');
}
function assertUnreferenced(target: string, id: string) {
  const refs = referenceUsers(p, target, id);
  if (refs.length) throw Error('先に関連付けを解除してください：' + refs.join('、'));
}
function DataPage() {
  const kinds = Object.entries(recordDefs).filter(([k, d]) => d.group === dataGroup);
  const d = recordDefs[recordKind];
  const rows = d ? recordList(p, recordKind) : [];
  return (
    <>
      {head(
        'SHARED PROJECT DATA',
        '設計・管理データ',
        '一度登録した情報を複数の成果物で再利用します。',
        btn('文書生成', 'nav', 'documents', 'primary'),
      )}
      <section className="card">
        <div className="page-head">
          <div>
            <h2>プロジェクト共通情報</h2>
            <p className="muted">計画書・要件定義書・設計書・リリース計画書で共通利用。</p>
          </div>
          {btn('共通情報を編集', 'project-info')}
        </div>
        <div className="doc-grid">
          {nonEmpty(
            projectFields
              .filter(([k]) => ['purpose', 'scope', 'architecture', 'releaseDate'].includes(k))
              .map(([k, l]) => (
                <>
                  <div className="doc-tile">
                    <strong>{l}</strong>
                    <p className="muted">{p.projectInfo[k] || '未設定（要確認）'}</p>
                  </div>
                </>
              )),
          )}
        </div>
      </section>
      <section className="card space">
        <h2>工程別の登録データ</h2>
        <div className="category-tabs">
          {nonEmpty(
            Object.entries(documentGroups).map(([k, v]) =>
              btn(v, 'data-group', k, dataGroup === k ? 'primary' : ''),
            ),
          )}
        </div>
        {dataGroup === 'requirements' || dataGroup === 'testing' ? (
          <>
            <p className="muted space">
              機能・受入条件、テストケース・実績は専用画面で管理します。{' '}
              {btn('機能・テストを管理', 'nav', 'documents')}
            </p>
          </>
        ) : (
          ''
        )}
        <div className="category-tabs space">
          {nonEmpty(
            kinds.map(([k, v]) =>
              btn(
                v.name + ' (' + recordList(p, k).length + ')',
                'record-kind',
                k,
                recordKind === k ? 'primary' : '',
              ),
            ),
          )}
        </div>
        {d ? (
          <>
            <div className="page-head space">
              <div>
                <h2>{d.name}一覧</h2>
                <p className="muted">関連先はIDで保存され、名称を変更しても参照は維持されます。</p>
              </div>
              {btn('＋ ' + d.name, 'new-record', recordKind, 'primary')}
            </div>
            {rows.length ? (
              <>
                <div className="table-wrap shared-table">
                  <table>
                    <thead>
                      <tr>
                        <th>ID・名称</th>
                        {nonEmpty(
                          d.fields.map(([, l]) => (
                            <>
                              <th>{l}</th>
                            </>
                          )),
                        )}
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nonEmpty(
                        rows.map((r, i) => (
                          <>
                            <tr>
                              <td>
                                <strong>{r.code + ' ' + r.name}</strong>
                              </td>
                              {nonEmpty(
                                d.fields.map(([f, , t]) => (
                                  <>
                                    <td>
                                      {t?.startsWith('@')
                                        ? recordLabel(p, t.slice(1), r[f])
                                        : r[f] || '未設定'}
                                    </td>
                                  </>
                                )),
                              )}
                              <td>
                                <div className="actions">
                                  {btn('編集', 'edit-record', r.id)}
                                  {btn('削除', 'delete-record', r.id, 'danger')}
                                  {['business', 'release'].includes(recordKind) ? (
                                    <>
                                      {btn('↑', 'record-up', r.id)}
                                      {btn('↓', 'record-down', r.id)}
                                    </>
                                  ) : (
                                    ''
                                  )}
                                </div>
                              </td>
                            </tr>
                          </>
                        )),
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              empty('データがありません。登録してください。')
            )}
          </>
        ) : (
          ''
        )}
      </section>
      <section className="card space">
        <h2>この工程の成果物</h2>
        <div className="doc-grid">
          {nonEmpty(
            Object.entries(reportDefs)
              .filter(([k, v]) => v[1] === dataGroup)
              .map(([k, v]) => (
                <>
                  <div className="doc-tile">
                    <h3>{v[0]}</h3>
                    {btn('自動生成', 'generate-document', k, 'primary')}{' '}
                    {btn('MD出力', 'download-document', k)}
                  </div>
                </>
              )),
          )}
        </div>
      </section>
    </>
  );
}
function projectInfoEdit(p: Project) {
  return editor(
    'プロジェクト共通情報',
    nonEmpty(
      projectFields.map(([k, l, t]) =>
        t === 'date' ? inp(k, l, p.projectInfo[k], 'date') : area(k, l, p.projectInfo[k]),
      ),
    ),
    (f) => persist({ ...p, projectInfo: { ...p.projectInfo, ...textFields(f) } }),
  );
}
function recordEdit(p: Project, kind: string, id: string) {
  const d = recordDefs[kind];
  if (!d) throw Error('データ種別が不正です');
  const rows = recordList(p, kind),
    old = rows.find((r) => r.id === id),
    x = old ?? {
      id: uid(),
      code: nextCode(rows, d.prefix),
      name: '',
      ...Object.fromEntries(d.fields.map(([k, , t]) => [k, t === 'cardinality' ? cardinalities[0] : ''])),
    };
  if (id && !old) throw Error('編集対象は最新版で削除されています。入力はJSONに退避できます。');
  return editor(
    (old ? '編集：' : '登録：') + d.name,
    <>
      {inp('code', '管理番号', x.code, 'text', true)}
      {inp('name', '名称', x.name, 'text', true)}
      {nonEmpty(
        d.fields.map(([k, l, t]) =>
          t?.startsWith('@')
            ? select(
                k,
                l,
                [['', '未設定'], ...recordList(p, t.slice(1)).map((r) => [r.id, r.code + ' ' + r.name])],
                x[k],
              )
            : t === 'cardinality'
              ? select(k, l, simple(cardinalities), x[k])
              : t === 'date'
                ? inp(k, l, x[k], 'date')
                : area(k, l, x[k]),
        ),
      )}
    </>,
    async (f) => {
      const n = { ...x, ...textFields(f) };
      await persist({
        ...p,
        records: { ...p.records, [kind]: old ? rows.map((r) => (r.id === id ? n : r)) : [...rows, n] },
      });
    },
  );
}
function featureEdit(p: Project, id: string) {
  const old = p.features.find((x) => x.id === id),
    x = old ?? {
      id: uid(),
      code: nextCode(p.features, 'F-'),
      name: '',
      actor: '',
      description: '',
      acceptance: '',
      priority: '中',
    };
  if (id && !old) throw Error('編集対象は最新版で削除されています。入力はJSONに退避できます。');
  return editor(
    old ? '機能を編集' : '機能を追加',
    <>
      {inp('code', '機能ID', x.code, 'text', true)}
      {inp('name', '機能名', x.name, 'text', true)}
      {inp('actor', '利用者', x.actor)}
      {area('description', '機能概要', x.description)}
      {area('acceptance', '受入条件', x.acceptance)}
      {select('priority', '優先度', simple(['高', '中', '低']), x.priority)}
    </>,
    async (f) => {
      const n = { ...x, ...textFields(f) };
      const changed =
        old &&
        ['name', 'actor', 'description', 'acceptance'].some((k) => Reflect.get(old, k) !== Reflect.get(n, k));
      if (
        changed &&
        p.testCases.some((t) => t.featureId === id && t.status !== '未実施') &&
        !confirm('仕様変更に伴い関連ケースの現在の実施結果を未実施に戻しますか？ 過去の文書は変更しません。')
      )
        throw Error('変更を中止しました');
      await persist({
        ...p,
        features: old ? p.features.map((y) => (y.id === id ? n : y)) : [...p.features, n],
        testCases: changed ? p.testCases.map((t) => (t.featureId === id ? resetResult(t) : t)) : p.testCases,
      });
    },
  );
}
function caseEdit(p: Project, id: string) {
  if (!p.features.length) throw Error('先に機能を登録してください');
  const old = p.testCases.find((t) => t.id === id),
    x = old ?? {
      id: uid(),
      code: nextCode(p.testCases, 'TC-'),
      featureId: p.features[0].id,
      level: 'システム',
      name: '',
      steps: '',
      expected: '',
      owner: '',
      status: '未実施',
      actual: '',
      executedOn: '',
      defect: '',
    };
  if (id && !old) throw Error('編集対象は最新版で削除されています。入力はJSONに退避できます。');
  return editor(
    old ? 'テストケースを編集' : 'テストケースを追加',
    <>
      {inp('code', 'ケースID', x.code, 'text', true)}
      {inp('name', '名称', x.name, 'text', true)}
      {select(
        'featureId',
        '対象機能',
        p.features.map((f) => [f.id, f.code + ' ' + f.name]),
        x.featureId,
      )}
      {select('level', 'テストレベル', simple(testLevels), x.level)}
      {area('steps', '実施手順・入力データ', x.steps)}
      {area('expected', '期待結果（必須）', x.expected)}
      {inp('owner', '担当者', x.owner)}
    </>,
    async (f) => {
      let n = { ...x, ...textFields(f) };
      if (
        old &&
        old.status !== '未実施' &&
        ['featureId', 'level', 'name', 'steps', 'expected'].some(
          (k) => Reflect.get(old, k) !== Reflect.get(n, k),
        )
      ) {
        if (!confirm('ケース変更のため実施結果を未実施に戻しますか？')) throw Error('変更を中止しました');
        n = resetResult(n);
      }
      await persist({
        ...p,
        testCases: old ? p.testCases.map((t) => (t.id === id ? n : t)) : [...p.testCases, n],
      });
    },
  );
}
function resultEdit(p: Project, id: string) {
  const t = p.testCases.find((x) => x.id === id);
  if (!t) throw Error('ケースがありません');
  return editor(
    'テスト結果を記録',
    <>
      <p>
        <strong>{t.code + ' ' + t.name}</strong>
      </p>
      <p className="muted">
        手順：{t.steps}
        <br />
        期待結果：{t.expected}
      </p>
      {select('status', '判定', simple(testStatuses), t.status)}
      {area('actual', '実績・観察結果（実施時必須）', t.actual)}
      {inp('executedOn', '実施日（実施時必須）', t.executedOn || dateOffset(0), 'date')}
      {area('defect', '不具合ID・残課題・備考', t.defect)}
    </>,
    async (f) => {
      let n = { ...t, ...textFields(f) };
      if (n.status === '未実施') n = resetResult(n);
      await persist({ ...p, testCases: p.testCases.map((y) => (y.id === id ? n : y)) });
    },
  );
}
function planEdit(p: Project) {
  return editor(
    'テスト計画の条件',
    <>
      {area('environment', '環境・テストデータ', p.testPlan.environment)}
      {area('approach', '実施方針・対象外', p.testPlan.approach)}
      {area('criteria', '終了条件・残存不具合の扱い', p.testPlan.criteria)}
    </>,
    (f) => persist({ ...p, testPlan: { ...p.testPlan, ...textFields(f) } }),
  );
}
function generateEdit(p: Project, kind: string, phaseId = '') {
  if (!p.phases.length) throw Error('成果物として保存するには先に工程を追加してください。MD出力は可能です。');
  const name = documentKinds[kind],
    body = generateDocument(p, kind),
    preferred =
      p.phases.find((ph: Phase) => ph.id === phaseId) ??
      p.phases.find((ph: Phase) => ph.id === reportDefs[kind][2]) ??
      p.phases.find((ph: Phase) => ph.artifact === name) ??
      p.phases[0];
  return editor(
    name + 'の自動生成',
    <>
      <p className="muted">
        最新の登録データから生成しました。未入力は要確認と表示されます。新規下書きとして保存するか、既存のローカル下書きを明示的に更新できます。承認済みの文書は上書きしません。
      </p>
      {select('phaseId', '保存先工程', opts(p.phases), preferred.id)}
      {select(
        'replaceId',
        '保存方法',
        [
          ['', '新規の下書きとして保存'],
          ...p.artifacts
            .filter((a) => a.name === name && a.status === '下書き' && a.provider === 'local' && !a.url)
            .map((a) => [a.id, '既存下書きを更新：' + phaseName(a.phaseId) + ' / ' + a.name]),
        ],
        '',
      )}
      {area('body', '生成内容（Markdown・編集可能）', body, 'body')}
    </>,
    async (f) => {
      const ph = p.phases.find((x) => x.id === f.get('phaseId')),
        old = p.artifacts.find((a) => a.id === f.get('replaceId'));
      if (!ph) throw Error('保存先工程を選択してください');
      if (old) {
        if (old.phaseId !== ph.id) throw Error('更新する下書きと保存先工程を一致させてください');
        if (old.status !== '下書き' || old.provider !== 'local' || old.url)
          throw Error('更新できるのはローカル下書きのみです');
        if (!confirm('既存の下書き本文を置き換えますか？')) throw Error('更新を中止しました');
        await persist({
          ...p,
          artifacts: p.artifacts.map((a) =>
            a.id === old.id ? { ...a, body: String(f.get('body') ?? '') } : a,
          ),
        });
      } else
        await persist({
          ...p,
          artifacts: [
            ...p.artifacts,
            {
              id: uid(),
              phaseId: ph.id,
              taskId: '',
              name,
              status: '下書き',
              body: String(f.get('body') ?? ''),
              provider: 'local',
              url: '',
              related: [],
            },
          ],
        });
      go('artifacts');
    },
  );
}

const projectEditors: Record<string, (project: Project, ...args: string[]) => ReturnType<typeof editor>> = {
  phaseEdit,
  taskEdit,
  artifactEdit,
  projectInfoEdit,
  recordEdit,
  featureEdit,
  caseEdit,
  resultEdit,
  planEdit,
  generateEdit,
  rename: (project: Project) =>
    editor('プロジェクト名', inp('name', '名称', project.name, 'text', true), (form: FormData) =>
      persist({ ...project, name: String(form.get('name') ?? '') }),
    ),
};

function openProjectEditor(kind: string, ...args: string[]) {
  openDialog((project) => projectEditors[kind](project, ...args), { kind, args });
}

function download(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type })),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const filename = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80) || 'project';
const conflictPanel = $('#dialogConflict');
const conflictChoices = $('#conflictChoices');

function draftControls(root: ParentNode = $('#dialogBody')) {
  return new Map(
    [...root.querySelectorAll<DraftControl>('input[name], textarea[name], select[name]')].map((control) => [
      control.name,
      control,
    ]),
  );
}

function draftValues(controls: Map<string, DraftControl>) {
  return new Map(
    [...controls].map(([name, control]) => [
      name,
      control instanceof HTMLSelectElement && control.multiple
        ? [...control.selectedOptions].map((option) => option.value)
        : control.value,
    ]),
  );
}

function setDraftValue(control: DraftControl, value: unknown) {
  if (!control.multiple) {
    control.value = String(value);
    return;
  }
  const values = new Set(Array.isArray(value) ? value : []);
  for (const option of control.options ?? []) option.selected = values.has(option.value);
}

function canUseDraftValue(control: DraftControl | undefined, value: unknown) {
  if (!control) return false;
  if (!control.options) return true;
  const options = new Set(
    [...control.options].filter((option) => !option.disabled).map((option) => option.value),
  );
  return (Array.isArray(value) ? value : [value]).every((item) => options.has(item));
}

function draftPreview(control: DraftControl | null | undefined, value: unknown) {
  if (value === undefined) return '';
  if (!control?.options) return Array.isArray(value) ? value.join('\n') : String(value);
  const labels = new Map([...control.options].map((option) => [option.value, option.textContent]));
  return (Array.isArray(value) ? value : [value]).map((item) => labels.get(item) ?? item).join('\n');
}

const draftStorageStatus = $('#conflictDraftStatus');
let draftWrites = Promise.resolve();

function draftFieldLabel(control: DraftControl | undefined, name: string) {
  return control?.closest('label')?.firstChild?.textContent?.trim() || name;
}

function draftSnapshot() {
  const controls = draftControls();
  const fields = requireDraft().recoveryFields ?? draftValues(controls);
  const labels =
    requireDraft().recoveryLabels ??
    new Map([...controls].map(([name, control]) => [name, draftFieldLabel(control, name)]));
  return {
    version: 1,
    projectId: requireProject().id,
    revision: requireProject().revision,
    recipe: requireDraft().recipe,
    title: $('#dialogTitle').textContent,
    projectName: requireDraft().projectName,
    page,
    selected,
    needsLatest: requireDraft().needsLatest,
    base: [...requireDraft().base],
    fields: [...fields],
    labels: [...labels],
    conflicts: [...requireDraft().conflicts],
    decisions: [...requireDraft().decisions],
  };
}

function rememberConflictDraft() {
  if (conflictPanel.hidden || !dialogDraft?.recipe || !activeProject || !workspace?.draftKey) return;
  const state = dialogDraft;
  const generation = (state.generation = (state.generation ?? 0) + 1);
  const secret = workspace.draftKey;
  state.backupStarted = true;
  window.addEventListener('beforeunload', warnBeforeLosingDraft);
  draftStorageStatus.textContent = '下書きを保存中…';
  draftWrites = draftWrites.then(async () => {
    if (dialogDraft !== state || state.generation !== generation) return;
    try {
      await writeConflictDraft(conflictDraftSlot(true)!, secret, draftSnapshot());
      if (dialogDraft === state && state.generation === generation) {
        draftStorageStatus.textContent = 'このタブに下書きを保存しました。';
        window.removeEventListener('beforeunload', warnBeforeLosingDraft);
      }
    } catch {
      if (dialogDraft === state && state.generation === generation) {
        draftStorageStatus.textContent =
          '下書きを保存できませんでした。必要なら入力をJSONに退避してください。';
      }
    }
  });
}

function clearConflictBackup() {
  let slot;
  try {
    slot = forgetConflictDraftSlot();
  } catch {
    return;
  }
  if (slot) draftWrites = draftWrites.then(() => deleteConflictDraft(slot)).catch(() => {});
}

function showConflictPanel() {
  $('#dialogLatest').href = '/?project=' + encodeURIComponent(requireProject().id);
  conflictPanel.hidden = false;
}

function syncDraftActions() {
  const waiting = dialogDraft?.needsLatest || dialogDraft?.conflicts.size || dialogDraft?.recoveryFields;
  $('#editor [type=submit]').disabled = submitting || Boolean(waiting);
  $('#loadDialogLatest').hidden = !dialogDraft?.needsLatest;
  $('#loadDialogLatest').disabled = submitting || !activeProject;
}

type ChoiceProps = { name: string; comparison: Comparison; currentControl?: DraftControl; latest: unknown };
function ConflictChoice({ name, comparison, currentControl, latest }: ChoiceProps) {
  const { mine, label, mineText } = comparison;
  const available = canUseDraftValue(currentControl, mine);
  const sides = [
    { title: '自分の入力', value: mine, content: mineText ?? draftPreview(null, mine), useMine: true },
    { title: '最新版', value: latest, content: draftPreview(currentControl, latest), useMine: false },
  ];
  function choose(value: unknown, useMine: boolean) {
    const state = requireDraft();
    if (!state.conflicts.has(name) || submitting) return;
    if (currentControl) {
      currentControl.disabled = false;
      setDraftValue(currentControl, value);
    }
    state.conflicts.delete(name);
    state.decisions.set(name, useMine ? 'mine' : 'latest');
    renderChoices();
    $('#dialogError').textContent = state.conflicts.size
      ? '変更が重なった項目ごとに、使う内容を選んでください。'
      : '選んだ内容を入力欄に反映しました。確認してから保存してください。';
    syncDraftActions();
    rememberConflictDraft();
    (
      conflictChoices.querySelector<HTMLButtonElement>('button:not(:disabled)') ||
      currentControl ||
      $('#editor [type=submit]')
    ).focus();
  }
  return (
    <fieldset className="conflict-field">
      <legend>{label}</legend>
      <div className="conflict-options">
        {sides.map(({ title, value, content, useMine }) => (
          <div key={title}>
            <strong>{title}</strong>
            <pre>{(content.length > 2400 ? content.slice(0, 2400) + '…' : content) || '（空欄）'}</pre>
            <button
              type="button"
              className="btn"
              disabled={useMine && !available}
              onClick={() => choose(value, useMine)}
            >
              {title}を使う
            </button>
            {content.length > 2400 && (
              <button
                type="button"
                className="btn"
                onClick={() => download(filename(label + '-' + title) + '.txt', content, 'text/plain')}
              >
                {title}の全文を保存
              </button>
            )}
            {useMine && !available && (
              <p>最新版で選べない値が含まれています。必要なら入力をJSONに退避してください。</p>
            )}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
function renderChoices() {
  const state = requireDraft();
  const controls = draftControls();
  flushSync(() =>
    choicesRoot.render(
      [...state.conflicts].map(([name, comparison]) => (
        <ConflictChoice
          key={name}
          name={name}
          comparison={comparison}
          currentControl={controls.get(name)}
          latest={state.base.get(name)}
        />
      )),
    ),
  );
}
function applyLatestDraft(
  latest: ProjectEntry & { data: Project },
  source: ReturnType<typeof draftSnapshot>,
) {
  const fresh = requireDraft().build(latest.data);
  const oldControls = draftControls();
  mountFields(fresh.body);
  const draft = new Map(source.fields);
  const priorConflicts = new Map<string, Comparison>(source.conflicts);
  const decisions = new Map(source.decisions);
  const labels = new Map(source.labels);
  for (const [name, comparison] of priorConflicts) draft.set(name, comparison.mine);
  const controls = draftControls();
  const base = draftValues(controls);
  const { values, conflicts } = mergeDraftFields(
    new Map(source.base),
    draft,
    base,
    priorConflicts,
    decisions,
  );
  for (const [name, value] of values) {
    const control = controls.get(name);
    if (control && canUseDraftValue(control, value)) setDraftValue(control, value);
    else if (value !== base.get(name)) conflicts.add(name);
  }

  activeProject = latest;
  p = latest.data;
  dialogSave = fresh.save;
  requireDraft().base = base;
  requireDraft().needsLatest = false;
  requireDraft().decisions = decisions;
  requireDraft().conflicts.clear();

  $('#dialogTitle').textContent = fresh.title;

  choicesRoot.render(null);
  for (const name of conflicts) {
    const control = controls.get(name);
    const previous = oldControls.get(name);
    if (control) control.disabled = true;
    const mine = draft.get(name);
    const comparison = priorConflicts.get(String(name)) ?? {
      mine,
      label: labels.get(name) ?? draftFieldLabel(previous, name),
      mineText: previous?.options ? draftPreview(previous, mine) : undefined,
    };
    requireDraft().decisions.delete(name);
    requireDraft().conflicts.set(name, comparison);
  }
  renderChoices();
  $('#dialogError').textContent = conflicts.size
    ? '変更が重なった項目ごとに、使う内容を選んでください。'
    : '最新版を読み込み、入力を引き継ぎました。確認してから保存してください。';
  $('#saveState').textContent = '編集中';
  render();
}

$('#loadDialogLatest').addEventListener('click', async () => {
  if (!dialogDraft?.needsLatest || !activeProject || submitting) return;
  submitting = true;
  syncDraftActions();
  try {
    const latest = await api('/api/projects/' + requireProject().id);
    if (!canWriteProject(latest.role)) throw Error('編集権限が変更されました。入力はJSONに退避できます。');
    applyLatestDraft(latest, draftSnapshot());
    rememberConflictDraft();
  } catch (caught) {
    const error = asError(caught);
    $('#dialogError').textContent = error.message;
  } finally {
    submitting = false;
    syncDraftActions();
  }
  if (dialogDraft && !dialogDraft.needsLatest) {
    (
      conflictChoices.querySelector<HTMLButtonElement>('button:not(:disabled)') || $('#editor [type=submit]')
    ).focus();
  }
});

async function restoreConflictDraft(requested: string | null) {
  if (!workspace?.draftKey) return false;
  let snapshot;
  try {
    const slot = conflictDraftSlot();
    snapshot = slot && (await readConflictDraft(slot, workspace.draftKey));
  } catch {
    return false;
  }
  if (
    snapshot?.version !== 1 ||
    (requested && requested !== snapshot.projectId) ||
    !Object.hasOwn(projectEditors, snapshot.recipe?.kind)
  )
    return false;
  const member = workspace.projects.find((project) => project.id === snapshot.projectId);
  if (!canWriteProject(member?.role)) return false;
  let project;
  try {
    project = await api('/api/projects/' + snapshot.projectId);
  } catch {
    return false;
  }
  if (!canWriteProject(project.role)) return false;
  activateSharedProject(project);
  selected = snapshot.selected;
  const savedPage = menus.some(([id]) => id === snapshot.page) || snapshot.page === 'phaseDetail';
  if (savedPage) go(snapshot.page);
  const { kind, args } = snapshot.recipe;
  try {
    openProjectEditor(kind, ...args);
    applyLatestDraft(project, snapshot);
    if (snapshot.needsLatest && project.revision === snapshot.revision) {
      requireDraft().needsLatest = true;
      $('#dialogError').textContent = '保存が競合しました。最新版を読み込み、入力と照合してください。';
    }
  } catch {
    const fields = new Map<string, unknown>(snapshot.fields);
    for (const [name, comparison] of snapshot.conflicts) fields.set(name, comparison.mine);
    const labels = new Map<string, string>(snapshot.labels);
    openDialog(
      () =>
        editor(
          snapshot.title,
          nonEmpty(
            [...fields].map(([name, value]) => (
              <>
                <label>
                  {labels.get(name) ?? name}
                  <textarea readOnly defaultValue={draftPreview(null, value)} />
                </label>
              </>
            )),
          ),
          null,
        ),
      snapshot.recipe,
    );
    requireDraft().recoveryFields = fields;
    requireDraft().recoveryLabels = labels;
    $('#dialogError').textContent = '最新版で編集画面を開けませんでした。復元した入力はJSONに退避できます。';
  }
  requireDraft().projectName = snapshot.projectName;
  requireDraft().backupStarted = true;
  showConflictPanel();
  draftStorageStatus.textContent = 'このタブの下書きを復元しました。';
  syncDraftActions();
  if (!requireDraft().recoveryFields) rememberConflictDraft();
  return true;
}

function warnBeforeLosingDraft(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = '';
}

function confirmDiscardDraft() {
  return conflictPanel.hidden || confirm('編集中の入力は保存されていません。閉じますか？');
}

$('#dialog').addEventListener('cancel', (event) => {
  if (submitting || !confirmDiscardDraft()) event.preventDefault();
});

$('#dialog').addEventListener('close', () => {
  if (dialogDraft?.backupStarted) clearConflictBackup();
  if ($('#dialog').open) return;
  dialogDraft = undefined;
  dialogSave = null;
  formRoot.render(null);
  $('#dialogTitle').textContent = '';
  $('#dialogError').textContent = '';
  syncDraftActions();
  conflictPanel.hidden = true;
  choicesRoot.render(null);
  draftStorageStatus.textContent = '';
  $('#dialogLatest').removeAttribute('href');
  window.removeEventListener('beforeunload', warnBeforeLosingDraft);
});

$('#downloadDialogDraft').addEventListener('click', () => {
  if (conflictPanel.hidden) return;
  const draftFields = requireDraft().recoveryFields ?? draftValues(draftControls());
  const fields = Object.fromEntries(draftFields);
  for (const [name, comparison] of requireDraft().conflicts) fields[name] = comparison.mine;
  const draft = { project: requireDraft().projectName, editor: $('#dialogTitle').textContent, fields };
  download(filename(draft.project) + '-draft.json', JSON.stringify(draft, null, 2), 'application/json');
});

$('#dialogBody').addEventListener('input', rememberConflictDraft);

$('#editor').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitting || dialogDraft?.needsLatest || dialogDraft?.conflicts.size || dialogDraft?.recoveryFields)
    return;
  const form = event.currentTarget as HTMLFormElement;
  if (!dialogSave) return;
  submitting = true;
  syncDraftActions();
  try {
    await dialogSave(new FormData(form));
    if (requireDraft().backupStarted) {
      clearConflictBackup();
      requireDraft().backupStarted = false;
    }
    $('#dialog').close();
  } catch (caught) {
    const error = asError(caught);
    if (error.projectSaveConflict && activeProject && $('#dialog').open) {
      requireDraft().needsLatest = true;
      $('#dialogError').textContent = '保存が競合しました。最新版を読み込み、入力と照合してください。';
      showConflictPanel();
      window.addEventListener('beforeunload', warnBeforeLosingDraft);
      rememberConflictDraft();
    } else {
      if (error.status === 401 && !conflictPanel.hidden) requireDraft().needsLatest = true;
      $('#dialogError').textContent = error.message;
    }
  } finally {
    submitting = false;
    syncDraftActions();
  }
});
$('#importFile').addEventListener('change', async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file || submitting || busy) return;
  submitting = true;
  try {
    if (file.size > maxProjectJsonBytes) throw Error('24 MiB以下のJSONを選んでください');
    const data = validate(JSON.parse(await file.text()));
    if (sharedMode) await createSharedProject(data);
    else if (confirmReplacement()) {
      await persist(data, true);
      go('dashboard');
    }
  } catch (caught) {
    const error = asError(caught);
    alert('読み込み失敗：' + error.message);
  } finally {
    (event.target as HTMLInputElement).value = '';
    submitting = false;
  }
});
for (const button of document.querySelectorAll<HTMLButtonElement>(
  '.top-inner [data-action],#dialog [data-action="close"]',
)) {
  button.addEventListener('click', () => dispatchAction(button.dataset.action ?? '', button.dataset.id));
}
async function dispatchAction(a: string, id = '') {
  if (busy || submitting) return;
  try {
    if (a === 'new-project' || a === 'save-process-template' || a === 'delete-process-template') {
      busy = true;
      try {
        if (a === 'new-project') await openNewProjectDialog();
        else if (a === 'save-process-template') openSaveProcessTemplateDialog();
        else if (confirm('この工程テンプレートを削除しますか？')) {
          await changeLocalProcessTemplates((entries) => entries.filter((item) => item.id !== id));
          render();
        }
      } finally {
        busy = false;
      }
      return;
    }
    if (sharedMode && (a === 'workspace' || a.startsWith('shared-'))) {
      busy = true;
      try {
        await handleWorkspaceAction(a, id);
      } finally {
        busy = false;
      }
      return;
    }
    switch (a) {
      case 'nav':
        go(id);
        break;
      case 'new-feature':
      case 'edit-feature':
        openProjectEditor('featureEdit', id);
        break;
      case 'delete-feature':
        if (p.testCases.some((t) => t.featureId === id))
          throw Error('関連テストケースを先に削除してください');
        assertUnreferenced('features', id);
        if (confirm('機能を削除しますか？'))
          await persist({ ...p, features: p.features.filter((f) => f.id !== id) });
        break;
      case 'new-case':
      case 'edit-case':
        openProjectEditor('caseEdit', id);
        break;
      case 'case-result':
        openProjectEditor('resultEdit', id);
        break;
      case 'delete-case':
        assertUnreferenced('testCases', id);
        if (confirm('テストケースと実施結果を削除しますか？'))
          await persist({ ...p, testCases: p.testCases.filter((t) => t.id !== id) });
        break;
      case 'edit-plan':
        openProjectEditor('planEdit');
        break;
      case 'generate-document':
        openProjectEditor('generateEdit', id);
        break;
      case 'phase-document':
        openProjectEditor('generateEdit', id, selected ?? '');
        break;
      case 'report-group':
        reportGroup = id;
        render();
        break;
      case 'data-group':
        dataGroup = id;
        recordKind = Object.keys(recordDefs).find((k) => recordDefs[k].group === id) || '';
        render();
        break;
      case 'record-kind':
        recordKind = id;
        render();
        break;
      case 'phase-data':
        openPhaseData(id);
        break;
      case 'project-info':
        openProjectEditor('projectInfoEdit');
        break;
      case 'new-record':
        openProjectEditor('recordEdit', id);
        break;
      case 'edit-record':
        openProjectEditor('recordEdit', recordKind, id);
        break;
      case 'delete-record':
        if (confirm('このデータを削除しますか？')) await persist(removeRecord(p, recordKind, id));
        break;
      case 'record-up':
      case 'record-down':
        await persist({
          ...p,
          records: {
            ...p.records,
            [recordKind]: moveItem(recordList(p, recordKind), id, a === 'record-up' ? -1 : 1),
          },
        });
        break;
      case 'download-document':
        download(filename(documentKinds[id]) + '.md', generateDocument(p, id), 'text/markdown');
        break;
      case 'phase':
        selected = id;
        go('phaseDetail');
        $('#phase-detail-title')?.focus();
        break;
      case 'phase-list':
        showPhaseList();
        break;
      case 'settings':
        go('settings');
        break;
      case 'edit-phase':
        openProjectEditor('phaseEdit', id);
        break;
      case 'delete-phase':
        if (confirm('工程と関連タスク・成果物を削除しますか？')) await persist(removePhase(p, id));
        break;
      case 'new-task':
        openProjectEditor('taskEdit', '', id);
        break;
      case 'edit-task':
        openProjectEditor('taskEdit', id);
        break;
      case 'delete-task':
        if (confirm('タスクを削除しますか？')) await persist(removeTask(p, id));
        break;
      case 'new-artifact':
        openProjectEditor('artifactEdit', '', id);
        break;
      case 'edit-artifact':
        openProjectEditor('artifactEdit', id);
        break;
      case 'delete-artifact':
        if (confirm('成果物を削除しますか？')) await persist(removeArtifact(p, id));
        break;
      case 'task-view':
        taskView = id;
        render();
        break;
      case 'close':
        if (confirmDiscardDraft()) $('#dialog').close();
        break;
      case 'export':
      case 'rescue-original':
        exportProject(a === 'rescue-original');
        break;
      case 'export-md': {
        const x = p.artifacts.find((a) => a.id === id);
        if (x) download(filename(x.name) + '.md', x.body, 'text/markdown');
        break;
      }
      case 'import':
        $('#importFile').click();
        break;
      case 'rename':
        openProjectEditor('rename');
        break;
    }
  } catch (err) {
    alert(asError(err).message);
  }
}
async function handleWorkspaceAction(action: string, id: string) {
  switch (action) {
    case 'workspace':
      return showWorkspace();
    case 'shared-open':
      return openSharedProject(id);
    case 'shared-sharing':
      return showSharing();
    case 'shared-template-remove':
      if (!confirm('この工程テンプレートを削除しますか？')) return;
      await api('/api/process-templates/' + id, 'DELETE');
      return showWorkspace();
    case 'shared-accept': {
      const { id: projectId } = await api('/api/invitations/' + id + '/accept', 'POST');
      return openSharedProject(projectId);
    }
    case 'shared-logout':
      await api('/auth/logout', 'POST');
      sessions?.postMessage(null);
      clearConflictBackup();
      workspace = null;
      activeProject = null;
      sharing = null;
      p = template('blank');
      return go('workspace');
    case 'shared-invite':
      return openDialog(() =>
        editor(
          'メンバーを招待',
          <>
            {inp('email', 'メールアドレス', '', 'email', true)}
            {select(
              'role',
              '権限',
              managedRoles().map((role) => [role, roleName(role)]),
              'viewer',
            )}
          </>,
          async (form: FormData) => {
            await api(
              '/api/projects/' + requireProject().id + '/invitations',
              'POST',
              Object.fromEntries(form),
            );
            await showSharing();
          },
        ),
      );
    case 'shared-role': {
      const member = requireSharing().members.find((item) => item.id === id);
      if (!member) throw Error('メンバーが見つかりません');
      return openDialog(() =>
        editor(
          'メンバーの権限を変更',
          <>
            <p>{member.email}</p>
            {select(
              'role',
              '権限',
              managedRoles().map((role) => [role, roleName(role)]),
              member.role,
            )}
          </>,
          async (form: FormData) => {
            await api('/api/projects/' + requireProject().id + '/members/' + id, 'PATCH', {
              role: form.get('role'),
            });
            await showSharing();
          },
        ),
      );
    }
    case 'shared-remove':
    case 'shared-revoke': {
      const resource = action === 'shared-remove' ? 'members' : 'invitations';
      if (!confirm(action === 'shared-remove' ? '共有を解除しますか？' : '招待を取り消しますか？')) return;
      await api('/api/projects/' + requireProject().id + '/' + resource + '/' + id, 'DELETE');
      return showSharing();
    }
  }
}

if (sharedMode) {
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) document.body.hidden = true;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && document.body.hidden) {
      // Restore from storage after checking the current login again.
      window.removeEventListener('beforeunload', warnBeforeLosingDraft);
      location.reload();
    }
  });
  $('#projectName').dataset.action = 'workspace';
  mainRoot.render('読み込み中');
  openSharedHome().catch((error) => alert(error.message));
} else render();

function asError(value: unknown): Error & { status?: number; projectSaveConflict?: boolean } {
  return value instanceof Error ? value : new Error(String(value));
}

function requireDraft() {
  if (!dialogDraft) throw Error('編集画面を開き直してください。');
  return dialogDraft;
}
function requireProject() {
  if (!activeProject) throw Error('プロジェクトを開き直してください。');
  return activeProject;
}
function requireSharing() {
  if (!sharing) throw Error('共有設定を開き直してください。');
  return sharing;
}
