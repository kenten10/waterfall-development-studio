import { Inject, Injectable, Catch, type ExecutionContext, type ArgumentsHost } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Pool } from 'pg';
import { makeAuth } from './oidc.mjs';
import type { Account } from './project.service.mjs';
import { RequestError, reject, uuid } from './request.mjs';
export type Request = IncomingMessage & { account: Account };
function send(res: import('node:http').ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

@Catch()
export class ApiErrors {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>();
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
}
@Injectable()
export class SessionService {
  readonly origin = new URL(process.env.WORKBENCH_ORIGIN ?? '');
  readonly auth: ReturnType<typeof makeAuth>;
  constructor(@Inject(Pool) pool: Pool) {
    if (this.origin.href !== this.origin.origin + '/') throw Error('Invalid origin');
    this.auth = makeAuth(pool, this.origin, new URL(process.env.OIDC_ISSUER ?? ''), process.env);
  }
}
@Injectable()
export class OriginGuard {
  constructor(@Inject(SessionService) private readonly session: SessionService) {}
  canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    http.getResponse<ServerResponse>().setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.headers.origin !== this.session.origin.origin)
      reject(403, 'リクエスト元が不正です。');
    if (!this.session.auth.matchesSession(req)) reject(401, 'ログイン状態が変わりました。');
    return true;
  }
}
@Injectable()
export class AccountGuard {
  constructor(@Inject(SessionService) private readonly session: SessionService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request & { params: Record<string, string> }>();
    const account = await this.session.auth.account(req);
    if (!account) reject(401, 'ログインしてください。');
    for (const id of Object.values(req.params)) if (!uuid.test(id)) reject(404, 'ページが見つかりません。');
    req.account = account;
    return true;
  }
}
