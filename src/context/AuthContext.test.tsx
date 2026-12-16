import { MantineProvider } from '@mantine/core';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { AuthGate, useAuth } from './AuthContext';

const sessionKey = 'taiwan-trip-planner:supabase-session';
const fetchMock = vi.fn();
const nowSeconds = () => Math.floor(Date.now() / 1000);

function jwt(name: string) {
  return `header.${btoa(JSON.stringify({ sub: 'user-1', email: 'me@example.com', name })).replace(/=+$/, '')}.signature`;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function refreshed(accessToken: string, refreshToken: string) {
  return json({ access_token: accessToken, refresh_token: refreshToken, expires_in: 3600, user: { id: 'user-1', email: 'me@example.com' } });
}

function ShowToken() {
  const { accessToken } = useAuth();
  return <p>token: {accessToken}</p>;
}

function renderGate() {
  render(
    <MantineProvider env="test">
      <I18nProvider>
        <AuthGate><ShowToken /></AuthGate>
      </I18nProvider>
    </MantineProvider>,
  );
}

const refreshCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('grant_type=refresh_token'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  localStorage.clear();
  history.replaceState({}, '', '/');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AuthGate session refresh', () => {
  it('keeps trying to refresh an expired session after a network error, without waiting for the online event', async () => {
    const expired = jwt('expired');
    localStorage.setItem(sessionKey, JSON.stringify({ accessToken: expired, refreshToken: 'refresh-1', expiresAt: nowSeconds() - 600 }));
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    renderGate();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText(`token: ${expired}`)).toBeTruthy();
    // Two tries while restoring, then the planned refresh: all fail.
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(refreshCalls()).toHaveLength(3);

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(refreshed('fresh-token', 'refresh-2'));
    await act(() => vi.advanceTimersByTimeAsync(15_000));

    expect(screen.getByText('token: fresh-token')).toBeTruthy();
    expect(refreshCalls()).toHaveLength(1);
  });

  it('refreshes when the page comes back after the planned refresh time has passed', async () => {
    localStorage.setItem(sessionKey, JSON.stringify({ accessToken: 'first-token', refreshToken: 'refresh-1', expiresAt: nowSeconds() + 3600 }));
    fetchMock.mockResolvedValueOnce(json({ id: 'user-1', email: 'me@example.com' }));
    renderGate();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText('token: first-token')).toBeTruthy();

    // The computer slept for two hours: the clock moved on, but the refresh timer did not run.
    vi.setSystemTime(Date.now() + 2 * 3600_000);
    fetchMock.mockResolvedValueOnce(refreshed('after-sleep-token', 'refresh-2'));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('token: after-sleep-token')).toBeTruthy();
    expect(refreshCalls()).toHaveLength(1);
  });

  it('uses the session that another tab already refreshed instead of the used refresh token', async () => {
    localStorage.setItem(sessionKey, JSON.stringify({ accessToken: 'first-token', refreshToken: 'refresh-1', expiresAt: nowSeconds() + 3600 }));
    fetchMock.mockResolvedValueOnce(json({ id: 'user-1', email: 'me@example.com' }));
    renderGate();
    await act(() => vi.advanceTimersByTimeAsync(0));

    vi.setSystemTime(Date.now() + 2 * 3600_000);
    localStorage.setItem(sessionKey, JSON.stringify({ accessToken: 'other-tab-token', refreshToken: 'refresh-2', expiresAt: nowSeconds() + 3600 }));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('token: other-tab-token')).toBeTruthy();
    expect(refreshCalls()).toHaveLength(0);
  });
});
