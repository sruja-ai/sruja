import { GoogleAuth, OAuth2Client } from 'google-auth-library'
import { getAuth } from 'firebase-admin/auth'
import { CHAT_ENDPOINT, type ChatProvider } from './chatReviews.ts'

const api = 'https://chat.googleapis.com/v1/'

export function chatProvider(project: string, verify: (uid: string, email: string, authTime?: number, expectedSub?: string) => Promise<boolean>,
  auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/chat.bot'] }), client = new OAuth2Client(), send = fetch): ChatProvider {
  async function call(path: string, body?: object) {
    const token = await auth.getAccessToken()
    if (!token) return
    const response = await send(api + path, {
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(4000), redirect: 'error',
    })
    if (!response.ok) return
    return await response.json() as { name?: string; spaceType?: string }
  }
  return {
    async authenticate(request) {
      const match = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')
      if (!match) return false
      try {
        const ticket = await client.verifyIdToken({ idToken: match[1]!, audience: CHAT_ENDPOINT })
        const claims = ticket.getPayload()
        return claims?.email_verified === true && claims.email === 'service-' + project + '@gcp-sa-gsuiteaddons.iam.gserviceaccount.com'
      } catch { return false }
    },
    async account(email, domain, authTime) {
      if (!domain || !email.endsWith('@' + domain)) return
      const user = await getAuth().getUserByEmail(email)
      const sub = user.customClaims?.hdSub
      if (user.customClaims?.hd !== domain || typeof sub !== 'string' || !/^\d+$/.test(sub) ||
        !await verify(user.uid, email, authTime, sub)) return
      return { uid: user.uid, user: 'users/' + sub }
    },
    async direct(user) {
      const space = await call('spaces:findDirectMessage?name=' + encodeURIComponent(user))
      if (space?.spaceType === 'DIRECT_MESSAGE' && space.name && /^spaces\/[\w-]+$/.test(space.name)) return space.name
    },
    async post(space, claim, body) {
      const message = await call(space + '/messages?requestId=' + encodeURIComponent(claim), body)
      if (message?.name?.startsWith(space + '/messages/')) return message.name
    },
  }
}
