/*
 * How the page knows that the command it paired with is still the one behind the address. The page
 * sends a random challenge, and only a holder of the session secret can return the matching proof.
 * The page asks before every request, so the drawing and the secret never go to a program that was
 * given the port after the command ended. The command's half is `prove` in cli/src/link/session.ts.
 */

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const utf8 = new TextEncoder()

/** Returns a random challenge that is used once. */
export const newChallenge = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)))

/** Returns the proof for a challenge: its HMAC-SHA-256, keyed by the hash of the secret, which is all the command keeps. */
export async function linkProof(secret: string, challenge: string): Promise<string> {
  const secretHash = await crypto.subtle.digest('SHA-256', utf8.encode(secret))
  const key = await crypto.subtle.importKey('raw', secretHash, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8.encode(challenge))))
}

/** Whether `proof` answers the challenge with the secret. */
export const isLinkProof = async (secret: string, challenge: string, proof: unknown): Promise<boolean> => proof === (await linkProof(secret, challenge))
