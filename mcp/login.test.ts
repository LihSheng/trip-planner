// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signInFromAnswer } from './login';

const tokens = { access_token: 'access', refresh_token: 'refresh', expires_at: 2_000_000_000, user: { id: 'user-1', email: 'me@example.com' } };

function stubAuth() {
  const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith('/auth/v1/user') ? tokens.user : tokens)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const bodyOf = (fetchMock: ReturnType<typeof stubAuth>) => JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));

afterEach(() => vi.unstubAllGlobals());

describe('npm run mcp:login', () => {
  it('signs in with the code from the email', async () => {
    const fetchMock = stubAuth();
    const session = await signInFromAnswer('me@example.com', ' 123456 ');
    expect(bodyOf(fetchMock)).toEqual({ type: 'email', email: 'me@example.com', token: '123456' });
    expect(session).toEqual({ accessToken: 'access', refreshToken: 'refresh', expiresAt: 2_000_000_000, user: { id: 'user-1', email: 'me@example.com' } });
  });

  it('signs in with a copied sign-in link', async () => {
    const fetchMock = stubAuth();
    await signInFromAnswer('me@example.com', 'https://project.supabase.co/auth/v1/verify?token=abc123&type=magiclink&redirect_to=https://example.test');
    expect(bodyOf(fetchMock)).toEqual({ type: 'magiclink', token_hash: 'abc123' });
  });

  it('uses the address that an opened link went to', async () => {
    const fetchMock = stubAuth();
    const session = await signInFromAnswer('me@example.com', 'https://example.test/trip-planner/#access_token=access&refresh_token=refresh&expires_at=2000000000&type=magiclink');
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/auth\/v1\/user$/);
    expect(session.user.id).toBe('user-1');
  });

  it('refuses other text', async () => {
    stubAuth();
    await expect(signInFromAnswer('me@example.com', 'https://example.test/')).rejects.toThrow(/not a sign-in code/);
  });
});
