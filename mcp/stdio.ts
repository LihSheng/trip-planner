/**
 * Starts the Trip Planner MCP server over stdio, for local agents such as Claude Code or Claude Desktop.
 *
 *   node --import ./mcp/register.ts mcp/stdio.ts   (or: npm run mcp)
 *
 * The server starts even when it is not signed in. Then each tool tells the agent to ask the user
 * to run `npm run mcp:login`. Logs go to stderr, because stdout carries the MCP messages.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createSessionProvider } from './auth';
import { createNominatimFinder } from './geocode';
import { createTripPlannerServer } from './server';
import { createSupabaseStore } from './store';

const skills = await loadSkills(fileURLToPath(new URL('./skills', import.meta.url)));
const planningGuide = await readFile(new URL('./skills/plan-trip/SKILL.md', import.meta.url), 'utf8');
const store = createSupabaseStore(createSessionProvider());
const findPlaces = createNominatimFinder();

serveStdio(() => createTripPlannerServer({ store, findPlaces, skills, planningGuide, appUrl: process.env.TRIP_PLANNER_APP_URL }));
console.error('Trip Planner MCP server is running on stdio.');
