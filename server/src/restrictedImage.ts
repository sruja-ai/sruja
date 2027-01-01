import { crc32 } from 'node:zlib'

const prefix = 'data:image/png;base64,'

/** Accept only a single canvas PNG. No SVG, text chunks, embedded files or trailing data. */
export function isRestrictedImage(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith(prefix)) return false
  const encoded = value.slice(prefix.length)
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.toString('base64') !== encoded || bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a') return false
  let pixels = false
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset)
    const kind = bytes.toString('latin1', offset + 4, offset + 8)
    const end = offset + 8 + length
    if (end + 4 > bytes.length || crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)) return false
    if (offset === 8) {
      if (kind !== 'IHDR' || length !== 13) return false
      const area = bytes.readUInt32BE(16) * bytes.readUInt32BE(20)
      if (area === 0 || area > 16_777_216) return false
    } else if (kind === 'IEND') return pixels && length === 0 && end + 4 === bytes.length
    else if (kind === 'IDAT') pixels ||= length > 0
    else if (!['sRGB', 'gAMA', 'cHRM', 'pHYs', 'PLTE', 'tRNS', 'iCCP'].includes(kind)) return false
    offset = end + 4
  }
  return false
}
