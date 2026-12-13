import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import {
  projectWriters as writers,
  builtInProcessTemplates,
  copyProcessPhases,
  maxProjectJsonBytes,
  processTemplateName,
  projectFromProcess,
  validate,
} from '../src/core.mjs';
import { Inject, Injectable } from '@nestjs/common';
import { reject, RequestError, uuid } from './request.mjs';
export type Account = { id: string; email: string; sessionTag: string; draftKey: string };
type Input = Record<string, unknown>;
const managers = ['owner', 'admin'];

const contributorRoles = ['editor', 'viewer'];
const assignableRoles = ['admin', ...contributorRoles];
const managedRoles = (actorRole: string) => (actorRole === 'owner' ? assignableRoles : contributorRoles);
const unsupportedJsonbCharacter = /[\u0000\uD800-\uDFFF]/u;
const revisionConflict = '他のユーザーが更新しました。プロジェクトを開き直してから再編集してください。';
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

@Injectable()
export class ProjectService {
  constructor(@Inject(Pool) private readonly pool: Pool) {}
  async onModuleDestroy() {
    await this.pool.end();
  }
  async transaction<T>(action: (db: import('pg').PoolClient) => Promise<T>) {
    const db = await this.pool.connect();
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
  async onModuleInit() {
    await this.transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(1475551334)');
      await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    });
  }
  async requireProjectRole(db: import('pg').PoolClient, project: string, account: string, allowed: string[]) {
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

  async authorizedWrite<T>(
    project: string,
    account: string,
    allowed: string[],
    action: (db: import('pg').PoolClient, revision: number, role: string) => Promise<T>,
    { failOnBusy = false } = {},
  ) {
    return this.transaction(async (db) => {
      // Check the role before exposing contention, and again once the row is locked.
      if (failOnBusy) await this.requireProjectRole(db, project, account, allowed);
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
      const actorRole = await this.requireProjectRole(db, project, account, allowed);
      return action(db, locked.revision, actorRole);
    });
  }

  async acceptInvitation(invitation: string, account: { id: string; email: string }) {
    return this.transaction(async (db) => {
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
  async workspace(account: Account) {
    const [projects, invitations, templates] = await Promise.all([
      this.pool.query(
        "SELECT p.id,p.data->>'name' AS name,m.role FROM projects p JOIN project_members m ON m.project_id=p.id WHERE m.account_id=$1 ORDER BY name,p.id",
        [account.id],
      ),
      this.pool.query(
        "SELECT i.id,p.data->>'name' AS name,i.role FROM invitations i JOIN projects p ON p.id=i.project_id WHERE i.email=$1 AND i.expires>now() ORDER BY i.expires",
        [account.email],
      ),
      this.pool.query(
        'SELECT id,name,jsonb_array_length(phases) AS "phaseCount" FROM process_templates WHERE account_id=$1 ORDER BY name,id',
        [account.id],
      ),
    ]);
    return {
      email: account.email,
      sessionTag: account.sessionTag,
      draftKey: account.draftKey,
      projects: projects.rows,
      invitations: invitations.rows,
      processTemplates: templates.rows,
    };
  }
  async saveTemplate(account: Account, body: Input) {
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
    } = await this.pool.query(
      "SELECT p.data->'phases' AS phases,m.role FROM projects p JOIN project_members m ON m.project_id=p.id WHERE p.id=$1 AND m.account_id=$2",
      [body.projectId, account.id],
    );
    if (!source) reject(404, 'プロジェクトが見つかりません。');
    if (!writers.includes(source.role)) reject(403, 'この操作の権限がありません。');
    if (!source.phases.length) reject(400, '工程を追加してからテンプレートとして保存してください。');
    const phases = copyProcessPhases(source.phases);
    const {
      rows: [saved],
    } = await this.pool.query(
      'INSERT INTO process_templates(account_id,name,phases) VALUES ($1,$2,$3) ON CONFLICT (account_id,name) DO NOTHING RETURNING id,name',
      [account.id, name, JSON.stringify(phases)],
    );
    if (!saved) reject(409, '同じ名前の工程テンプレートがすでにあります。');
    return { ...saved, phaseCount: phases.length };
  }
  async create(account: Account, body: Input) {
    let input = body.data;
    if (!Object.hasOwn(body, 'data')) {
      const { name, templateId = null } = body;
      if (typeof name !== 'string') reject(400, '名称を確認してください。');
      let process: string | null | import('../src/core.mjs').Phase[] =
        typeof templateId === 'string' ? templateId : null;
      if (templateId !== null && !builtInProcessTemplates.some(([id]) => id === templateId)) {
        if (typeof templateId !== 'string' || !uuid.test(templateId))
          reject(400, '工程テンプレートを確認してください。');
        const {
          rows: [source],
        } = await this.pool.query('SELECT phases FROM process_templates WHERE id=$1 AND account_id=$2', [
          templateId,
          account.id,
        ]);
        if (!source) reject(404, '工程テンプレートが見つかりません。');
        process = source.phases;
      }
      input = projectFromProcess(name, process);
    }
    const { data, serialized, bytes } = projectData(input);
    const project = await this.transaction(async (db) => {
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
    return { ...project, data };
  }
  async deleteTemplate(account: Account, id: string) {
    const { rowCount } = await this.pool.query(
      'DELETE FROM process_templates WHERE id=$1 AND account_id=$2',
      [id, account.id],
    );
    if (!rowCount) reject(404, '工程テンプレートが見つかりません。');
    return {};
  }
  async getProject(account: Account, id: string) {
    const {
      rows: [project],
    } = await this.transaction(async (db) => {
      await allowProjectTransferTime(db);
      return db.query(
        'SELECT p.id,p.data,p.revision,m.role FROM projects p JOIN project_members m ON m.project_id=p.id WHERE p.id=$1 AND m.account_id=$2',
        [id, account.id],
      );
    });
    if (!project) reject(404, 'プロジェクトが見つかりません。');
    return project;
  }
  async update(account: Account, id: string, body: Input) {
    const { revision } = body;
    if (
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      revision > 2147483646
    )
      reject(400, '更新番号が不正です。');
    const result = await this.authorizedWrite(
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
    return result;
  }
  async sharing(account: Account, id: string) {
    const result = await this.authorizedWrite(id, account.id, managers, async (db) => {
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
    return result;
  }
  async invite(account: Account, id: string, body: Input) {
    const { email, role } = body;
    const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (
      address.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
      typeof role !== 'string' ||
      !assignableRoles.includes(role)
    )
      reject(400, '招待先と権限を確認してください。');
    const invitation = await this.authorizedWrite(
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
    return invitation;
  }
  async changeRole(account: Account, id: string, target: string, body: Input) {
    const { role } = body;
    if (typeof role !== 'string' || !assignableRoles.includes(role))
      reject(400, '設定する権限を確認してください。');
    const result = await this.authorizedWrite(id, account.id, managers, async (db, _revision, actorRole) => {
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
    return result;
  }
  async remove(account: Account, id: string, section: string, target: string) {
    if (section !== 'members' && section !== 'invitations') reject(404, '対象が見つかりません。');
    await this.authorizedWrite(id, account.id, managers, async (db, _revision, actorRole) => {
      const query =
        section === 'members'
          ? 'DELETE FROM project_members WHERE project_id=$1 AND account_id=$2 AND role=ANY($3::text[])'
          : 'DELETE FROM invitations WHERE project_id=$1 AND id=$2 AND role=ANY($3::text[])';
      if (!(await db.query(query, [id, target, managedRoles(actorRole)])).rowCount)
        reject(404, '対象が見つかりません。');
    });
    return {};
  }
}
