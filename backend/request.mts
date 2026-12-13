import { maxProjectJsonBytes } from '../src/core.mjs';
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Allow space for the data wrapper and the revision in an update request.
const maxBody = maxProjectJsonBytes + 1024;
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export function reject(status: number, message: string): never {
  throw new RequestError(status, message);
}
export async function readJson(req: import('node:http').IncomingMessage, limit = maxBody) {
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
