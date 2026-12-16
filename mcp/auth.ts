/**
 * Sign-in for the MCP server. The server keeps its own Supabase session in a file,
 * so it never shares (and never rotates) the browser session of the website.
 * Run `npm run mcp:login` once to make the file.
 */
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { supabasePublishableKey, supabaseUrl } from '../src/lib/supabaseConfig';

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  /** Unix time in seconds. */
  expiresAt: number;
  user: { id: string; email?: string };
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  expires_at?: number;
  user?: { id: string; email?: string };
}

const REFRESH_MARGIN_SECONDS = 60;

export class NotSignedInError extends Error {
  constructor(detail = 'The trip planner MCP server is not signed in.') {
    super(`${detail} Ask the user to run "npm run mcp:login" in the trip-planner folder, then try again.`);
  }
}

export function sessionFilePath(): string {
  return process.env.TRIP_PLANNER_SESSION_FILE ?? join(homedir(), '.trip-planner-mcp', 'session.json');
}

export async function readSession(path = sessionFilePath()): Promise<StoredSession | null> {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as Partial<StoredSession>;
    return parsed.accessToken && parsed.refreshToken && parsed.expiresAt && parsed.user?.id ? parsed as StoredSession : null;
  } catch {
    return null;
  }
}

export async function writeSession(session: StoredSession, path = sessionFilePath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 });
  await chmod(path, 0o600);
}

async function authFetch(path: string, init: { method?: string; body?: unknown; accessToken?: string }): Promise<Response> {
  const response = await fetch(`${supabaseUrl}/auth/v1/${path}`, {
    method: init.method ?? 'POST',
    headers: {
      apikey: supabasePublishableKey,
      'Content-Type': 'application/json',
      ...(init.accessToken ? { Authorization: `Bearer ${init.accessToken}` } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { msg?: string; error_description?: string; message?: string };
    throw new Error(payload.msg ?? payload.error_description ?? payload.message ?? `Sign-in request failed (${response.status}).`);
  }
  return response;
}

async function toSession(payload: TokenResponse): Promise<StoredSession> {
  const user = payload.user ?? await fetchUser(payload.access_token);
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt: payload.expires_at ?? Math.floor(Date.now() / 1000) + (payload.expires_in ?? 3600),
    user: { id: user.id, email: user.email },
  };
}

async function fetchUser(accessToken: string): Promise<{ id: string; email?: string }> {
  const response = await authFetch('user', { method: 'GET', accessToken });
  return response.json() as Promise<{ id: string; email?: string }>;
}

/** Sends the sign-in email. It does not make a new account. */
export async function requestEmailCode(email: string): Promise<void> {
  await authFetch('otp', { body: { email, create_user: false } });
}

/** Signs in with the 6-digit code from the email. */
export async function verifyEmailCode(email: string, code: string): Promise<StoredSession> {
  const response = await authFetch('verify', { body: { type: 'email', email, token: code } });
  return toSession(await response.json() as TokenResponse);
}

/** Signs in with the token from a sign-in link that was copied and not opened. */
export async function verifyLinkToken(tokenHash: string, type: string): Promise<StoredSession> {
  const response = await authFetch('verify', { body: { type, token_hash: tokenHash } });
  return toSession(await response.json() as TokenResponse);
}

/** Uses the tokens in the address that the website opened after the sign-in link. */
export async function sessionFromRedirect(accessToken: string, refreshToken: string, expiresAt?: number): Promise<StoredSession> {
  return toSession({ access_token: accessToken, refresh_token: refreshToken, expires_at: expiresAt, user: await fetchUser(accessToken) });
}

export async function refreshSession(refreshToken: string): Promise<StoredSession> {
  const response = await authFetch('token?grant_type=refresh_token', { body: { refresh_token: refreshToken } });
  return toSession(await response.json() as TokenResponse);
}

/** Returns a valid session from the file. It refreshes the session and saves the new tokens when needed. */
export function createSessionProvider(path = sessionFilePath()): () => Promise<StoredSession> {
  let refreshing: Promise<StoredSession> | null = null;
  return async () => {
    const session = await readSession(path);
    if (!session) throw new NotSignedInError();
    if (session.expiresAt - REFRESH_MARGIN_SECONDS > Date.now() / 1000) return session;
    refreshing ??= refreshSession(session.refreshToken)
      .then(async (fresh) => {
        await writeSession(fresh, path);
        return fresh;
      })
      .catch((reason: unknown) => {
        throw new NotSignedInError(`The saved sign-in expired (${reason instanceof Error ? reason.message : 'refresh failed'}).`);
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  };
}
