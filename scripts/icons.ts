// The icons a browser and a phone ask for, rendered from two drawings of the mark in public/: favicon.svg, and favicon-16.svg,
// which leaves out the curve that cannot be made out at 16 pixels. write-icons.mjs writes them. This is apart from it so that a
// test can hold what was written to the drawings.
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { Resvg } from '@resvg/resvg-js'

export type Drawing = 'favicon.svg' | 'favicon-16.svg'

export type Rendered = {
  width: number
  height: number
  /** The image as straight red, green, blue and alpha: four bytes to a pixel, a row at a time from the top. */
  pixels: Buffer
  png: Buffer
}

const drawings = {
  'favicon.svg': new URL('../public/favicon.svg', import.meta.url),
  'favicon-16.svg': new URL('../public/favicon-16.svg', import.meta.url),
} as const

/** The drawing with its tile as the whole square, square corners and all. The tile is the first rectangle in it. */
function wholeSquare(text: string): string {
  const grid = Number(/viewBox="0 0 (\d+) \d+"/.exec(text)?.[1])
  const tile = /<rect\b[^>]*>/.exec(text)?.[0]
  const fill = /fill="([^"]*)"/.exec(tile ?? '')?.[1]
  if (!(grid > 0) || !tile || !fill) throw new Error('The drawing is expected to say how wide it is, and to begin with a filled tile.')
  return text.replace(tile, `<rect x="0" y="0" width="${grid}" height="${grid}" fill="${fill}"/>`)
}

/**
 * A drawing at `width` pixels square. With `edgeToEdge` the tile is the whole square: a phone rounds the corners of an icon
 * itself and shows black under anything transparent, so the icon it shows has nothing transparent.
 */
export function render(drawing: Drawing, width: number, { edgeToEdge = false } = {}): Rendered {
  const text = readFileSync(drawings[drawing], 'utf8')
  const image = new Resvg(edgeToEdge ? wholeSquare(text) : text, {
    fitTo: { mode: 'width', value: width },
    // Nothing in a drawing is written in a font, so the fonts of the machine it is rendered on are not read.
    font: { loadSystemFonts: false },
  }).render()
  return { width: image.width, height: image.height, pixels: image.pixels, png: png(image.width, image.height, image.pixels) }
}

// The smallest file writers that do the job: an 8-bit RGBA PNG with no filtering, and a Windows icon file, which is a short list
// of PNG images. The pixels come from the renderer; the files are written here, so they are the same whatever machine rendered them.
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buffer: Buffer) => {
  let c = 0xffffffff
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, checksum])
}
function png(width: number, height: number, pixels: Buffer) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 6, 0, 0, 0], 8)
  // Each line of the image starts with a byte saying no filter was used.
  const image = Buffer.alloc(height * (width * 4 + 1))
  for (let line = 0; line < height; line++) pixels.copy(image, line * (width * 4 + 1) + 1, line * width * 4, (line + 1) * width * 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(image, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
function ico(images: readonly Rendered[]) {
  const list = Buffer.alloc(6 + 16 * images.length)
  list.writeUInt16LE(1, 2)
  list.writeUInt16LE(images.length, 4)
  let at = list.length
  images.forEach((image, index) => {
    const entry = 6 + 16 * index
    list[entry] = image.width
    list[entry + 1] = image.height
    list.writeUInt16LE(1, entry + 4)
    list.writeUInt16LE(32, entry + 6)
    list.writeUInt32LE(image.png.length, entry + 8)
    list.writeUInt32LE(at, entry + 12)
    at += image.png.length
  })
  return Buffer.concat([list, ...images.map((image) => image.png)])
}

export type Icon = { name: string; bytes: Buffer; images: readonly Rendered[] }

/** What "npm run icons" writes into public/: the icon of a browser's tab, and the icon a phone shows on its home screen. */
export function renderIcons(): Icon[] {
  const small = render('favicon-16.svg', 16)
  const tab = render('favicon.svg', 32)
  const phone = render('favicon.svg', 180, { edgeToEdge: true })
  if (phone.pixels.some((byte, at) => at % 4 === 3 && byte !== 255)) throw new Error('The phone\u2019s icon is expected to cover every pixel.')
  return [
    { name: 'favicon.ico', bytes: ico([small, tab]), images: [small, tab] },
    { name: 'apple-touch-icon.png', bytes: phone.png, images: [phone] },
  ]
}
