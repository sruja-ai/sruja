import { OAuth2Client } from 'google-auth-library'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import type { SessionDeps } from './session.ts'

/*
 * The real callers of Google and of Firebase for `POST /me/session`. The logic is in `session.ts` and is tried out
 * without any of this.
 */

/** Builds the dependencies `startSession` needs. `googleClientId` is the OAuth client of Firebase's Google provider. */
export function sessionDeps(googleClientId: string, googleClientSecret?: string): SessionDeps {
  const client = new OAuth2Client(googleClientId, googleClientSecret)
  if (getApps().length === 0) initializeApp()
  const auth = getAuth()
  return {
    async verifyFirebase(bearer) {
      try {
        const decoded = await auth.verifyIdToken(bearer)
        return { uid: decoded.uid }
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
