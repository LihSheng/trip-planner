/**
 * Signs the MCP server in to the user's Trip Planner account and saves the session in a private file.
 *
 *   npm run mcp:login                      (asks for the email)
 *   npm run mcp:login -- you@example.com
 *
 * Supabase sends a sign-in email. Paste the 6-digit code from it, or copy the sign-in link
 * (do not open it) and paste the link. If you already opened the link, paste the address
 * that the website opened. The login does not make a new account.
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  readSession,
  requestEmailCode,
  sessionFilePath,
  sessionFromRedirect,
  verifyEmailCode,
  verifyLinkToken,
  writeSession,
  type StoredSession,
} from './auth';

export async function signInFromAnswer(email: string, answer: string): Promise<StoredSession> {
  const text = answer.trim();
  if (/^\d{6,10}$/.test(text)) return verifyEmailCode(email, text);

  const url = new URL(text);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const accessToken = hash.get('access_token');
  const refreshToken = hash.get('refresh_token');
  if (accessToken && refreshToken) {
    const expiresAt = Number(hash.get('expires_at'));
    return sessionFromRedirect(accessToken, refreshToken, Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : undefined);
  }

  const tokenHash = url.searchParams.get('token_hash') ?? url.searchParams.get('token');
  if (tokenHash) return verifyLinkToken(tokenHash, url.searchParams.get('type') ?? 'magiclink');
  throw new Error('That is not a sign-in code, a sign-in link or a signed-in address.');
}

async function main() {
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    const path = sessionFilePath();
    const current = await readSession(path);
    if (current) console.log(`Signed in now as ${current.user.email ?? current.user.id}. Continue to sign in again.`);

    const email = (process.argv[2] ?? await prompt.question('Your Trip Planner email: ')).trim().toLowerCase();
    await requestEmailCode(email);
    console.log(`Sent a sign-in email to ${email}.`);
    const answer = await prompt.question('Paste the code, the sign-in link (do not open it), or the address that the link opened: ');
    const session = await signInFromAnswer(email, answer);
    await writeSession(session, path);
    console.log(`Signed in as ${session.user.email ?? session.user.id}. Saved the session in ${path}.`);
  } finally {
    prompt.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((reason: unknown) => {
    console.error(reason instanceof Error ? reason.message : reason);
    process.exitCode = 1;
  });
}
