/*
 * How a shared diagram is kept from being read on its way. It is sealed in the browser that shares
 * it, with a key that travels in the link and nowhere else, and it is opened in the browser that
 * follows the link. The service in between holds sealed bytes, and cannot read them.
 */

import { SEAL_START, SEAL_WAY, shapedAsSeal } from './shareProtocol.ts'

/**
 * A share key as it appears in a link: 32 bytes in the 64 URL-safe characters. Any key taken from
 * outside the app is checked against this before use.
 */
export const KEY_AS_LINK = /^[A-Za-z0-9_-]{43}$/

const KEY_LENGTH = 32

export type Sealed = {
  /** What is sent to the service: the scheme marker, the random start, the encrypted diagram and its proof. */
  bytes: Uint8Array<ArrayBuffer>
  /** The key, written so that it can stand in a link. */
  key: string
}

/** The result of decryption: `ok: false` only means it did not open — a different key, or changed or truncated bytes. */
export type Unsealed = { ok: true; plain: Uint8Array<ArrayBuffer> } | { ok: false }

const randomBytes = (length: number): Uint8Array<ArrayBuffer> => crypto.getRandomValues(new Uint8Array(length))

/**
 * Encrypts the bytes under a new key, or under the key of an earlier call when one is given (so a
 * link keeps working as its content changes). Every call uses a fresh random start, so two encryptions
 * of the same bytes look unrelated.
 */
export async function encryptShare(plain: Uint8Array<ArrayBuffer>, key?: string): Promise<Sealed> {
  const raw = key === undefined ? randomBytes(KEY_LENGTH) : fromLink(key)
  // Only the app writes keys, and it checks one before handing it over, so this is a fault in the app and not in a link.
  if (!raw) throw new Error('The key given is not one this app wrote.')
  const iv = randomBytes(SEAL_START)
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(raw, 'encrypt'), plain))
  const bytes = new Uint8Array(1 + SEAL_START + sealed.length)
  bytes[0] = SEAL_WAY
  bytes.set(iv, 1)
  bytes.set(sealed, 1 + SEAL_START)
  return { bytes, key: asLink(raw) }
}

export async function decryptShare(bytes: Uint8Array<ArrayBuffer>, key: string): Promise<Unsealed> {
  const raw = fromLink(key)
  if (!raw || raw.length !== KEY_LENGTH || !shapedAsSeal(bytes)) return { ok: false }
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 1 + SEAL_START) }, await aes(raw, 'decrypt'), bytes.subarray(1 + SEAL_START))
    return { ok: true, plain: new Uint8Array(plain) }
  } catch {
    return { ok: false }
  }
}

/** Random bytes as URL-safe text: a share id, or the edit word that authorizes replacing a share. */
export const freshLinkText = (length: number): string => asLink(randomBytes(length))

/** Those bytes as a web-crypto key for one of the two purposes; the browser keeps each key to its purpose. */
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
