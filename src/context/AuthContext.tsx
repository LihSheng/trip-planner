import { createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Alert,
  Button,
  Center,
  Loader,
  Group,
  Paper,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCloud, IconInfoCircle, IconMail } from '@tabler/icons-react';
import { clearOfflineTrips } from '../lib/offlineTrip';
import { hasSupabaseConfig } from '../lib/supabaseConfig';
import { LanguageToggle, useI18n } from '../i18n';
import {
  AuthNetworkError,
  readNewerStoredSession,
  refreshAuthSession,
  restoreSession,
  sendMagicLink,
  signOutSession,
  type AuthSession,
  type AuthUser,
} from '../lib/supabaseAuth';

interface AuthContextValue {
  user: AuthUser;
  accessToken: string;
  isDemo: boolean;
  isAuthenticated: boolean;
  isOfflineSession: boolean;
  signOut: () => Promise<void>;
  requestMagicLink: (email: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEMO_USER_ID = 'demo';
const REFRESH_BEFORE_EXPIRY_MS = 60_000;
const NETWORK_RETRY_MS = 15_000;
const SHARED_VIEWER_ID = 'shared-trip-viewer';

export type AuthKind = 'signedIn' | 'demo' | 'sharedViewer';

/** Demo and share-link guests both have isDemo and no token; only the user id tells them apart. */
export function authKind(auth: Pick<AuthContextValue, 'isAuthenticated' | 'user'>): AuthKind {
  if (auth.isAuthenticated) return 'signedIn';
  return auth.user.id === DEMO_USER_ID ? 'demo' : 'sharedViewer';
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthGate.');
  return value;
}

export function AuthGate({ children, allowGuest = false }: { children: ReactNode; allowGuest?: boolean }) {
  const { t } = useI18n();
  const signedInFromRedirect = useRef(
    new URLSearchParams(window.location.hash.slice(1)).has('access_token'),
  ).current;
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    let active = true;
    restoreSession()
      .then((restored) => {
        if (!active) return;
        setSession(restored);
        if (restored && signedInFromRedirect) {
          notifications.show({
            id: 'auth-sign-in-success',
            color: 'teal',
            title: t('signInSuccess'),
            message: t('signInSuccessHint'),
          });
        }
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to restore your session.');
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!session) return;

    let active = true;
    let refreshing = false;
    let retryTimer: number | undefined;
    const refresh = () => {
      if (refreshing) return;
      window.clearTimeout(retryTimer);
      const newer = readNewerStoredSession(session);
      if (newer) {
        setSession(newer);
        return;
      }
      refreshing = true;
      refreshAuthSession(session.refreshToken)
        .then((refreshed) => {
          if (active) setSession(refreshed);
        })
        .catch((reason: unknown) => {
          if (!active) return;
          if (reason instanceof AuthNetworkError) {
            // The browser can report itself online while requests still fail (for example just after
            // waking from sleep), so the online event alone may never come. Try again on a timer too.
            retryTimer = window.setTimeout(refresh, NETWORK_RETRY_MS);
            return;
          }
          void signOutSession(session.accessToken);
          setSession(null);
          setError('Your session expired. Request a new sign-in link to continue.');
        })
        .finally(() => {
          refreshing = false;
        });
    };
    // Timers do not run while the computer sleeps, so the planned refresh can come after the token
    // has expired. Check again whenever the page comes back.
    const refreshIfDue = () => {
      if (document.visibilityState === 'hidden') return;
      if (session.isOffline || session.expiresAt * 1000 - Date.now() <= REFRESH_BEFORE_EXPIRY_MS) refresh();
    };
    const refreshInMs = session.isOffline ? 0 : Math.max(session.expiresAt * 1000 - Date.now() - REFRESH_BEFORE_EXPIRY_MS, 1_000);
    const timeout = window.setTimeout(refresh, refreshInMs);
    window.addEventListener('online', refreshIfDue);
    window.addEventListener('focus', refreshIfDue);
    document.addEventListener('visibilitychange', refreshIfDue);

    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.clearTimeout(retryTimer);
      window.removeEventListener('online', refreshIfDue);
      window.removeEventListener('focus', refreshIfDue);
      document.removeEventListener('visibilitychange', refreshIfDue);
    };
  }, [demoMode, session]);

  const contextValue = useMemo<AuthContextValue | null>(() => {
    if (demoMode) {
      return {
        user: { id: DEMO_USER_ID, email: 'Demo mode' },
        accessToken: '',
        isDemo: true,
        isAuthenticated: false,
        isOfflineSession: false,
        signOut: async () => {
          setDemoMode(false);
          setSent(false);
        },
        requestMagicLink: sendMagicLink,
      };
    }
    if (!session) {
      return allowGuest ? {
        user: { id: SHARED_VIEWER_ID },
        accessToken: '',
        isDemo: true,
        isAuthenticated: false,
        isOfflineSession: false,
        signOut: async () => undefined,
        requestMagicLink: sendMagicLink,
      } : null;
    }
    return {
      user: session.user,
      accessToken: session.accessToken,
      isDemo: false,
      isAuthenticated: true,
      isOfflineSession: Boolean(session.isOffline),
      signOut: async () => {
        clearOfflineTrips(session.user.id);
        await signOutSession(session.accessToken);
        setSession(null);
        setSent(false);
      },
      requestMagicLink: sendMagicLink,
    };
  }, [allowGuest, demoMode, session]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) return;

    setSending(true);
    setError(null);
    try {
      await sendMagicLink(normalizedEmail);
      setSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to send the sign-in link.');
    } finally {
      setSending(false);
    }
  }

  if (checking) {
    return (
      <Center mih="100vh">
        <Stack align="center" gap="sm">
          <Loader color="teal" />
          <Text size="sm" c="dimmed">{t('restoringTrip')}</Text>
        </Stack>
      </Center>
    );
  }

  if (contextValue) {
    return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
  }

  return (
    <Center mih="100vh" p="md">
      <Paper withBorder radius="xl" shadow="sm" p={{ base: 'lg', sm: 'xl' }} maw={440} w="100%">
        <Stack gap="lg">
          <Stack align="center" gap="xs" ta="center">
            <ThemeIcon size={54} radius="xl" color="teal" variant="light">
              <IconCloud size={28} />
            </ThemeIcon>
            <Group justify="space-between" w="100%"><Title order={2}>{t('openTaiwanTrip')}</Title><LanguageToggle /></Group>
            <Text size="sm" c="dimmed">
              {t('signInHint')}
            </Text>
          </Stack>

          {!hasSupabaseConfig ? (
            <Alert color="red" icon={<IconInfoCircle size={18} />} title={t('supabaseMissing')}>
              {t('supabaseMissingHint')}
            </Alert>
          ) : null}

          {error ? (
            <Alert color="red" icon={<IconInfoCircle size={18} />} title={t('signInFailed')}>
              {error}
            </Alert>
          ) : null}

          {sent ? (
            <Alert color="teal" icon={<IconMail size={18} />} title={t('checkEmail')}>
              {t('checkEmailHint')}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit}>
            <Stack>
              <TextInput
                label={t('emailAddress')}
                placeholder="you@example.com"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.currentTarget.value)}
                leftSection={<IconMail size={17} />}
                autoComplete="email"
              />
              <Button type="submit" color="teal" loading={sending} disabled={!hasSupabaseConfig}>
                {t('emailSignIn')}
              </Button>
              <Button type="button" variant="light" color="teal" onClick={() => setDemoMode(true)}>
                {t('demoMode')}
              </Button>
              <Text size="xs" c="dimmed" ta="center">
                {t('demoHint')}
              </Text>
            </Stack>
          </form>
        </Stack>
      </Paper>
    </Center>
  );
}
