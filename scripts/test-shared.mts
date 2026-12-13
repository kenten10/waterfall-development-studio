import assert from 'node:assert/strict';
import test from 'node:test';
import { maxProjectJsonBytes, template } from '../src/core.mjs';

try {
  process.loadEnvFile();
} catch (error) {
  if (!(error instanceof Error && 'code' in error) || error.code !== 'ENOENT') throw error;
}
const base = new URL('http://127.0.0.1:' + (process.env.WORKBENCH_PORT || '4173'));
const identity = new URL('http://127.0.0.1:' + (process.env.WORKBENCH_IDENTITY_PORT || '4189'));
const password = process.env.WORKBENCH_DEV_PASSWORD!;
assert.ok(password, 'WORKBENCH_DEV_PASSWORD is required for the local integration test');

function browser(cookies = new Map()) {
  const session = async (url: string | URL, options: RequestInit = {}) => {
    const destination = new URL(url, base);
    assert.ok([base.origin, identity.origin].includes(destination.origin));
    const jar = cookies.get(destination.origin) ?? new Map();
    cookies.set(destination.origin, jar);
    const headers = new Headers(options.headers);
    headers.set('Cookie', [...jar].map((pair) => pair.join('=')).join('; '));
    const response = await fetch(destination, { ...options, headers, redirect: 'manual' });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      const separator = pair.indexOf('=');
      jar.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    return response;
  };
  session.fork = () => browser(new Map([...cookies].map(([origin, jar]) => [origin, new Map(jar)])));
  return session;
}

async function login(name: string) {
  const session = browser();
  const start = await session('/auth/login');
  assert.equal(start.status, 303);
  assert.match(start.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax/);
  const loginUrl = new URL(start.headers.get('location')!);
  assert.equal(loginUrl.origin, identity.origin);
  assert.equal(loginUrl.searchParams.get('code_challenge_method'), 'S256');
  const form = await session(loginUrl);
  assert.equal(form.status, 200);
  const html = await form.text();
  const action = html.match(/id="kc-form-login"[^>]*action="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
  assert.ok(action, 'Keycloak login form action');
  assert.equal(new URL(action).origin, identity.origin);
  const signedIn = await session(action, {
    method: 'POST',
    body: new URLSearchParams({ username: name, password }),
  });
  assert.equal(signedIn.status, 302, 'Identity provider accepted credentials');
  assert.equal(new URL(signedIn.headers.get('location')!).origin, base.origin);
  const callback = await session(signedIn.headers.get('location')!);
  assert.equal(callback.status, 303, 'OIDC callback created an application session');
  assert.match(callback.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax/);
  return session;
}

async function call(
  session: ReturnType<typeof browser>,
  path: string,
  status: number,
  method = 'GET',
  body?: unknown,
  origin = base.origin,
) {
  const headers: Record<string, string> = { Origin: origin };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await session(path, { method, headers, body: JSON.stringify(body) });
  assert.equal(response.status, status, method + ' ' + path);
  const data = await response.json();
  if (status < 300) assert.match(response.headers.get('cache-control')!, /no-store/);
  return data;
}

test('Composeの4ユーザーでOIDC、招待、プロジェクト隔離、書き込み競合と失効を検証', async () => {
  const anonymous = browser();
  assert.ok(!Object.hasOwn(await call(anonymous, '/api/workspace', 401), 'draftKey'));
  await call(anonymous, '/api/projects', 401, 'POST', { data: template('blank') });
  const [owner, editor, viewer, outsider] = await Promise.all(
    ['owner', 'editor', 'viewer', 'outsider'].map(login),
  );
  const draftKeys = await Promise.all(
    [owner, editor, viewer, outsider].map(
      async (session) => (await call(session, '/api/workspace', 200)).draftKey,
    ),
  );
  assert.ok(draftKeys.every((value) => /^[a-f0-9]{64}$/.test(value)));
  assert.equal(new Set(draftKeys).size, draftKeys.length);
  assert.ok((await call(editor, '/api/workspace', 200)).draftKey === draftKeys[1]);
  const ownerSession = await call(owner, '/api/workspace', 200);
  assert.match(ownerSession.sessionTag, /^[a-f0-9]{64}$/);
  assert.notEqual(ownerSession.sessionTag, ownerSession.draftKey);
  const headers = { Origin: base.origin, 'X-WDS-Session': ownerSession.sessionTag };
  assert.equal((await owner('/api/workspace', { headers })).status, 200);
  assert.equal((await editor('/api/workspace', { headers })).status, 401);
  assert.equal((await editor('/auth/logout', { headers, method: 'POST' })).status, 401);
  await call(editor, '/api/workspace', 200);
  const name = '共有テスト ' + crypto.randomUUID();
  const created = await call(owner, '/api/projects', 201, 'POST', { data: { ...template('v'), name } });
  const { id } = created;
  const project = '/api/projects/' + id;
  const other = await call(outsider, '/api/projects', 201, 'POST', {
    data: { ...template('blank'), name: '別プロジェクト' },
  });
  const saved = await call(owner, project, 200);
  assert.deepEqual(created, saved);
  assert.equal(saved.role, 'owner');
  assert.equal(saved.data.name, name);
  assert.equal(saved.revision, 1);
  assert.ok(
    !(await call(owner, '/api/workspace', 200)).projects.some(
      (item: Record<string, string>) => item.id === other.id,
    ),
  );
  await call(owner, '/api/projects/' + other.id, 404);
  assert.ok(
    !(await call(outsider, '/api/workspace', 200)).projects.some(
      (item: Record<string, string>) => item.id === id,
    ),
  );
  await call(outsider, project, 404);
  await call(outsider, project, 404, 'PUT', { data: saved.data, revision: 1 });
  await call(owner, project, 403, 'PUT', { data: saved.data, revision: 1 }, 'https://example.test');
  const invite = async (who: string, role: string) =>
    call(owner, project + '/invitations', 201, 'POST', { email: who + '@example.test', role });
  const editorInvite = await invite('editor', 'editor');
  const viewerInvite = await invite('viewer', 'viewer');
  const cancelled = await invite('outsider', 'viewer');
  await call(owner, project + '/invitations/' + cancelled.id, 200, 'DELETE');
  await call(outsider, '/api/invitations/' + cancelled.id + '/accept', 404, 'POST');
  assert.ok(
    !(await call(outsider, '/api/workspace', 200)).invitations.some(
      (item: Record<string, string>) => item.id === editorInvite.id,
    ),
  );
  assert.ok(
    (await call(editor, '/api/workspace', 200)).invitations.some(
      (item: Record<string, string>) => item.id === editorInvite.id,
    ),
  );
  await call(outsider, '/api/invitations/' + editorInvite.id + '/accept', 404, 'POST');
  await call(editor, '/api/invitations/' + editorInvite.id + '/accept', 200, 'POST');
  await call(editor, '/api/invitations/' + editorInvite.id + '/accept', 404, 'POST');
  await call(viewer, '/api/invitations/' + viewerInvite.id + '/accept', 200, 'POST');
  assert.equal((await call(editor, project, 200)).role, 'editor');
  assert.equal((await call(viewer, project, 200)).role, 'viewer');
  const changes = { ...saved.data, name: '編集者が変更した名前' };
  // This tab still belongs to the owner, but the browser's cookie now belongs to the editor.
  const staleSave = await editor(project, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: changes, revision: 1 }),
  });
  assert.equal(staleSave.status, 401);
  assert.equal((await call(owner, project, 200)).revision, 1);
  await call(viewer, project, 403, 'PUT', { data: changes, revision: 1 });
  await call(editor, project + '/sharing', 403);
  await call(editor, project + '/invitations', 403, 'POST', {
    email: 'outsider@example.test',
    role: 'viewer',
  });
  const edited = await call(editor, project, 200, 'PUT', { data: changes, revision: 1 });
  assert.equal(edited.revision, 2);
  assert.equal((await call(viewer, project, 200)).data.name, changes.name);
  await call(owner, project, 409, 'PUT', { data: saved.data, revision: 1 });
  const concurrentNames = ['並行更新1', '並行更新2'];
  const writes = await Promise.all(
    concurrentNames.map((name) =>
      editor(project, {
        method: 'PUT',
        headers: { Origin: base.origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { ...changes, name }, revision: 2 }),
      }),
    ),
  );
  assert.deepEqual(writes.map((response) => response.status).sort(), [200, 409]);
  const winner = writes.findIndex((response) => response.status === 200);
  assert.equal((await writes[winner].json()).revision, 3);
  const afterConflict = await call(owner, project, 200);
  assert.equal(afterConflict.revision, 3);
  assert.equal(afterConflict.data.name, concurrentNames[winner]);
  const { members } = await call(owner, project + '/sharing', 200);
  const member = members.find((row: Record<string, string>) => row.email === 'editor@example.test');
  await call(owner, project + '/members/' + member.id, 200, 'DELETE');
  await call(editor, project, 404);
  await call(editor, project, 404, 'PUT', { data: changes, revision: 3 });
  const sameSession = viewer.fork();
  await call(sameSession, project, 200);
  await call(viewer, '/auth/logout', 200, 'POST');
  await call(viewer, project, 401);
  await call(sameSession, project, 401);
});

test('プロジェクト管理者の任命と解除、権限変更の範囲を検証', async () => {
  const [owner, editor, viewer, outsider] = await Promise.all(
    ['owner', 'editor', 'viewer', 'outsider'].map(login),
  );
  const { id, data } = await call(owner, '/api/projects', 201, 'POST', { data: template('blank') });
  const project = '/api/projects/' + id;
  const { id: otherId } = await call(outsider, '/api/projects', 201, 'POST', { data: template('blank') });
  const other = '/api/projects/' + otherId;
  const invite = (
    session: ReturnType<typeof browser>,
    path: string,
    email: string,
    role: string,
    status = 201,
  ) => call(session, path + '/invitations', status, 'POST', { email, role });
  const accept = (session: ReturnType<typeof browser>, invitation: { id: string }) =>
    call(session, '/api/invitations/' + invitation.id + '/accept', 200, 'POST');
  await accept(editor, await invite(owner, project, 'editor@example.test', 'editor'));
  await accept(editor, await invite(outsider, other, 'editor@example.test', 'viewer'));
  const getSharing = (session: ReturnType<typeof browser>) => call(session, project + '/sharing', 200);
  const { members } = await getSharing(owner);
  const memberPath = (list: { id: string; email: string }[], email: string) =>
    project + '/members/' + list.find((member) => member.email === email)!.id;
  const ownerPath = memberPath(members, 'owner@example.test');
  const editorPath = memberPath(members, 'editor@example.test');
  const changeRole = (session: ReturnType<typeof browser>, path: string, status: number, role: string) =>
    call(session, path, status, 'PATCH', { role });
  await changeRole(editor, editorPath, 403, 'admin');
  await changeRole(outsider, editorPath, 404, 'admin');
  await changeRole(owner, editorPath, 400, 'owner');
  await changeRole(owner, ownerPath, 404, 'viewer');
  assert.equal((await changeRole(owner, editorPath, 200, 'admin')).role, 'admin');
  assert.equal((await call(editor, project, 200)).role, 'admin');
  await getSharing(editor);
  await call(editor, other + '/sharing', 403);
  await call(editor, project, 200, 'PUT', { data, revision: 1 });

  const adminInvite = await invite(owner, project, 'outsider@example.test', 'admin');
  await invite(editor, project, 'outsider@example.test', 'viewer', 403);
  await call(editor, project + '/invitations/' + adminInvite.id, 404, 'DELETE');
  await accept(outsider, adminInvite);
  const ordinaryInvite = await invite(editor, project, 'viewer@example.test', 'viewer');
  await call(editor, project + '/invitations/' + ordinaryInvite.id, 200, 'DELETE');
  await call(viewer, '/api/invitations/' + ordinaryInvite.id + '/accept', 404, 'POST');
  await invite(editor, project, 'viewer@example.test', 'admin', 403);
  await accept(viewer, await invite(editor, project, 'viewer@example.test', 'viewer'));
  const { members: current } = await getSharing(editor);
  const peerPath = memberPath(current, 'outsider@example.test');
  const viewerPath = memberPath(current, 'viewer@example.test');
  assert.equal((await call(outsider, project, 200)).role, 'admin');
  for (const protectedPath of [ownerPath, editorPath, peerPath]) {
    await changeRole(editor, protectedPath, 404, 'viewer');
    await call(editor, protectedPath, 404, 'DELETE');
  }
  await changeRole(viewer, viewerPath, 403, 'editor');
  await changeRole(editor, viewerPath, 403, 'admin');
  await changeRole(editor, viewerPath, 200, 'editor');
  const saved = await call(viewer, project, 200, 'PUT', { data, revision: 2 });
  assert.equal(saved.revision, 3);
  await changeRole(editor, viewerPath, 200, 'viewer');
  await call(viewer, project, 403, 'PUT', { data, revision: 3 });
  await call(editor, viewerPath, 200, 'DELETE');
  await call(viewer, project, 404);

  await changeRole(owner, editorPath, 200, 'viewer');
  await call(editor, project + '/sharing', 403);
  await call(editor, project, 403, 'PUT', { data, revision: 3 });
  assert.equal((await call(editor, project, 200)).role, 'viewer');
  assert.equal((await call(owner, project, 200)).role, 'owner');
});

test('大きなJSONの復元と、保存できない形式・容量の拒否', async () => {
  const owner = await login('owner');
  const project = template('linear');
  project.artifacts[0].body = '📄'.repeat((21 * 1024 * 1024) / 4);
  // Use an otherwise valid backup above the previous 20 MiB file limit.
  const saved = await call(owner, '/api/projects', 201, 'POST', { data: project });
  const backup = JSON.stringify(saved.data);
  assert.ok(Buffer.byteLength(backup) > 20 * 1024 * 1024);
  assert.ok(Buffer.byteLength(backup) <= maxProjectJsonBytes);
  const imported = await call(owner, '/api/projects', 201, 'POST', { data: JSON.parse(backup) });
  assert.notEqual(imported.id, saved.id);
  assert.equal(imported.data.artifacts[0].body, project.artifacts[0].body);
  assert.deepEqual(imported.data.phases, saved.data.phases);

  const before = await call(owner, '/api/workspace', 200);
  project.artifacts[0].body = '文書から取り込んだ文字\u0000';
  await call(owner, '/api/projects', 400, 'POST', { data: project });
  const path = '/api/projects/' + imported.id;
  await call(owner, path, 400, 'PUT', { data: project, revision: 1 });
  project.artifacts[0].body = '';
  const bytes = Buffer.byteLength(JSON.stringify({ ...project, updatedAt: imported.data.updatedAt }));
  project.artifacts[0].body = 'x'.repeat(maxProjectJsonBytes - bytes + 1);
  await call(owner, '/api/projects', 413, 'POST', { data: project });
  assert.deepEqual((await call(owner, '/api/workspace', 200)).projects, before.projects);
  assert.equal((await call(owner, path, 200)).revision, 1);
  const names = ['大容量プロジェクトの並行更新1', '大容量プロジェクトの並行更新2'];
  const writers = [owner, owner.fork()];
  const saves = await Promise.all(
    names.map((name, index) =>
      writers[index](path, {
        method: 'PUT',
        headers: { Origin: base.origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { ...imported.data, name }, revision: 1 }),
      }),
    ),
  );
  assert.deepEqual(saves.map((response) => response.status).sort(), [200, 409]);
  const winner = saves.findIndex((response) => response.status === 200);
  assert.equal((await saves[winner].json()).revision, 2);
  const reopened = await call(owner, path, 200);
  assert.equal(reopened.revision, 2);
  assert.equal(reopened.data.name, names[winner]);
  assert.equal(reopened.data.artifacts[0].body, imported.data.artifacts[0].body);
});

test('作成者だけが自分の工程テンプレートを使え、未選択なら工程なしになる', async () => {
  const [owner, editor, viewer, outsider] = await Promise.all(
    ['owner', 'editor', 'viewer', 'outsider'].map(login),
  );
  const name = '工程テンプレート ' + crypto.randomUUID();
  const blank = await call(owner, '/api/projects', 201, 'POST', { name: '未選択' });
  assert.deepEqual(blank.data.phases, []);
  assert.deepEqual(blank.data.artifacts, []);
  const source = await call(owner, '/api/projects', 201, 'POST', {
    name: 'V字モデルから編集',
    templateId: 'v',
  });
  assert.equal(source.data.phases.length, 12);
  assert.equal(source.data.tasks.length, 12);
  source.data.phases.reverse();
  source.data.phases[0].why = '保存したテンプレートの工程ガイド';
  await call(owner, '/api/projects/' + source.id, 200, 'PUT', { data: source.data, revision: 1 });
  const path = '/api/process-templates';
  await call(owner, path, 400, 'POST', { name, projectId: blank.id });
  await call(outsider, path, 404, 'POST', { name, projectId: source.id });
  for (const [username, role, member] of [
    ['editor', 'editor', editor],
    ['viewer', 'viewer', viewer],
  ] as const) {
    const invite = await call(owner, '/api/projects/' + source.id + '/invitations', 201, 'POST', {
      email: username + '@example.test',
      role,
    });
    await call(member, '/api/invitations/' + invite.id + '/accept', 200, 'POST');
  }
  await call(viewer, path, 403, 'POST', { name, projectId: source.id });
  const saved = await call(editor, path, 201, 'POST', { name, projectId: source.id });
  assert.equal(saved.phaseCount, 12);
  await call(editor, path, 409, 'POST', { name, projectId: source.id });
  const workspace = (session: ReturnType<typeof browser>) => call(session, '/api/workspace', 200);
  assert.ok(
    (await workspace(editor)).processTemplates.some((item: Record<string, string>) => item.id === saved.id),
  );
  assert.ok(
    !(await workspace(owner)).processTemplates.some((item: Record<string, string>) => item.id === saved.id),
  );
  const newProject = { name: '工程を再利用', templateId: saved.id };
  await call(owner, '/api/projects', 404, 'POST', newProject);
  await call(owner, path + '/' + saved.id, 404, 'DELETE');
  const created = await call(editor, '/api/projects', 201, 'POST', newProject);
  assert.deepEqual(created.data.phases, source.data.phases);
  assert.deepEqual(created.data.tasks, []);
  assert.deepEqual(created.data.artifacts, []);
  assert.deepEqual(created.data.features, []);
  await call(editor, path + '/' + saved.id, 200, 'DELETE');
  await call(editor, '/api/projects', 404, 'POST', newProject);
  assert.deepEqual((await call(editor, '/api/projects/' + created.id, 200)).data, created.data);
});
