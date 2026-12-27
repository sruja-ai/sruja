import { OAuth2Client } from 'google-auth-library'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import type { SessionDeps } from './session.ts'

/*
 * The real callers of Google and of Firebase for `POST /me/session`. The logic is in `session.ts` and is tried out
 * without any of this.
 */

/** Builds the dependencies `startSession` needs. `googleClientId` is the OAuth client of Firebase's Google provider. */
export function sessionDeps(googleClientId: string): SessionDeps {
  // Checking an ID token needs only the client id. No client secret is used or stored here.
  const client = new OAuth2Client(googleClientId)
  if (getApps().length === 0) initializeApp()
  const auth = getAuth()
  return {
    async verifyFirebase(bearer) {
      try {
        // `true` also checks the session was not revoked, so a disabled or deleted account loses access at once.
        const decoded = await auth.verifyIdToken(bearer, true)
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
        const needsSession = (rawHd !== undefined && rawHdSub === undefined) || (rawPersonal && rawPersonalSub === undefined)
        return {
          uid: decoded.uid,
          hd,
          ...(personalGoogle ? { personalGoogle: true } : {}),
          ...(needsSession ? { needsSession: true } : {}),
          authTime: decoded.auth_time,
          signInProvider: decoded.firebase?.sign_in_provider,
          email: decoded.email,
          emailVerified: decoded.email_verified === true,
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
        return { sub: payload.sub, hd: payload.hd }
      } catch {
        return null
      }
    },
    async findUser(uid) {
      try {
        const user = await auth.getUser(uid)
        return {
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
