/*
 * Reads who a GitHub access token belongs to. The token comes from the sign-in popup, is used for these two requests,
 * and is never stored or logged.
 */

const WAIT = 8000
/** GitHub's stand-in addresses. They receive no mail, so nobody can be invited by one. */
const NO_REPLY = '@users.noreply.github.com'

export type GithubAccount = {
  /** GitHub's numeric account ID. A user name can be changed and taken by someone else, so it is not used. */
  id: string
  /** The primary address in lower case, or null when GitHub has not verified it. */
  email: string | null
}

/**
 * Returns the account behind the token, or null when GitHub refuses it or cannot be reached. With `clientId` it is also
 * null for a token that GitHub gave to another OAuth app, which someone else could hold.
 */
export async function readGithubAccount(accessToken: string, clientId = '', ask: typeof fetch = fetch): Promise<GithubAccount | null> {
  const read = async (path: string): Promise<unknown> => {
    const response = await ask(`https://api.github.com${path}`, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${accessToken}`, 'User-Agent': 'sruja-share-service' },
      redirect: 'error',
      signal: AbortSignal.timeout(WAIT),
    })
    if (!response.ok) throw new Error('GitHub refused the request')
    if (clientId !== '' && response.headers.get('X-OAuth-Client-Id') !== clientId) throw new Error('The token is for another app')
    return response.json()
  }
  try {
    const [user, emails] = await Promise.all([read('/user'), read('/user/emails')])
    const id = (user as { id?: unknown } | null)?.id
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || !Array.isArray(emails)) return null
    const primary = (emails as ({ email?: unknown; primary?: unknown; verified?: unknown } | null)[]).find((one) => one?.primary === true)
    const email = primary?.verified === true && typeof primary.email === 'string' ? primary.email.trim().toLowerCase() : ''
    return { id: String(id), email: email === '' || email.endsWith(NO_REPLY) ? null : email }
  } catch {
    return null
  }
}
