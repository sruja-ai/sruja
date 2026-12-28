export type Mail = { to: string; subject: string; text: string }
/** Sends one email, or throws. The error names no address. */
export type Mailer = (mail: Mail) => Promise<void>

export type SignInProvider = 'Google' | 'GitHub'
/** Tells the owner of an account that a sign-in was added to it. Never throws. */
export type SignInNotice = (email: string, added: SignInProvider) => Promise<void>

/** Returns the notice that goes out by email. A failed email is logged without the address, and the sign-in goes on. */
export function signInNotice(send: Mailer, now: () => number = Date.now): SignInNotice {
  return async (email, added) => {
    const at = `${new Date(now()).toISOString().slice(0, 16).replace('T', ' ')} UTC`
    try {
      await send({
        to: email,
        subject: `${added} sign-in was added to your Sruja account`,
        text: [
          `${added} sign-in was added to the Sruja account for ${email} on ${at}.`,
          'If this was you, there is nothing to do.',
          `If it was not you, someone may be able to use your ${added} account. Change your ${added} password and check where that account is signed in.`,
          'Sruja sends this email once, when a new way to sign in is added. It never asks for a password.',
        ].join('\n\n') + '\n',
      })
    } catch (error) {
      console.error('sign-in notice not sent:', error instanceof Error ? error.message : 'unknown')
    }
  }
}
