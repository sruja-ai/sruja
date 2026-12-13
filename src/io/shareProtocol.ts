/*
 * What the app and the share service agree on. Both read this file, so neither can drift from the other unnoticed.
 */

/** Where one share is kept, under the share service's own address. */
export const sharePath = (id: string): string => `/s/${id}`

/** Carries the word that lets a share be replaced or taken away. It is never put in a link. */
export const EDIT_HEADER = 'X-Sruja-Edit'

/** Carries what proves, where the service asks for it, that a person asked for a share to be kept. */
export const PROOF_HEADER = 'X-Sruja-Proof'

/** The name of a share: sixteen characters, written with the sixty-four a link gives no meaning to. */
export const SHARE_ID = /^[A-Za-z0-9_-]{16}$/

/** The word that changes a share: thirty-two bytes, written the same way. */
export const SHARE_WORD = /^[A-Za-z0-9_-]{43}$/

/** True for an address on this machine, where the service is run to be tried and nothing is at stake. */
export const onThisMachine = (address: string): boolean => {
  try {
    const { hostname } = new URL(address)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
  } catch {
    return false
  }
}

/** The most one share may hold, sealed. A diagram of forty blocks comes to 30 kB. */
export const SHARE_MAX_BYTES = 512 * 1024

/** How long a link works, in days, from the last time its share was made. */
export const SHARE_DAYS = 365
