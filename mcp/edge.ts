/**
 * The remote Trip Planner MCP server as a Supabase Edge Function.
 *
 * `npm run mcp:edge:build` bundles this file, the MCP SDK and the app code that it uses into
 * supabase/functions/trip-planner-mcp/dist/edge.js. The function's index.ts serves it with Deno.serve.
 * The bundle is needed because Deno cannot load the app's extensionless imports, and because it
 * carries the plan-trip skill text with it.
 *
 * Agents connect to https://<project ref>.supabase.co/functions/v1/trip-planner-mcp.
 */
import { memorySkillFiles, SkillsExtension } from '@modelcontextprotocol/server/ext/skills';
import { supabasePublishableKey, supabaseUrl } from '../src/lib/supabaseConfig';
import { createNominatimFinder } from './geocode';
import { createRemoteHandler } from './remote';
import { createSupabaseTokenVerifier } from './remoteAuth';
import { DEFAULT_APP_URL } from './server';
import { createSupabaseStore } from './store';
import planningGuide from './skills/plan-trip/SKILL.md?raw';

export const FUNCTION_NAME = 'trip-planner-mcp';

/** Settings from the function's environment (Supabase secrets). All are optional. */
export interface EdgeEnv {
  /** Public URL of the server. Default: <project URL>/functions/v1/trip-planner-mcp. Set it for a custom domain. */
  MCP_RESOURCE_URL?: string;
  /** OAuth issuer. Default: <project URL>/auth/v1. Set it for a custom domain. */
  MCP_AUTH_ISSUER?: string;
  TRIP_PLANNER_APP_URL?: string;
  TRIP_PLANNER_NOMINATIM_URL?: string;
  [name: string]: string | undefined;
}

export function createEdgeHandler(env: EdgeEnv = {}): (request: Request) => Promise<Response> {
  const projectUrl = supabaseUrl.replace(/\/$/, '');
  const issuer = env.MCP_AUTH_ISSUER || `${projectUrl}/auth/v1`;
  return createRemoteHandler({
    resourceUrl: env.MCP_RESOURCE_URL || `${projectUrl}/functions/v1/${FUNCTION_NAME}`,
    authorizationServer: issuer,
    verifier: createSupabaseTokenVerifier({ supabaseUrl: projectUrl, publishableKey: supabasePublishableKey, issuer }),
    createStore: (session) => createSupabaseStore(async () => session),
    findPlaces: createNominatimFinder({ baseUrl: env.TRIP_PLANNER_NOMINATIM_URL || 'https://nominatim.openstreetmap.org' }),
    planningGuide,
    loadSkills: () => SkillsExtension.load(memorySkillFiles({ 'plan-trip/SKILL.md': planningGuide })),
    appUrl: env.TRIP_PLANNER_APP_URL || DEFAULT_APP_URL,
    onError: (error) => console.error('Trip Planner MCP request failed', error),
  });
}
