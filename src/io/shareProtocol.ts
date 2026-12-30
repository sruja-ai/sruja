/*
 * What the app and the share service agree on. Both read this file, so neither can drift from the other unnoticed.
 */

export const SRUJA_CHATGPT_CALLBACK = 'https://chatgpt.com/connector/oauth/JZr30P1cyix_'

// Registration and browser consent must agree on the exact destination before adding a code.
// The stable OpenAI callback requires issuer identification on the authorization response.
export function isMcpCallback(uri: string): boolean {
  if (uri === 'https://claude.ai/api/mcp/auth_callback' || uri === 'https://chatgpt.com/connector_platform_oauth_redirect') return true
  // Exact redirect assigned to the Sruja plugin by OpenAI. Other connector IDs are separate clients.
  if (uri === SRUJA_CHATGPT_CALLBACK) return true
  const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}\/(?:oauth\/)?callback(?:\/[\w-]{1,128})?$/
  return loopback.test(uri) && URL.canParse(uri) && new URL(uri).href === uri
}

/** Per-link limits shared by the access editor and service. */
export const READER_LIMIT = 100
/** The most live team links one personal Google account can make. Expired and stopped links do not count. */
export const PERSONAL_LINK_LIMIT = 50
export const PUBLISHER_LIMIT = 100
export const REVIEWER_LIMIT = 10

/** Where one share is kept, under the share service's own address. */
export const sharePath = (id: string): string => `/s/${id}`

/** Carries the word that lets a share be replaced or taken away. It is never put in a link. */
export const EDIT_HEADER = 'X-Sruja-Edit'

/** Carries what proves, where the service asks for it, that a person asked for a share to be kept. */
export const PROOF_HEADER = 'X-Sruja-Proof'

/** Carries the version of a team link a page last saw, so a publish that saw an older one is refused, not silently lost. */
export const VERSION_HEADER = 'If-Match'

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

/** The first byte of a seal, saying how it was made, so that a later way is told from this one. */
export const SEAL_WAY = 1
/** What starts the sealing differently each time, so the same diagram sealed twice looks unrelated. */
export const SEAL_START = 12
/** What is added at the end, which will not hold if the bytes were changed on the way. */
export const SEAL_PROOF = 16

/**
 * True for bytes with the shape of a seal the app makes: its way, its start, its proof, and at least one sealed byte.
 * Nothing more can be said of them without the key, and the service has it not: this is all it can ask.
 */
export const shapedAsSeal = (bytes: Uint8Array): boolean => bytes[0] === SEAL_WAY && bytes.length > 1 + SEAL_START + SEAL_PROOF
