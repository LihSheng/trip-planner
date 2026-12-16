import { useEffect, useState } from 'react';
import { Alert, Button, Center, Group, List, Loader, Paper, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconInfoCircle, IconPlugConnected } from '@tabler/icons-react';
import { useAuth } from '../context/AuthContext';
import { LanguageToggle, useI18n } from '../i18n';
import {
  addressHost,
  answerOAuthAuthorization,
  loadOAuthAuthorization,
  type OAuthAuthorizationRequest,
} from '../lib/oauthConsent';

type State =
  | { status: 'loading' }
  | { status: 'ready'; request: OAuthAuthorizationRequest }
  | { status: 'redirecting' }
  | { status: 'error'; message: string };

/** Sends the browser back to the app that asked. A separate export so tests can watch it. */
export const goTo = {
  assign: (url: string) => window.location.assign(url),
};

/** Supabase Auth sends people here when an app, such as Claude, asks to use their trips. */
export function OAuthConsentPage({ authorizationId }: { authorizationId: string }) {
  const { t } = useI18n();
  const { accessToken, isAuthenticated, user, signOut } = useAuth();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [answering, setAnswering] = useState<'approve' | 'deny' | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    loadOAuthAuthorization(accessToken, authorizationId)
      .then((authorization) => {
        if (!active) return;
        if (authorization.kind === 'answered') {
          setState({ status: 'redirecting' });
          goTo.assign(authorization.redirectUrl);
        } else {
          setState({ status: 'ready', request: authorization.request });
        }
      })
      .catch((reason: unknown) => {
        if (active) setState({ status: 'error', message: reason instanceof Error ? reason.message : t('consentLoadFailed') });
      });
    return () => {
      active = false;
    };
  }, [accessToken, authorizationId, isAuthenticated]);

  async function answer(approve: boolean) {
    setAnswering(approve ? 'approve' : 'deny');
    try {
      const redirectUrl = await answerOAuthAuthorization(accessToken, authorizationId, approve);
      setState({ status: 'redirecting' });
      goTo.assign(redirectUrl);
    } catch (reason) {
      setState({ status: 'error', message: reason instanceof Error ? reason.message : t('consentLoadFailed') });
    } finally {
      setAnswering(null);
    }
  }

  let body;
  if (!isAuthenticated) {
    body = (
      <Stack>
        <Alert color="orange" icon={<IconInfoCircle size={18} />} title={t('consentNeedsAccount')}>
          {t('consentNeedsAccountHint')}
        </Alert>
        <Button color="teal" onClick={() => void signOut()}>{t('consentSignIn')}</Button>
      </Stack>
    );
  } else if (state.status === 'loading' || state.status === 'redirecting') {
    body = (
      <Stack align="center" gap="sm">
        <Loader color="teal" />
        <Text size="sm" c="dimmed">{state.status === 'loading' ? t('consentLoading') : t('consentReturning')}</Text>
      </Stack>
    );
  } else if (state.status === 'error') {
    body = (
      <Alert color="red" icon={<IconInfoCircle size={18} />} title={t('consentLoadFailed')}>
        {state.message}
      </Alert>
    );
  } else {
    const { request } = state;
    const returnHost = addressHost(request.redirectUri);
    const clientHost = addressHost(request.clientUri);
    body = (
      <Stack gap="md">
        <Text>{t('consentQuestion', { app: request.clientName })}</Text>
        <List size="sm" spacing={4}>
          <List.Item>{t('consentCanRead')}</List.Item>
          <List.Item>{t('consentCanChange')}</List.Item>
        </List>
        <Stack gap={2}>
          <Text size="sm">{t('consentAccount', { email: request.userEmail ?? user.email ?? user.id })}</Text>
          {returnHost ? <Text size="sm">{t('consentReturnTo', { host: returnHost })}</Text> : null}
          {clientHost ? <Text size="sm" c="dimmed">{t('consentAppSite', { host: clientHost })}</Text> : null}
        </Stack>
        <Alert color="gray" icon={<IconInfoCircle size={18} />}>{t('consentWarning')}</Alert>
        <Group grow>
          <Button variant="default" loading={answering === 'deny'} disabled={answering !== null} onClick={() => void answer(false)}>
            {t('consentDeny')}
          </Button>
          <Button color="teal" loading={answering === 'approve'} disabled={answering !== null} onClick={() => void answer(true)}>
            {t('consentAllow')}
          </Button>
        </Group>
      </Stack>
    );
  }

  return (
    <Center mih="100vh" p="md">
      <Paper withBorder radius="xl" shadow="sm" p={{ base: 'lg', sm: 'xl' }} maw={480} w="100%">
        <Stack gap="lg">
          <Stack align="center" gap="xs" ta="center">
            <ThemeIcon size={54} radius="xl" color="teal" variant="light">
              <IconPlugConnected size={28} />
            </ThemeIcon>
            <Group justify="space-between" w="100%"><Title order={2}>{t('consentTitle')}</Title><LanguageToggle /></Group>
          </Stack>
          {body}
        </Stack>
      </Paper>
    </Center>
  );
}
