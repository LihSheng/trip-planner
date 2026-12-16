/**
 * The remote Trip Planner MCP server: Streamable HTTP with OAuth sign-in.
 * It works with any runtime that has the web Request and Response types, such as
 * Supabase Edge Functions (Deno). See mcp/edge.ts for the Supabase set-up.
 *
 * - `GET <server url>/.well-known/oauth-protected-resource` returns the OAuth Protected Resource
 *   Metadata (RFC 9728). It names Supabase Auth as the authorization server.
 * - Every other request needs `Authorization: Bearer <access token>`. Without a valid token the
 *   answer is 401 with a `WWW-Authenticate` header that points to that metadata, so an agent
 *   can find the sign-in by itself.
 * - With a valid token, the request goes to the same MCP server as the stdio version, with a
 *   store that uses that token. So row-level security applies, as on the website.
 */
import { createMcpHandler, requireBearerAuth, type McpServer, type OAuthTokenVerifier } from '@modelcontextprotocol/server';
import type { FindPlaces } from './geocode';
import { sessionFromAuthInfo } from './remoteAuth';
import { createTripPlannerServer, type AttachableSkills } from './server';
import type { StoreSession, TripStore } from './store';

export const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource';

export interface RemoteHandlerOptions {
  /** The public URL of this MCP server, which agents connect to. It is the OAuth resource identifier. */
  resourceUrl: string;
  /** The OAuth issuer, for Supabase `https://<ref>.supabase.co/auth/v1`. */
  authorizationServer: string;
  verifier: OAuthTokenVerifier;
  /** Makes a store that reads and saves as the signed-in user. */
  createStore: (session: StoreSession) => TripStore;
  findPlaces: FindPlaces;
  planningGuide: string;
  /** Called for each request, because a skills catalog keeps track of the servers that it is attached to. */
  loadSkills?: () => Promise<AttachableSkills>;
  appUrl?: string;
  onError?: (error: Error) => void;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, accept, last-event-id, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name',
  'Access-Control-Expose-Headers': 'www-authenticate, mcp-session-id, mcp-protocol-version',
  'Access-Control-Max-Age': '86400',
};

/** Bearer tokens are not sent by browsers on their own, so any origin may call the server (no cookies are used). */
function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS_HEADERS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function createRemoteHandler(options: RemoteHandlerOptions): (request: Request) => Promise<Response> {
  const resourceUrl = options.resourceUrl.replace(/\/$/, '');
  const metadataUrl = `${resourceUrl}${PROTECTED_RESOURCE_PATH}`;
  const metadata = {
    resource: resourceUrl,
    authorization_servers: [options.authorizationServer.replace(/\/$/, '')],
    bearer_methods_supported: ['header'],
    resource_name: 'Trip Planner',
  };

  const gate = requireBearerAuth({ verifier: options.verifier, resourceMetadataUrl: metadataUrl });

  const mcp = createMcpHandler(async ({ authInfo }): Promise<McpServer> => createTripPlannerServer({
    store: options.createStore(sessionFromAuthInfo(authInfo)),
    findPlaces: options.findPlaces,
    planningGuide: options.planningGuide,
    skills: await options.loadSkills?.(),
    appUrl: options.appUrl,
  }), { onerror: options.onError });

  return async (request) => {
    if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }));

    if (new URL(request.url).pathname.endsWith(PROTECTED_RESOURCE_PATH)) {
      if (request.method !== 'GET') return withCors(new Response(null, { status: 405, headers: { Allow: 'GET, OPTIONS' } }));
      return withCors(Response.json(metadata));
    }

    const auth = await gate(request);
    if (auth instanceof Response) return withCors(auth);
    return withCors(await mcp.fetch(request, { authInfo: auth }));
  };
}
