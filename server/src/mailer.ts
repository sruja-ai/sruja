import type { Post } from './slackProvider.ts'

/*
 * Sends plain-text email through Brevo. `fetch` is taken as a parameter, so tests stand in for it. The body of a refusal
 * is never kept or logged, since it can repeat the address.
 */

export type Mail = { to: string; subject: string; text: string }
/** Sends one email, or throws. The error names no address. */
export type Mailer = (mail: Mail) => Promise<void>

const BREVO = 'https://api.brevo.com/v3/smtp/email'
/** A sign-in waits for its email, because Cloud Run may pause the instance once it has answered. */
const SEND_WITHIN_MS = 3000

/** Returns a sender, or undefined when the key or the sender address is missing: then no email is sent. */
export function brevoMailer({ apiKey, from }: { apiKey: string; from: string }, post: Post = fetch): Mailer | undefined {
  if (apiKey === '' || from === '') return undefined
  return async ({ to, subject, text }) => {
    let status: number
    try {
      const answer = await post(BREVO, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(SEND_WITHIN_MS),
        headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { name: 'Sruja', email: from }, to: [{ email: to }], subject, textContent: text }),
      })
      status = answer.status
    } catch {
      throw new Error('the email service did not answer')
    }
    if (status !== 201 && status !== 202) throw new Error(`the email service answered ${status}`)
  }
}
