import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const token = () => randomBytes(24).toString('base64url');
const env = 'WORKBENCH_DB_PASSWORD=' + token() + '\nWORKBENCH_DEV_PASSWORD=' + token() + '\n';
try {
  await writeFile(new URL('../../.env', import.meta.url), env, { flag: 'wx', mode: 0o600 });
  console.log('ローカル用の設定を .env に作成しました。');
} catch (error) {
  if (!(error instanceof Error && 'code' in error) || error.code !== 'EEXIST') throw error;
  console.log('既存の .env を使います。');
}
