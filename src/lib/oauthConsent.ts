import { supabasePublishableKey, supabaseUrl } from './supabaseConfig';

/** One app's request to act for the signed-in person, as Supabase Auth's OAuth 2.1 server describes it. */
export interface OAuthAuthorizationRequest {
  authorizationId: string;
  clientName: string;
  clientUri?: string;
  redirectUri: string;
  scope: string;
  userEmail?: string;
}

/** Either a request that waits for an answer, or one the person already answered, which only needs the redirect. */
export type OAuthAuthorization =
  | { kind: 'pending'; request: OAuthAuthorizationRequest }
  | { kind: 'answered'; redirectUrl: string };

interface AuthorizationResponse {
  authorization_id?: string;
  redirect_uri?: string;
  redirect_url?: string;
  scope?: string;
  client?: { id?: string; name?: string; uri?: string };
  user?: { email?: string };
}

const BLOCKED_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:']);

/** The redirect that Supabase returns goes back to the app. Refuse schemes that would run code in this page. */
export function safeRedirectUrl(value: unknown): string {
  if (typeof value !== 'string' || !value) throw new Error('The sign-in server did not say where to go next.');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('The sign-in server returned an address that is not valid.');
  }
  if (BLOCKED_SCHEMES.has(url.protocol)) throw new Error('The sign-in server returned an address that is not allowed.');
  return url.href;
}

function consentHeaders(accessToken: string): HeadersInit {
  return {
    apikey: supabasePublishableKey,
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };
}

async function readError(response: Response): Promise<Error> {
  try {
    const payload = (await response.json()) as { msg?: string; message?: string; error_description?: string };
    return new Error(payload.error_description ?? payload.message ?? payload.msg ?? `Request failed (${response.status})`);
  } catch {
    return new Error(`Request failed (${response.status})`);
  }
}

function authorizationUrl(authorizationId: string): string {
  return `${supabaseUrl}/auth/v1/oauth/authorizations/${encodeURIComponent(authorizationId)}`;
}

export async function loadOAuthAuthorization(accessToken: string, authorizationId: string): Promise<OAuthAuthorization> {
  const response = await fetch(authorizationUrl(authorizationId), { headers: consentHeaders(accessToken) });
  if (!response.ok) throw await readError(response);
  const payload = (await response.json()) as AuthorizationResponse;
  if (!payload.authorization_id) return { kind: 'answered', redirectUrl: safeRedirectUrl(payload.redirect_url) };
  return {
    kind: 'pending',
    request: {
      authorizationId: payload.authorization_id,
      clientName: payload.client?.name?.trim() || payload.client?.id || 'An unnamed app',
      clientUri: payload.client?.uri || undefined,
      redirectUri: payload.redirect_uri ?? '',
      scope: payload.scope ?? '',
      userEmail: payload.user?.email,
    },
  };
}

/** Sends the person's answer and returns the address that takes them back to the app. */
export async function answerOAuthAuthorization(accessToken: string, authorizationId: string, approve: boolean): Promise<string> {
  const response = await fetch(`${authorizationUrl(authorizationId)}/consent`, {
    method: 'POST',
    headers: consentHeaders(accessToken),
    body: JSON.stringify({ action: approve ? 'approve' : 'deny' }),
  });
  if (!response.ok) throw await readError(response);
  const payload = (await response.json()) as { redirect_url?: string };
  return safeRedirectUrl(payload.redirect_url);
}

/** Shows only the host of an address, which is the part a person can check. */
export function addressHost(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value).host || value;
  } catch {
    return value;
  }
}
