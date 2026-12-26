// The icons a browser and a phone ask for, rendered from two drawings of the mark in public/: favicon.svg, and favicon-16.svg,
// which leaves out the curve that cannot be made out at 16 pixels. write-icons.mjs writes them. This is apart from it so that a
// test can hold what was written to the drawings.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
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

const socialLogo = new URL('../docs/brand/sruja-logo-dark.svg', import.meta.url)
const socialCanvas = new URL('../docs/brand/og-canvas.png', import.meta.url)
const socialFont = new URL('../docs/brand/fonts/SpaceGrotesk-Bold-subset.ttf', import.meta.url)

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

/**
 * The 1200x630 social preview image referenced by `og:image` and `twitter:image` in `index.html`.
 * Built from checked-in brand inputs only: the outlined dark logo, the Space Grotesk Bold subset and
 * a curated canvas screenshot, so rendering needs no system fonts or network and is identical everywhere.
 */
export function renderOgImage(): Icon {
  const logo = readFileSync(socialLogo, 'utf8')
  const inner = logo.replace(/^[\s\S]*?<title[^>]*>[\s\S]*?<\/title>/, '').replace(/<\/svg>\s*$/, '')
  const viewBox = /viewBox="([^"]+)"/.exec(logo)?.[1]
  if (!viewBox) throw new Error('Expected docs/brand/sruja-logo-dark.svg to declare a viewBox.')
  const canvas = readFileSync(socialCanvas).toString('base64')
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">',
    '<defs>',
    '<linearGradient id="social-background" x1="0" y1="0" x2="1" y2="1">',
    '<stop offset="0" stop-color="#0C0E22"/>',
    '<stop offset="0.55" stop-color="#14173A"/>',
    '<stop offset="1" stop-color="#1B1C4E"/>',
    '</linearGradient>',
    '<radialGradient id="social-glow" cx="0.78" cy="0.52" r="0.62">',
    '<stop offset="0" stop-color="#6366F1" stop-opacity="0.42"/>',
    '<stop offset="0.55" stop-color="#4F46E5" stop-opacity="0.16"/>',
    '<stop offset="1" stop-color="#4F46E5" stop-opacity="0"/>',
    '</radialGradient>',
    '<pattern id="social-dots" width="28" height="28" patternUnits="userSpaceOnUse">',
    '<circle cx="14" cy="14" r="1.35" fill="#A5B4FC" fill-opacity="0.22"/>',
    '</pattern>',
    '<clipPath id="social-canvas-clip"><rect x="528" y="140.87" width="640" height="348.27" rx="20"/></clipPath>',
    '<filter id="social-shadow" x="-15%" y="-15%" width="135%" height="145%">',
    '<feDropShadow dx="0" dy="22" stdDeviation="22" flood-color="#04051A" flood-opacity="0.72"/>',
    '</filter>',
    '</defs>',
    '<rect width="1200" height="630" fill="url(#social-background)"/>',
    '<rect width="1200" height="630" fill="url(#social-glow)"/>',
    '<rect width="1200" height="630" fill="url(#social-dots)"/>',
    `<svg x="42" y="44" width="258" height="97" viewBox="${viewBox}">${inner}</svg>`,
    // The tagline and the pill are set in fonts/SpaceGrotesk-Bold-subset.ttf, which holds only the
    // letters these lines use; a letter new to them draws as nothing until the subset is cut again
    // over its new text (docs/brand/README.md has the command).
    '<g font-family="Space Grotesk" font-weight="700" font-size="46">',
    '<text x="54" y="250" fill="#F4F4F8">Draw your system.</text>',
    '<text x="54" y="308" fill="#F59E0B">Spot the risks.</text>',
    '<text x="54" y="366" fill="#F4F4F8">Review changes</text>',
    '<text x="54" y="424" fill="#F4F4F8">together.</text>',
    '</g>',
    '<rect x="56" y="508" width="137" height="48" rx="24" fill="#FFFFFF" fill-opacity="0.08" stroke="#FFFFFF" stroke-opacity="0.16"/>',
    '<circle cx="78" cy="532" r="5" fill="#F59E0B"/>',
    '<text x="94" y="538.5" font-family="Space Grotesk" font-weight="700" font-size="24" fill="#C7D2FE">sruja.ai</text>',
    // The canvas shot is 1200x653; the box keeps its aspect and sits centred in the card.
    '<rect x="528" y="140.87" width="640" height="348.27" rx="20" fill="#04051A" filter="url(#social-shadow)"/>',
    `<image x="528" y="140.87" width="640" height="348.27" href="data:image/png;base64,${canvas}" preserveAspectRatio="xMidYMid slice" clip-path="url(#social-canvas-clip)"/>`,
    '<rect x="528.75" y="141.62" width="638.5" height="346.77" rx="19.5" fill="none" stroke="#FFFFFF" stroke-opacity="0.2" stroke-width="1.5"/>',
    '</svg>',
  ].join('')
  const image = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    // The tagline uses a checked-in subset of the brand font; no machine fonts are read.
    font: { loadSystemFonts: false, fontFiles: [fileURLToPath(socialFont)] },
  }).render()
  if (image.pixels.some((byte, at) => at % 4 === 3 && byte !== 255)) throw new Error('The social preview image is expected to cover every pixel.')
  const rendered: Rendered = { width: image.width, height: image.height, pixels: image.pixels, png: png(image.width, image.height, image.pixels) }
  return { name: 'og-image.png', bytes: rendered.png, images: [rendered] }
}
