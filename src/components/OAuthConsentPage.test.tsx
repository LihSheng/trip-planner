import { MantineProvider } from '@mantine/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../context/AuthContext';
import { I18nProvider } from '../i18n';
import { safeRedirectUrl } from '../lib/oauthConsent';
import { goTo, OAuthConsentPage } from './OAuthConsentPage';

const sessionKey = 'taiwan-trip-planner:supabase-session';
const fetchMock = vi.fn();
const pending = {
  authorization_id: 'auth-1',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  scope: '',
  client: { id: 'client-1', name: 'Claude', uri: 'https://claude.ai' },
  user: { id: 'user-1', email: 'me@example.com' },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function route(handlers: Record<string, (init?: RequestInit) => Response>) {
  fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    if (path === '/auth/v1/user') return json({ id: 'user-1', email: 'me@example.com' });
    const handler = handlers[`${init?.method ?? 'GET'} ${path}`];
    if (!handler) throw new Error(`Unexpected request ${init?.method ?? 'GET'} ${path}`);
    return handler(init);
  });
}

function renderPage() {
  render(
    <MantineProvider env="test">
      <I18nProvider>
        <AuthGate><OAuthConsentPage authorizationId="auth-1" /></AuthGate>
      </I18nProvider>
    </MantineProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(sessionKey, JSON.stringify({ accessToken: 'website-token', refreshToken: 'refresh', expiresAt: Math.floor(Date.now() / 1000) + 3600 }));
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  vi.spyOn(goTo, 'assign').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('OAuthConsentPage', () => {
  it('shows who asks and where the answer goes, then approves and returns to the app', async () => {
    let consentBody: unknown;
    route({
      'GET /auth/v1/oauth/authorizations/auth-1': () => json(pending),
      'POST /auth/v1/oauth/authorizations/auth-1/consent': (init) => {
        consentBody = JSON.parse(String(init?.body));
        return json({ redirect_url: 'https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz' });
      },
    });
    renderPage();

    expect(await screen.findByText('Claude asks to use your trip planner as you.')).toBeTruthy();
    expect(screen.getByText('Account: me@example.com')).toBeTruthy();
    expect(screen.getByText('After you answer, you go back to claude.ai.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(goTo.assign).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz'));
    expect(consentBody).toEqual({ action: 'approve' });
    const consentCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/consent'));
    expect(new Headers(consentCall?.[1]?.headers).get('Authorization')).toBe('Bearer website-token');
  });

  it('sends a deny answer', async () => {
    let consentBody: unknown;
    route({
      'GET /auth/v1/oauth/authorizations/auth-1': () => json(pending),
      'POST /auth/v1/oauth/authorizations/auth-1/consent': (init) => {
        consentBody = JSON.parse(String(init?.body));
        return json({ redirect_url: 'https://claude.ai/api/mcp/auth_callback?error=access_denied' });
      },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(goTo.assign).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?error=access_denied'));
    expect(consentBody).toEqual({ action: 'deny' });
  });

  it('goes straight back when the person already allowed this app', async () => {
    route({ 'GET /auth/v1/oauth/authorizations/auth-1': () => json({ redirect_url: 'http://localhost:4567/callback?code=abc' }) });
    renderPage();
    await waitFor(() => expect(goTo.assign).toHaveBeenCalledWith('http://localhost:4567/callback?code=abc'));
  });

  it('shows the error when the request is unknown or expired', async () => {
    route({ 'GET /auth/v1/oauth/authorizations/auth-1': () => json({ msg: 'authorization not found' }, 404) });
    renderPage();
    expect(await screen.findByText('authorization not found')).toBeTruthy();
    expect(goTo.assign).not.toHaveBeenCalled();
  });

  it('asks a demo visitor to sign in, because demo mode has no account', async () => {
    localStorage.clear();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue in demo mode' }));
    expect(await screen.findByText('Sign in to connect an app')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with email' }));
    expect(await screen.findByRole('button', { name: 'Email me a sign-in link' })).toBeTruthy();
  });
});

describe('safeRedirectUrl', () => {
  it('refuses addresses that would run code in this page', () => {
    expect(() => safeRedirectUrl('javascript:alert(1)')).toThrow('not allowed');
    expect(() => safeRedirectUrl('data:text/html,hi')).toThrow('not allowed');
    expect(() => safeRedirectUrl('not a url')).toThrow('not valid');
    expect(safeRedirectUrl('cursor://callback?code=1')).toBe('cursor://callback?code=1');
  });
});
