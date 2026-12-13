import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';

const randomToken = () => randomBytes(32).toString('base64url');
export const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const validToken = (token: string | undefined): token is string => /^[A-Za-z0-9_-]{43}$/.test(token ?? '');
const readCookie = (req: IncomingMessage, name: string) => {
  const prefix = name + '=';
  return (req.headers.cookie ?? '')
    .split(/;\s*/)
    .find((pair) => pair.startsWith(prefix))
    ?.slice(prefix.length);
};

export function makeAuth(pool: import('pg').Pool, origin: URL, issuer: URL, env: NodeJS.ProcessEnv) {
  const dev = env.WORKBENCH_LOCAL_OIDC === '1';
  const loopback = (url: URL) => url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if (
    dev
      ? !(loopback(origin) && loopback(issuer))
      : origin.protocol !== 'https:' || issuer.protocol !== 'https:'
  ) {
    throw Error('Invalid public origin or OIDC issuer');
  }
  const backchannel = env.OIDC_LOCAL_BACKCHANNEL ? new URL(env.OIDC_LOCAL_BACKCHANNEL) : null;
  if (
    backchannel &&
    (!dev || backchannel.origin !== 'http://identity:8080' || backchannel.href !== backchannel.origin + '/')
  ) {
    throw Error('Invalid local OIDC backchannel');
  }
  const clientId = env.OIDC_CLIENT_ID;
  if (!clientId || (!dev && !env.OIDC_CLIENT_SECRET)) throw Error('OIDC client is not configured');
  const sessionName = dev ? 'wb_session_' + origin.port : '__Host-wb_session';
  const attemptName = dev ? 'wb_login_' + origin.port : '__Host-wb_login';
  const cookie = (name: string, value: string, seconds: number) =>
    name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + seconds + (dev ? '' : '; Secure');
  const callback = new URL('/auth/callback', origin);
  let configPromise: Promise<oidc.Configuration> | undefined;
  function configuration() {
    configPromise ??= oidc
      .discovery(issuer, clientId!, env.OIDC_CLIENT_SECRET, undefined, {
        execute: dev
          ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
          : [oidc.enableNonRepudiationChecks],
        [oidc.customFetch]: (input, options) => {
          const url = new URL(input);
          if (backchannel && url.origin === issuer.origin)
            return fetch(new URL(url.pathname + url.search, backchannel), options as RequestInit);
          return fetch(url, options as RequestInit);
        },
      })
      .catch((error) => {
        configPromise = undefined;
        throw error;
      });
    return configPromise;
  }
  function redirect(res: ServerResponse, location: string | URL, cookies: string[]) {
    res.writeHead(303, { Location: String(location), 'Set-Cookie': cookies });
    res.end();
  }
  const sessionTag = (token: string) => hash('wds-session-v1:' + token);
  return {
    matchesSession(req: IncomingMessage) {
      const expected = req.headers['x-wds-session'];
      const token = readCookie(req, sessionName);
      return expected === undefined || (validToken(token) && expected === sessionTag(token));
    },
    async begin(res: ServerResponse) {
      const configurationValue = await configuration();
      const browser = randomToken();
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      await pool.query('DELETE FROM login_attempts WHERE expires <= now()');
      await pool.query('DELETE FROM sessions WHERE expires <= now()');
      await pool.query('INSERT INTO login_attempts(browser_hash,state,verifier,nonce) VALUES ($1,$2,$3,$4)', [
        hash(browser),
        state,
        verifier,
        nonce,
      ]);
      redirect(
        res,
        oidc.buildAuthorizationUrl(configurationValue, {
          redirect_uri: callback.href,
          scope: 'openid email',
          state,
          nonce,
          prompt: 'login',
          code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
          code_challenge_method: 'S256',
        }),
        [cookie(attemptName, browser, 600)],
      );
    },
    async complete(req: IncomingMessage, res: ServerResponse, url: URL) {
      const browser = readCookie(req, attemptName);
      if (!validToken(browser)) return false;
      const {
        rows: [attempt],
      } = await pool.query(
        'DELETE FROM login_attempts WHERE browser_hash=$1 AND expires>now() RETURNING state,verifier,nonce',
        [hash(browser)],
      );
      if (!attempt) return false;
      let claims;
      try {
        const result = await oidc.authorizationCodeGrant(
          await configuration(),
          new URL(callback.href + url.search),
          {
            expectedState: attempt.state,
            expectedNonce: attempt.nonce,
            pkceCodeVerifier: attempt.verifier,
            idTokenExpected: true,
          },
        );
        claims = result.claims();
      } catch {
        return false;
      }
      if (
        !claims?.sub ||
        claims.email_verified !== true ||
        typeof claims.email !== 'string' ||
        claims.email.length > 254
      )
        return false;
      const {
        rows: [account],
      } = await pool.query(
        'INSERT INTO accounts(issuer,subject,email) VALUES ($1,$2,$3) ON CONFLICT (issuer,subject) DO UPDATE SET email=excluded.email RETURNING id',
        [issuer.href, claims.sub, claims.email.trim().toLowerCase()],
      );
      const previous = readCookie(req, sessionName);
      if (validToken(previous))
        await pool.query('DELETE FROM sessions WHERE token_hash=$1', [hash(previous)]);
      const token = randomToken();
      await pool.query('INSERT INTO sessions(token_hash,account_id) VALUES ($1,$2)', [
        hash(token),
        account.id,
      ]);
      redirect(res, '/', [cookie(sessionName, token, 28800), cookie(attemptName, '', 0)]);
      return true;
    },
    async account(req: IncomingMessage) {
      const token = readCookie(req, sessionName);
      if (!validToken(token)) return null;
      const {
        rows: [account],
      } = await pool.query(
        'SELECT a.id,a.email FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires>now()',
        [hash(token)],
      );
      return account
        ? {
            ...account,
            sessionTag: sessionTag(token),
            draftKey: hash('waterfall-conflict-draft-v1:' + token),
          }
        : null;
    },
    async logout(req: IncomingMessage, res: ServerResponse) {
      const token = readCookie(req, sessionName);
      if (validToken(token)) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [hash(token)]);
      res.setHeader('Set-Cookie', cookie(sessionName, '', 0));
    },
  };
}
