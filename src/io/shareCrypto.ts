/*
 * How a shared diagram is kept from being read on its way. It is sealed in the browser that shares
 * it, with a key that travels in the link and nowhere else, and it is opened in the browser that
 * follows the link. The service in between holds sealed bytes, and cannot read them.
 */

/**
 * A key as it stands in a link: thirty-two bytes, written with the sixty-four characters a link gives no meaning to.
 * What is handed about as a key is checked against this before any use is made of it.
 */
export const KEY_AS_LINK = /^[A-Za-z0-9_-]{43}$/

/** The first byte of a seal, saying how it was made, so that a later way is told from this one. */
const WAY = 1
/** What starts the sealing differently each time, so the same diagram sealed twice looks unrelated. */
const IV_LENGTH = 12
/** What is added at the end, which will not hold if the bytes were changed on the way. */
const TAG_LENGTH = 16
const KEY_LENGTH = 32

export type Sealed = {
  /** What is sent to the service: the way, the start, the sealed diagram and its proof. */
  bytes: Uint8Array<ArrayBuffer>
  /** The key, written so that it can stand in a link. */
  key: string
}

/** What came of opening a seal. `ok: false` says only that it did not open: with another key, or from changed or cut bytes. */
export type Unsealed = { ok: true; plain: Uint8Array<ArrayBuffer> } | { ok: false }

const randomBytes = (length: number): Uint8Array<ArrayBuffer> => crypto.getRandomValues(new Uint8Array(length))

/**
 * Seals the bytes under a new key, or, where the key of an earlier seal is given, under that one: a link is kept while
 * what it opens changes. Either way the sealing starts differently each time, so two seals look unrelated.
 */
export async function seal(plain: Uint8Array<ArrayBuffer>, key?: string): Promise<Sealed> {
  const raw = key === undefined ? randomBytes(KEY_LENGTH) : fromLink(key)
  // Only the app writes keys, and it checks one before handing it over, so this is a fault in the app and not in a link.
  if (!raw) throw new Error('The key given is not one this app wrote.')
  const iv = randomBytes(IV_LENGTH)
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(raw, 'encrypt'), plain))
  const bytes = new Uint8Array(1 + IV_LENGTH + sealed.length)
  bytes[0] = WAY
  bytes.set(iv, 1)
  bytes.set(sealed, 1 + IV_LENGTH)
  return { bytes, key: asLink(raw) }
}

export async function unseal(bytes: Uint8Array<ArrayBuffer>, key: string): Promise<Unsealed> {
  const raw = fromLink(key)
  if (!raw || raw.length !== KEY_LENGTH || bytes[0] !== WAY || bytes.length <= 1 + IV_LENGTH + TAG_LENGTH) return { ok: false }
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 1 + IV_LENGTH) }, await aes(raw, 'decrypt'), bytes.subarray(1 + IV_LENGTH))
    return { ok: true, plain: new Uint8Array(plain) }
  } catch {
    return { ok: false }
  }
}

/** Random bytes as text that can stand in a link: the name of a share, or the word that changes it. */
export const freshLinkText = (length: number): string => asLink(randomBytes(length))

/** The same bytes as a key for one of the two things a key can do. A browser keeps a key to what it was made for. */
const aes = (raw: Uint8Array<ArrayBuffer>, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use])

/** Bytes as text that can stand anywhere in a link: the usual sixty-four characters, with `-` and `_` in place of the two a link gives a meaning to, and no padding. */
function asLink(bytes: Uint8Array<ArrayBuffer>): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

/** The bytes such text was made from, or null when it is not text that `asLink` could have written. */
function fromLink(text: string): Uint8Array<ArrayBuffer> | null {
  // Four characters stand for three bytes, so a length with one left over is not whole.
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(text.length / 4) * 4, '='))
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}
