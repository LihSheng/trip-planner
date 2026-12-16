// @vitest-environment node
import { readFile } from 'node:fs/promises';
import {
  Client,
  discoverOAuthProtectedResourceMetadata,
  extractResourceMetadataUrl,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { memorySkillFiles, SkillsExtension } from '@modelcontextprotocol/server/ext/skills';
import { afterEach, describe, expect, it } from 'vitest';
import { createRemoteHandler } from './remote';
import { createSupabaseTokenVerifier } from './remoteAuth';
import { createMemoryStore, type TripStore } from './store';

const PROJECT = 'https://abc.supabase.co';
const ISSUER = `${PROJECT}/auth/v1`;
const SERVER_URL = `${PROJECT}/functions/v1/trip-planner-mcp`;
const METADATA_URL = `${SERVER_URL}/.well-known/oauth-protected-resource`;

const ALICE = { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com' };
const BOB = { id: '22222222-2222-4222-8222-222222222222', email: 'bob@example.com' };

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function jwt(claims: Record<string, unknown>): string {
  return `${base64url({ alg: 'ES256', typ: 'JWT' })}.${base64url(claims)}.signature`;
}

const inOneHour = () => Math.floor(Date.now() / 1000) + 3600;
const oauthToken = (user: typeof ALICE, extra: Record<string, unknown> = {}) =>
  jwt({ sub: user.id, email: user.email, iss: ISSUER, aud: 'authenticated', exp: inOneHour(), client_id: 'agent-client', ...extra });

const revoked = new Set<string>();

/** Stands in for Supabase Auth's GET /auth/v1/user: it knows Alice's and Bob's tokens unless they were revoked. */
const fakeAuth: typeof fetch = async (input, init) => {
  expect(String(input)).toBe(`${ISSUER}/user`);
  const token = new Headers(init?.headers).get('Authorization')?.replace(/^Bearer /, '') ?? '';
  if (revoked.has(token)) return Response.json({ msg: 'session not found' }, { status: 403 });
  const sub = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()).sub;
  const user = [ALICE, BOB].find((candidate) => candidate.id === sub);
  return user ? Response.json(user) : Response.json({ msg: 'invalid JWT' }, { status: 401 });
};

const stores = new Map<string, TripStore>();
const planningGuide = await readFile(new URL('./skills/plan-trip/SKILL.md', import.meta.url), 'utf8');

const handler = createRemoteHandler({
  resourceUrl: SERVER_URL,
  authorizationServer: ISSUER,
  verifier: createSupabaseTokenVerifier({ supabaseUrl: PROJECT, publishableKey: 'publishable', fetchImpl: fakeAuth }),
  createStore: (session) => {
    if (!stores.has(session.user.id)) stores.set(session.user.id, createMemoryStore({ id: session.user.id, email: session.user.email ?? '' }));
    return stores.get(session.user.id)!;
  },
  findPlaces: async () => [],
  planningGuide,
  loadSkills: () => SkillsExtension.load(memorySkillFiles({ 'plan-trip/SKILL.md': planningGuide })),
  appUrl: 'https://example.test/trip-planner/',
});

/** Sends the client's HTTP requests straight to the handler, as the Supabase gateway would. */
const toHandler = (input: string | URL | Request, init?: RequestInit) => handler(new Request(input, init));

const clients: Client[] = [];

async function connect(token: string, mode: 'auto' | 'legacy' = 'auto') {
  const transport = new StreamableHTTPClientTransport(new URL(SERVER_URL), {
    fetch: toHandler,
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: 'remote-test', version: '1.0.0' }, { versionNegotiation: { mode } });
  clients.push(client);
  await client.connect(transport);
  return client;
}

async function post(token?: string) {
  return toHandler(SERVER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  stores.clear();
  revoked.clear();
});

describe('remote MCP server (Streamable HTTP with OAuth)', () => {
  it('answers a request without a token with 401 and a pointer to the sign-in', async () => {
    const response = await post();
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain(`resource_metadata="${METADATA_URL}"`);
    expect(extractResourceMetadataUrl(response)?.href).toBe(METADATA_URL);

    const metadata = await discoverOAuthProtectedResourceMetadata(SERVER_URL, { resourceMetadataUrl: METADATA_URL }, toHandler);
    expect(metadata).toMatchObject({ resource: SERVER_URL, authorization_servers: [ISSUER], bearer_methods_supported: ['header'] });
  });

  it('lets browser-based clients read the metadata and send requests (CORS)', async () => {
    const preflight = await toHandler(SERVER_URL, { method: 'OPTIONS' });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('authorization');
    expect((await post()).headers.get('Access-Control-Expose-Headers')).toContain('www-authenticate');
  });

  it('refuses a website session token, which has no OAuth client', async () => {
    const websiteToken = jwt({ sub: ALICE.id, iss: ISSUER, aud: 'authenticated', exp: inOneHour() });
    const response = await post(websiteToken);
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain('invalid_token');
  });

  it('refuses tokens that are revoked, expired or from another project', async () => {
    const token = oauthToken(ALICE);
    revoked.add(token);
    expect((await post(token)).status).toBe(401);
    expect((await post(oauthToken(ALICE, { exp: 1_000 }))).status).toBe(401);
    expect((await post(oauthToken(ALICE, { iss: 'https://other.supabase.co/auth/v1' }))).status).toBe(401);
    expect((await post('not-a-jwt')).status).toBe(401);
  });

  it('serves the tools and the plan-trip skill, and saves as the signed-in user', async () => {
    const alice = await connect(oauthToken(ALICE));
    expect(alice.getNegotiatedProtocolVersion()).toBe('2026-07-28');
    expect((await alice.listTools()).tools).toHaveLength(16);
    expect((await new SkillsClient(alice).list()).skills.map((skill) => skill.frontmatter.name)).toEqual(['plan-trip']);

    const created = await alice.callTool({ name: 'create_trip', arguments: { name: 'Batam weekend', startDate: '2027-01-15', days: 2, currency: 'SGD' } });
    expect(created.isError).toBeFalsy();
    expect(await stores.get(ALICE.id)?.list()).toHaveLength(1);

    const bob = await connect(oauthToken(BOB));
    const bobTrips = await bob.callTool({ name: 'list_trips', arguments: {} });
    expect((bobTrips.structuredContent as { trips: unknown[] }).trips).toEqual([]);
  });

  it('still serves clients that use the 2025 protocol', async () => {
    const client = await connect(oauthToken(ALICE), 'legacy');
    expect(client.getNegotiatedProtocolVersion()).toBe('2025-11-25');
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain('create_trip');
  });
});
