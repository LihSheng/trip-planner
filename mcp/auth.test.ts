// @vitest-environment node
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionProvider, NotSignedInError, readSession, writeSession } from './auth';

afterEach(() => vi.unstubAllGlobals());

describe('MCP sign-in session', () => {
  it('asks the user to sign in when there is no session file', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'trip-mcp-')), 'session.json');
    await expect(createSessionProvider(path)()).rejects.toThrow(NotSignedInError);
  });

  it('refreshes an old session and saves the new tokens in a private file', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'trip-mcp-')), 'nested', 'session.json');
    await writeSession({ accessToken: 'old', refreshToken: 'old-refresh', expiresAt: 1, user: { id: 'user-1' } }, path);
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({
      access_token: 'new', refresh_token: 'new-refresh', expires_in: 3600, user: { id: 'user-1', email: 'me@example.com' },
    })));
    vi.stubGlobal('fetch', fetchMock);

    const session = await createSessionProvider(path)();

    expect(session.accessToken).toBe('new');
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/auth\/v1\/token\?grant_type=refresh_token$/);
    expect((await readSession(path))?.refreshToken).toBe('new-refresh');
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });
});
