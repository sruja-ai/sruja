import { OAuth2Client } from 'google-auth-library'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth'
import { readGithubAccount } from './githubAccount.ts'
import type { Who } from './http.ts'
import type { SessionDeps } from './session.ts'

/*
 * The real callers of Google and of Firebase for `POST /me/session`. The logic is in `session.ts` and is tried out
 * without any of this.
 */

// Display only. A Firebase profile name is user-editable and must never determine access.
function profileName(token: DecodedIdToken) {
  return typeof token.name === 'string' ? { displayName: token.name } : {}
}

/** Builds the dependencies `startSession` needs. `googleClientId` is the OAuth client of Firebase's Google provider. Without `githubSignIn`, a GitHub sign-in is nobody. With `githubClientId`, only tokens of that OAuth app count, and a GitHub sign-in can join a Google user. */
export function sessionDeps(googleClientId: string, githubSignIn = false, githubClientId = ''): SessionDeps & { verifyTeamsRecipientAddress(uid: string, email: string, authTime?: number, expectedSub?: string): Promise<boolean> } {
  // Checking an ID token needs only the client id. No client secret is used or stored here.
  const client = new OAuth2Client(googleClientId)
  if (getApps().length === 0) initializeApp()
  const auth = getAuth()

  /** Who a GitHub sign-in is for. The Google claims of the same user are left out: they were given to another sign-in. */
  async function githubCaller(decoded: DecodedIdToken): Promise<Who | null> {
    if (!githubSignIn) return null
    const said = { uid: decoded.uid, ...profileName(decoded), signInProvider: 'github.com', tokenExp: decoded.exp }
    const ids: unknown = decoded.firebase?.identities?.['github.com']
    const sub = Array.isArray(ids) && ids.length === 1 ? (ids[0] as unknown) : undefined
    if (typeof sub !== 'string' || sub === '') return null
    // Firebase drops an unverified GitHub sign-in when the same address signs in with Google, and keeps the account.
    // A token made before that is good for up to an hour, so the link is read again here. The confirmed address comes from
    // the same read, not from the token, so one that GitHub no longer verifies stops working at once.
    const user = await auth.getUser(decoded.uid)
    if (!user.providerData.some((one) => one.providerId === 'github.com' && one.uid === sub)) return null
    const { githubSub, githubEmail, githubCheckedAt } = user.customClaims ?? {}
    if (githubSub !== sub || typeof githubEmail !== 'string' || githubEmail === '' || typeof githubCheckedAt !== 'number') return said
    // The address was true when GitHub was asked, so access ends seven days after that, however new the sign-in is.
    return { ...said, personalGithub: true, authTime: Math.min(decoded.auth_time, githubCheckedAt), email: githubEmail, emailVerified: true }
  }

  return {
    async verifyTeamsRecipientAddress(uid, email, authTime, expectedSub) {
      const user = await auth.getUser(uid)
      // A private card delegates writes from a specific Google sign-in. Refuse revoked or unverifiable sessions.
      if (authTime !== undefined) {
        const validAfter = Date.parse(user.tokensValidAfterTime ?? '')
        if (!Number.isFinite(validAfter) || !Number.isFinite(authTime) || authTime * 1000 < validAfter) return false
      }
      const { googleEmail, hd, hdSub, personalGoogleSub } = user.customClaims ?? {}
      // The same address a sign-in is known by: the one confirmed for the Google account linked now. A session from before
      // addresses were kept has only the one Firebase holds.
      const google = user.providerData.filter((one) => one.providerId === 'google.com')
      if (expectedSub !== undefined && (!hd || hdSub !== expectedSub)) return false
      if (user.disabled || google.length !== 1 || google[0]!.uid !== (hd ? hdSub : personalGoogleSub)) return false
      const known = typeof googleEmail === 'string' ? googleEmail : user.emailVerified ? user.email : undefined
      return !!known && known.trim().toLowerCase() === email
    },
    ...(githubSignIn ? { verifyGithub: (accessToken: string) => readGithubAccount(accessToken, githubClientId) } : {}),
    ...(githubSignIn && githubClientId !== ''
      ? {
          joining: {
            async findByEmail(email: string) {
              try {
                const user = await auth.getUserByEmail(email)
                return user.disabled ? null : user
              } catch {
                return null
              }
            },
            async linkGithub(uid: string, githubId: string) {
              await auth.updateUser(uid, { providerToLink: { providerId: 'github.com', uid: githubId } })
            },
          },
        }
      : {}),
    async verifyFirebase(bearer) {
      try {
        // `true` also checks the session was not revoked, so a disabled or deleted account loses access at once.
        const decoded = await auth.verifyIdToken(bearer, true)
        if (decoded.firebase?.sign_in_provider === 'github.com') return await githubCaller(decoded)
        const googleIds: unknown = decoded.firebase?.identities?.['google.com']
        // Fail closed when multiple Google identities are linked because array order is not guaranteed.
        const googleSub =
          Array.isArray(googleIds) && googleIds.length === 1 && typeof googleIds[0] === 'string' && googleIds[0] !== ''
            ? googleIds[0]
            : undefined
        const rawHd = typeof decoded.hd === 'string' && decoded.hd !== '' ? decoded.hd : undefined
        const rawHdSub = typeof decoded.hdSub === 'string' && decoded.hdSub !== '' ? decoded.hdSub : undefined
        const rawPersonal = decoded.personalGoogle === true
        const rawPersonalSub =
          typeof decoded.personalGoogleSub === 'string' && decoded.personalGoogleSub !== ''
            ? decoded.personalGoogleSub
            : undefined
        const hd = rawHd && rawHdSub && rawHdSub === googleSub ? rawHd : undefined
        const personalGoogle = rawPersonal && rawPersonalSub !== undefined && rawPersonalSub === googleSub
        // Firebase keeps the first verified address when another Google account is linked, so the address in the token
        // counts only while the account confirmed by `POST /me/session` is the one linked now.
        const isConfirmed = googleSub !== undefined && (rawHd !== undefined ? rawHdSub : rawPersonalSub) === googleSub
        const recorded = typeof decoded.googleEmail === 'string' ? decoded.googleEmail : undefined
        const email = recorded === undefined ? decoded.email : recorded || undefined
        const needsSession = (rawHd !== undefined && rawHdSub === undefined) || (rawPersonal && rawPersonalSub === undefined)
        return {
          uid: decoded.uid, ...profileName(decoded),
          hd,
          ...(personalGoogle ? { personalGoogle: true } : {}),
          ...(needsSession ? { needsSession: true } : {}),
          authTime: decoded.auth_time,
          tokenExp: decoded.exp,
          signInProvider: decoded.firebase?.sign_in_provider,
          email: isConfirmed ? email : undefined,
          emailVerified: isConfirmed && email !== undefined && (recorded !== undefined || decoded.email_verified === true),
        }
      } catch {
        return null
      }
    },
    async verifyGoogle(googleIdToken) {
      try {
        // Audience is Firebase's Google provider client id — not the Drive client id.
        const ticket = await client.verifyIdToken({ idToken: googleIdToken, audience: googleClientId })
        const payload = ticket.getPayload()
        if (!payload?.sub) return null
        return { sub: payload.sub, hd: payload.hd, ...(payload.email && payload.email_verified ? { email: payload.email } : {}) }
      } catch {
        return null
      }
    },
    async findUser(uid) {
      try {
        const user = await auth.getUser(uid)
        return {
          email: user.email,
          emailVerified: user.emailVerified,
          providerData: (user.providerData ?? []).map((one) => ({ providerId: one.providerId, uid: one.uid })),
          customClaims: user.customClaims ?? {},
        }
      } catch {
        return null
      }
    },
    async setCustomClaims(uid, claims) {
      await auth.setCustomUserClaims(uid, claims)
    },
  }
}
