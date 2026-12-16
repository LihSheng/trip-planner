// @vitest-environment node
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const clients: Client[] = [];

/** Starts `npm run mcp` the way an agent app does: node with the TypeScript hook, over stdio. */
async function startServer(mode: 'auto' | 'legacy') {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', './mcp/register.ts', 'mcp/stdio.ts'],
    cwd: repoRoot,
    env: { ...process.env, TRIP_PLANNER_SESSION_FILE: join(tmpdir(), `trip-planner-mcp-test-${process.pid}`, 'none.json') } as Record<string, string>,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'stdio-test', version: '1.0.0' }, { versionNegotiation: { mode } });
  clients.push(client);
  await client.connect(transport);
  return client;
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

describe('npm run mcp (stdio)', () => {
  it('serves the 2026-07-28 protocol with the tools and the plan-trip skill', async () => {
    const client = await startServer('auto');
    expect(client.getNegotiatedProtocolVersion()).toBe('2026-07-28');
    expect((await client.listTools()).tools).toHaveLength(16);
    expect((await new SkillsClient(client).list()).skills.map((skill) => skill.frontmatter.name)).toEqual(['plan-trip']);

    const notSignedIn = await client.callTool({ name: 'list_trips', arguments: {} });
    expect(notSignedIn.isError).toBe(true);
    expect(JSON.stringify(notSignedIn.content)).toContain('npm run mcp:login');
  }, 30_000);

  it('still serves clients that use the 2025 protocol', async () => {
    const client = await startServer('legacy');
    expect(client.getNegotiatedProtocolVersion()).toBe('2025-11-25');
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain('create_trip');
  }, 30_000);
});
