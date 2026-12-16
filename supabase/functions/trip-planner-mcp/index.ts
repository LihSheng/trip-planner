// The remote Trip Planner MCP server (Streamable HTTP, OAuth sign-in with Supabase Auth).
// The code is in mcp/edge.ts. Build it first, then deploy:
//   npm run mcp:edge:build
//   npx supabase functions deploy trip-planner-mcp --no-verify-jwt
// Agents connect to https://<project ref>.supabase.co/functions/v1/trip-planner-mcp
import { createEdgeHandler } from './dist/edge.js';

Deno.serve(createEdgeHandler(Deno.env.toObject()));
