/**
 * Sign-in for the remote (HTTP) MCP server. The agent signs in to Supabase Auth with OAuth 2.1
 * and sends the access token with each request. This file checks that token.
 *
 * Supabase Auth puts "authenticated" in the `aud` claim of every token and does not support
 * the OAuth `resource` parameter (RFC 8707), so the server cannot check the audience in the usual way.
 * Instead it accepts only tokens that Supabase Auth gave to an OAuth client (they carry a `client_id` claim).
 * A website session token has no `client_id`, so it does not work here.
 *
 * Then Supabase Auth itself checks the token (GET /auth/v1/user). So a token that the user revoked,
 * or a session that ended, stops working at once. The database checks the token again for each query,
 * and row-level security limits the agent to the trips that the user can open.
 */
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server';
import type { StoreSession } from './store';

export interface SupabaseTokenVerifierOptions {
  /** The Supabase project URL, for example https://abc.supabase.co. */
  supabaseUrl: string;
  /** The project's publishable (anon) key. */
  publishableKey: string;
  /** The `iss` claim to accept. Default: <supabaseUrl>/auth/v1. A custom domain changes it. */
  issuer?: string;
  fetchImpl?: typeof fetch;
}

interface AccessTokenClaims {
  sub?: string;
  exp?: number;
  email?: string;
  client_id?: string;
  iss?: string;
}

function invalid(message: string): OAuthError {
  return new OAuthError(OAuthErrorCode.InvalidToken, message);
}

/** Reads the claims of a JWT without checking the signature. Supabase Auth checks the signature next. */
export function readJwtClaims(token: string): AccessTokenClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw invalid('The access token is not a JWT.');
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
    const claims = JSON.parse(json) as unknown;
    if (!claims || typeof claims !== 'object') throw new Error('not an object');
    return claims as AccessTokenClaims;
  } catch {
    throw invalid('The access token cannot be read.');
  }
}

/** The signed-in user that the tools act for. The verifier puts it in `AuthInfo.extra`. */
export function sessionFromAuthInfo(authInfo: AuthInfo | undefined): StoreSession {
  const user = authInfo?.extra?.user as StoreSession['user'] | undefined;
  if (!authInfo?.token || !user?.id) throw new Error('This request has no verified sign-in.');
  return { accessToken: authInfo.token, user };
}

export function createSupabaseTokenVerifier(options: SupabaseTokenVerifierOptions): OAuthTokenVerifier {
  const supabaseUrl = options.supabaseUrl.replace(/\/$/, '');
  const authUrl = `${supabaseUrl}/auth/v1`;
  const issuer = (options.issuer ?? authUrl).replace(/\/$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      const claims = readJwtClaims(token);
      if (typeof claims.client_id !== 'string' || !claims.client_id) {
        throw invalid('This token is not from an OAuth sign-in. Connect the agent to this server with OAuth.');
      }
      if (claims.iss !== issuer) throw invalid('This token is from another sign-in service.');
      if (typeof claims.exp !== 'number' || claims.exp <= Date.now() / 1000) throw invalid('The access token expired.');

      let response: Response;
      try {
        response = await fetchImpl(`${authUrl}/user`, {
          headers: { apikey: options.publishableKey, Authorization: `Bearer ${token}` },
        });
      } catch {
        throw new OAuthError(OAuthErrorCode.ServerError, 'The sign-in service cannot be reached.');
      }
      if (response.status === 401 || response.status === 403) throw invalid('The access token is not valid or was revoked.');
      if (!response.ok) throw new OAuthError(OAuthErrorCode.ServerError, `The sign-in check failed (${response.status}).`);

      const user = await response.json() as { id?: string; email?: string };
      if (!user.id || user.id !== claims.sub) throw invalid('The access token does not match a user.');

      return {
        token,
        clientId: claims.client_id,
        scopes: [],
        expiresAt: claims.exp,
        extra: { user: { id: user.id, email: user.email } },
      };
    },
  };
}
