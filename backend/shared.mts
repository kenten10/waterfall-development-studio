import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import {
  builtInProcessTemplates,
  copyProcessPhases,
  maxProjectJsonBytes,
  processTemplateName,
  projectFromProcess,
  validate,
} from '../src/core.mjs';
import { makeAuth } from './oidc.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const managers = ['owner', 'admin'];
const writers = [...managers, 'editor'];
const contributorRoles = ['editor', 'viewer'];
const assignableRoles = ['admin', ...contributorRoles];
const managedRoles = (actorRole: string) => (actorRole === 'owner' ? assignableRoles : contributorRoles);
// Allow space for the data wrapper and the revision in an update request.
const maxBody = maxProjectJsonBytes + 1024;
const unsupportedJsonbCharacter = /[\u0000\uD800-\uDFFF]/u;
const revisionConflict = '他のユーザーが更新しました。プロジェクトを開き直してから再編集してください。';
class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
function reject(status: number, message: string): never {
  throw new RequestError(status, message);
}
function send(res: import('node:http').ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
async function readJson(req: import('node:http').IncomingMessage, limit = maxBody) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    reject(415, 'JSONを指定してください。');
  const chunks = [];
  let size = 0;
  if (Number(req.headers['content-length']) > limit) reject(413, 'データが大きすぎます。');
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) reject(413, 'データが大きすぎます。');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Invalid input is reported without reflecting parser details.
  }
  reject(400, 'JSONの形式が不正です。');
}
function projectData(value: unknown) {
  let data;
  let serialized;
  try {
    const { version, name, phases, tasks, artifacts, features, testCases, projectInfo, records, testPlan } =
      validate(value);
    data = {
      version,
      name,
      phases,
      tasks,
      artifacts,
      features,
      testCases,
      projectInfo,
      records,
      testPlan,
      updatedAt: new Date().toISOString(),
    };
    serialized = JSON.stringify(data, (key, field) => {
      if (
        unsupportedJsonbCharacter.test(key) ||
        (typeof field === 'string' && unsupportedJsonbCharacter.test(field))
      ) {
        reject(400, 'プロジェクトデータに保存できない文字が含まれています。');
      }
      return field;
    });
  } catch (error) {
    if (error instanceof RequestError) throw error;
    reject(400, 'プロジェクトデータの形式を確認してください。');
  }
  const bytes = Buffer.byteLength(serialized);
  if (bytes > maxProjectJsonBytes) reject(413, 'プロジェクトデータは24 MiB以下にしてください。');
  return { data, serialized, bytes };
}

function allowProjectTransferTime(db: import('pg').PoolClient) {
  // JSONB compression and transfer can take longer for large documents.
  return db.query("SET LOCAL statement_timeout = '15s'");
}

export async function createSharedApp(env: NodeJS.ProcessEnv) {
  const origin = new URL(env.WORKBENCH_ORIGIN ?? '');
  if (origin.href !== origin.origin + '/') throw Error('WORKBENCH_ORIGIN must be an origin');
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
  });
  pool.on('error', (error) =>
    console.error('Database connection error', 'code' in error ? error.code : error.name),
  );
  async function transaction<T>(action: (db: import('pg').PoolClient) => Promise<T>) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const result = await action(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  }
  const auth = makeAuth(pool, origin, new URL(env.OIDC_ISSUER ?? ''), env);
  await transaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(1475551334)');
    await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  });

  async function requireProjectRole(
    db: import('pg').PoolClient,
    project: string,
    account: string,
    allowed: string[],
  ) {
    const {
      rows: [member],
    } = await db.query('SELECT role FROM project_members WHERE project_id=$1 AND account_id=$2', [
      project,
      account,
    ]);
    if (!member) reject(404, 'プロジェクトが見つかりません。');
    if (!allowed.includes(member.role)) reject(403, 'この操作の権限がありません。');
    return member.role;
  }

  async function authorizedWrite<T>(
    project: string,
    account: string,
    allowed: string[],
    action: (db: import('pg').PoolClient, revision: number, role: string) => Promise<T>,
    { failOnBusy = false } = {},
  ) {
    return transaction(async (db) => {
      // Check the role before exposing contention, and again once the row is locked.
      if (failOnBusy) await requireProjectRole(db, project, account, allowed);
      let locked;
      try {
        const lockMode = failOnBusy ? 'FOR UPDATE OF p NOWAIT' : 'FOR UPDATE OF p';
        const { rows } = await db.query(
          'SELECT p.revision FROM projects p JOIN project_members m ON m.project_id=p.id WHERE p.id=$1 AND m.account_id=$2 ' +
            lockMode,
          [project, account],
        );
        locked = rows[0];
      } catch (error) {
        if (failOnBusy && error instanceof Error && 'code' in error && error.code === '55P03') {
          reject(409, '別の処理がこのプロジェクトを更新中です。完了後に開き直してください。');
        }
        throw error;
      }
      if (!locked) reject(404, 'プロジェクトが見つかりません。');
      const actorRole = await requireProjectRole(db, project, account, allowed);
      return action(db, locked.revision, actorRole);
    });
  }

  async function acceptInvitation(invitation: string, account: { id: string; email: string }) {
    return transaction(async (db) => {
      const {
        rows: [target],
      } = await db.query('SELECT project_id FROM invitations WHERE id=$1 AND email=$2 AND expires>now()', [
        invitation,
        account.email,
      ]);
      if (!target) reject(404, '有効な招待が見つかりません。');
      await db.query('SELECT id FROM projects WHERE id=$1 FOR UPDATE', [target.project_id]);
      const {
        rows: [accepted],
      } = await db.query(
        'DELETE FROM invitations WHERE id=$1 AND email=$2 AND expires>now() RETURNING project_id,role',
        [invitation, account.email],
      );
      if (!accepted) reject(404, '有効な招待が見つかりません。');
      await db.query(
        'INSERT INTO project_members(project_id,account_id,role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
        [accepted.project_id, account.id, accepted.role],
      );
      return { id: accepted.project_id };
    });
  }

  return async function handleShared(
    req: import('node:http').IncomingMessage,
    res: import('node:http').ServerResponse,
    url: URL,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (req.method !== 'GET' && req.headers.origin !== origin.origin)
        reject(403, 'リクエスト元が不正です。');
      if (req.method === 'GET' && url.pathname === '/auth/login') return await auth.begin(res);
      if (req.method === 'GET' && url.pathname === '/auth/callback') {
        if (!(await auth.complete(req, res, url)))
          reject(400, 'ログインを確認できませんでした。最初からお試しください。');
        return;
      }
      if (req.method === 'POST' && url.pathname === '/auth/logout') {
        await auth.logout(req, res);
        return send(res, 200, {});
      }

      const account = await auth.account(req);
      if (!account) reject(401, 'ログインしてください。');
      if (req.method === 'GET' && url.pathname === '/api/workspace') {
        const [projects, invitations, templates] = await Promise.all([
          pool.query(
            "SELECT p.id,p.data->>'name' AS name,m.role FROM projects p JOIN project_members m ON m.project_id=p.id WHERE m.account_id=$1 ORDER BY name,p.id",
            [account.id],
          ),
          pool.query(
            "SELECT i.id,p.data->>'name' AS name,i.role FROM invitations i JOIN projects p ON p.id=i.project_id WHERE i.email=$1 AND i.expires>now() ORDER BY i.expires",
            [account.email],
          ),
          pool.query(
            'SELECT id,name,jsonb_array_length(phases) AS "phaseCount" FROM process_templates WHERE account_id=$1 ORDER BY name,id',
            [account.id],
          ),
        ]);
        return send(res, 200, {
          email: account.email,
          draftKey: account.draftKey,
          projects: projects.rows,
          invitations: invitations.rows,
          processTemplates: templates.rows,
        });
      }
      if (url.pathname === '/api/process-templates' && req.method === 'POST') {
        const body = await readJson(req, 4096);
        let name;
        try {
          name = processTemplateName(body.name);
        } catch (error) {
          reject(400, error instanceof Error ? error.message : '入力が不正です');
        }
        if (
          unsupportedJsonbCharacter.test(name) ||
          typeof body.projectId !== 'string' ||
          !uuid.test(body.projectId)
        ) {
          reject(400, 'テンプレート名とプロジェクトを確認してください。');
        }
        const {
          rows: [source],
        } = await pool.query(
          "SELECT p.data->'phases' AS phases,m.role FROM projects p JOIN project_members m ON m.project_id=p.id WHERE p.id=$1 AND m.account_id=$2",
          [body.projectId, account.id],
        );
        if (!source) reject(404, 'プロジェクトが見つかりません。');
        if (!writers.includes(source.role)) reject(403, 'この操作の権限がありません。');
        if (!source.phases.length) reject(400, '工程を追加してからテンプレートとして保存してください。');
        const phases = copyProcessPhases(source.phases);
        const {
          rows: [saved],
        } = await pool.query(
          'INSERT INTO process_templates(account_id,name,phases) VALUES ($1,$2,$3) ON CONFLICT (account_id,name) DO NOTHING RETURNING id,name',
          [account.id, name, JSON.stringify(phases)],
        );
        if (!saved) reject(409, '同じ名前の工程テンプレートがすでにあります。');
        return send(res, 201, { ...saved, phaseCount: phases.length });
      }
      if (url.pathname === '/api/projects' && req.method === 'POST') {
        const body = await readJson(req);
        let input = body.data;
        if (!Object.hasOwn(body, 'data')) {
          const { name, templateId = null } = body;
          let process = templateId;
          if (templateId !== null && !builtInProcessTemplates.some(([id]) => id === templateId)) {
            if (typeof templateId !== 'string' || !uuid.test(templateId))
              reject(400, '工程テンプレートを確認してください。');
            const {
              rows: [source],
            } = await pool.query('SELECT phases FROM process_templates WHERE id=$1 AND account_id=$2', [
              templateId,
              account.id,
            ]);
            if (!source) reject(404, '工程テンプレートが見つかりません。');
            process = source.phases;
          }
          input = projectFromProcess(name, process);
        }
        const { data, serialized, bytes } = projectData(input);
        const project = await transaction(async (db) => {
          if (bytes > 1024 * 1024) await allowProjectTransferTime(db);
          const {
            rows: [created],
          } = await db.query('INSERT INTO projects(data) VALUES ($1) RETURNING id,revision', [serialized]);
          await db.query("INSERT INTO project_members(project_id,account_id,role) VALUES ($1,$2,'owner')", [
            created.id,
            account.id,
          ]);
          return { ...created, role: 'owner' };
        });
        return send(res, 201, { ...project, data });
      }

      const [, api, resource, id, section, target, extra] = url.pathname.split('/');
      if (api !== 'api' || !uuid.test(id ?? '') || extra !== undefined)
        reject(404, 'ページが見つかりません。');
      if (resource === 'process-templates' && section === undefined && req.method === 'DELETE') {
        const { rowCount } = await pool.query('DELETE FROM process_templates WHERE id=$1 AND account_id=$2', [
          id,
          account.id,
        ]);
        if (!rowCount) reject(404, '工程テンプレートが見つかりません。');
        return send(res, 200, {});
      }
      if (
        resource === 'invitations' &&
        section === 'accept' &&
        target === undefined &&
        req.method === 'POST'
      ) {
        return send(res, 200, await acceptInvitation(id, account));
      }
      if (resource !== 'projects') reject(404, 'ページが見つかりません。');
      if (section === undefined && req.method === 'GET') {
        const {
          rows: [project],
        } = await transaction(async (db) => {
          await allowProjectTransferTime(db);
          return db.query(
            'SELECT p.id,p.data,p.revision,m.role FROM projects p JOIN project_members m ON m.project_id=p.id WHERE p.id=$1 AND m.account_id=$2',
            [id, account.id],
          );
        });
        if (!project) reject(404, 'プロジェクトが見つかりません。');
        return send(res, 200, project);
      }
      if (section === undefined && req.method === 'PUT') {
        const body = await readJson(req);
        const { revision } = body;
        if (!Number.isSafeInteger(revision) || revision < 1 || revision > 2147483646)
          reject(400, '更新番号が不正です。');
        const result = await authorizedWrite(
          id,
          account.id,
          writers,
          async (db, currentRevision) => {
            if (revision !== currentRevision) reject(409, revisionConflict);
            const { data, serialized, bytes } = projectData(body.data);
            if (bytes > 1024 * 1024) await allowProjectTransferTime(db);
            const {
              rows: [updated],
            } = await db.query(
              'UPDATE projects SET data=$1, revision=revision+1 WHERE id=$2 AND revision=$3 RETURNING revision',
              [serialized, id, revision],
            );
            if (!updated) reject(409, revisionConflict);
            return { ...updated, data };
          },
          { failOnBusy: true },
        );
        return send(res, 200, result);
      }
      if (section === 'sharing' && target === undefined && req.method === 'GET') {
        const result = await authorizedWrite(id, account.id, managers, async (db) => {
          const members = await db.query(
            'SELECT a.id,a.email,m.role FROM project_members m JOIN accounts a ON a.id=m.account_id WHERE m.project_id=$1 ORDER BY a.email',
            [id],
          );
          const invitations = await db.query(
            'SELECT id,email,role,expires FROM invitations WHERE project_id=$1 AND expires>now() ORDER BY email',
            [id],
          );
          return { members: members.rows, invitations: invitations.rows };
        });
        return send(res, 200, result);
      }
      if (section === 'invitations' && target === undefined && req.method === 'POST') {
        const { email, role } = await readJson(req);
        const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (
          address.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
          !assignableRoles.includes(role)
        )
          reject(400, '招待先と権限を確認してください。');
        const invitation = await authorizedWrite(
          id,
          account.id,
          managers,
          async (db, _revision, actorRole) => {
            const allowed = managedRoles(actorRole);
            if (!allowed.includes(role)) reject(403, 'この権限を付与できません。');
            const { rowCount } = await db.query(
              'SELECT 1 FROM project_members m JOIN accounts a ON a.id=m.account_id WHERE m.project_id=$1 AND a.email=$2',
              [id, address],
            );
            if (rowCount) reject(409, 'すでに共有されています。');
            const {
              rows: [result],
            } = await db.query(
              `INSERT INTO invitations(project_id,email,role) VALUES ($1,$2,$3)
       ON CONFLICT (project_id,email) DO UPDATE SET id=gen_random_uuid(),role=excluded.role,expires=now()+interval '7 days'
       WHERE invitations.role=ANY($4::text[]) RETURNING id`,
              [id, address, role, allowed],
            );
            if (!result) reject(403, 'この招待を変更できません。');
            return result;
          },
        );
        return send(res, 201, invitation);
      }
      if (section === 'members' && uuid.test(target ?? '') && req.method === 'PATCH') {
        const { role } = await readJson(req, 4096);
        if (!assignableRoles.includes(role)) reject(400, '設定する権限を確認してください。');
        const result = await authorizedWrite(id, account.id, managers, async (db, _revision, actorRole) => {
          const allowed = managedRoles(actorRole);
          if (!allowed.includes(role)) reject(403, 'この権限を付与できません。');
          const {
            rows: [updated],
          } = await db.query(
            'UPDATE project_members SET role=$3 WHERE project_id=$1 AND account_id=$2 AND role=ANY($4::text[]) RETURNING role',
            [id, target, role, allowed],
          );
          if (!updated) reject(404, '対象が見つかりません。');
          return updated;
        });
        return send(res, 200, result);
      }
      if (
        ['members', 'invitations'].includes(section) &&
        uuid.test(target ?? '') &&
        req.method === 'DELETE'
      ) {
        await authorizedWrite(id, account.id, managers, async (db, _revision, actorRole) => {
          const query =
            section === 'members'
              ? 'DELETE FROM project_members WHERE project_id=$1 AND account_id=$2 AND role=ANY($3::text[])'
              : 'DELETE FROM invitations WHERE project_id=$1 AND id=$2 AND role=ANY($3::text[])';
          if (!(await db.query(query, [id, target, managedRoles(actorRole)])).rowCount)
            reject(404, '対象が見つかりません。');
        });
        return send(res, 200, {});
      }
      reject(404, 'ページが見つかりません。');
    } catch (error) {
      if (!(error instanceof RequestError)) {
        console.error('Shared request failed', error instanceof Error ? error.name : 'Unknown');
        if (!res.headersSent && !res.destroyed) send(res, 500, { error: '処理に失敗しました。' });
        return;
      }
      if (!res.headersSent && !res.destroyed) {
        if (error.status === 413) res.setHeader('Connection', 'close');
        send(res, error.status ?? 500, { error: error.status ? error.message : '処理に失敗しました。' });
      }
    }
  };
}
