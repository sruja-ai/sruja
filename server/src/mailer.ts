import { createTransport } from 'nodemailer'
import type { Mailer } from './signInNotice.ts'

/** A sign-in waits for its email, because Cloud Run may pause the instance once it has answered. */
const SEND_WITHIN_MS = 3000

/** Authenticate as the mailbox even when the sender is a verified alias. */
export function googleMailer({ user, appPassword, from }: {
  user?: string
  appPassword?: string
  from?: string
}): Mailer | undefined {
  const pass = appPassword?.replace(/\s/g, '')
  if (!user?.trim() || !pass) return undefined
  const address = from?.trim() || user.trim()
  const smtp = createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: user.trim(), pass },
  })
  return async ({ to, subject, text }) => {
    try {
      await smtp.sendMail({
        from: { name: 'Sruja', address },
        to: { name: '', address: to },
        subject,
        text,
        signal: AbortSignal.timeout(SEND_WITHIN_MS),
      })
    } catch {
      // SMTP replies can include the recipient or account details.
      throw new Error('Google SMTP delivery failed')
    }
  }
}
