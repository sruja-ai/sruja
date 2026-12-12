// Writes the icons a browser and a phone ask for, from the one drawing of the mark,
// public/favicon.svg: favicon.ico, with the mark at 16 and 32 pixels, and the icon a phone shows
// on its home screen. The drawing is a tile with blocks on it, simple enough to be drawn here
// exactly instead of through an image library, which keeps the tile's corners transparent.
// Run with "npm run icons" after changing the drawing.
import { deflateSync } from 'node:zlib'
import { readFileSync, writeFileSync } from 'node:fs'

const drawing = new URL('../public/favicon.svg', import.meta.url)

/** The drawing's parts: the size of its grid, the gradient on the tile, the tile and the blocks. */
function readDrawing(text) {
  const grid = Number(/viewBox="0 0 (\d+) \d+"/.exec(text)?.[1])
  const shades = [...text.matchAll(/<stop\b[^>]*>/g)].map(([stop]) => {
    const attribute = (name) => new RegExp(`${name}="([^"]*)"`).exec(stop)?.[1]
    const colour = attribute('stop-color') ?? ''
    return { at: Number(attribute('offset')), colour: [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16)) }
  })
  const rects = [...text.matchAll(/<rect\b([^>]+)>/g)].map(([, attributes]) =>
    Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])),
  )
  const shaped = rects.map((rect) => ({ x: Number(rect.x), y: Number(rect.y), w: Number(rect.width), h: Number(rect.height), r: Number(rect.rx ?? 0) }))
  const [tile, ...blocks] = shaped
  if (!(grid > 0) || shades.length < 2 || !tile || blocks.length === 0) throw new Error('The drawing is expected to be a gradient tile with blocks on it.')
  return { grid, shades, tile, blocks }
}

const clamp = (value, low, high) => Math.min(Math.max(value, low), high)

/** The colour of the gradient where it has gone `along` of its way, from the tile's top left corner to its bottom right. */
function shadeAt(shades, along) {
  let at = 0
  while (at < shades.length - 2 && along > shades[at + 1].at) at++
  const from = shades[at]
  const to = shades[at + 1]
  const between = (along - from.at) / (to.at - from.at)
  return from.colour.map((channel, index) => channel + (to.colour[index] - channel) * between)
}

/** Whether a point is inside a rectangle with rounded corners. */
function inside(x, y, { x: left, y: top, w, h, r }) {
  const nearestX = clamp(x, left + r, left + w - r)
  const nearestY = clamp(y, top + r, top + h - r)
  return (x - nearestX) ** 2 + (y - nearestY) ** 2 <= r * r
}

/**
 * The tile and the blocks for one size of icon. With `bleed` the tile fills the whole square with
 * square corners, which is what a phone wants: it rounds the corners itself and shows black
 * under anything transparent. The blocks are then a little nearer the corners of the tile.
 */
function placed(drawing, size, { bleed = false } = {}) {
  const { grid, tile, blocks } = drawing
  if (!bleed && size > 16) return { tile, blocks }

  const columns = [...new Set(blocks.map((block) => block.x))].toSorted((a, b) => a - b)
  const rows = [...new Set(blocks.map((block) => block.y))].toSorted((a, b) => a - b)
  if (bleed) {
    const toTheCorner = blocks[0].w * 0.086
    return {
      tile: { x: 0, y: 0, w: grid, h: grid, r: 0 },
      blocks: blocks.map((block) => ({ ...block, x: block.x + Math.sign(block.x - (grid - block.w) / 2) * toTheCorner, y: block.y + Math.sign(block.y - (grid - block.h) / 2) * toTheCorner })),
    }
  }

  // At 16 pixels the gaps between the blocks are under a pixel wide, and the blocks run into one
  // another. There each block is 3 pixels wide with a gap of a whole pixel, and every edge lies on
  // the boundary between pixels.
  const unit = drawing.grid / size
  const start = (count) => Math.floor((size - (count * 4 - 1)) / 2) * unit
  const columnStart = start(columns.length)
  const rowStart = start(rows.length)
  return {
    tile,
    blocks: blocks.map((block) => ({
      ...block,
      x: columnStart + columns.indexOf(block.x) * 4 * unit,
      y: rowStart + rows.indexOf(block.y) * 4 * unit,
      w: 3 * unit,
      h: 3 * unit,
      r: 0.75 * unit,
    })),
  }
}

/** The icon at `size` pixels, as straight, unpremultiplied red, green, blue and alpha. */
function draw(drawing, size, options) {
  const { tile, blocks } = placed(drawing, size, options)
  const across = Math.max(4, Math.ceil(320 / size))
  const pixels = Buffer.alloc(size * size * 4)

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let red = 0
      let green = 0
      let blue = 0
      let covered = 0
      for (let sy = 0; sy < across; sy++) {
        for (let sx = 0; sx < across; sx++) {
          // Several samples to a pixel, so an edge that crosses it is neither wholly on nor wholly off.
          const x = ((px + (sx + 0.5) / across) / size) * drawing.grid
          const y = ((py + (sy + 0.5) / across) / size) * drawing.grid
          if (!inside(x, y, tile)) continue
          const [r, g, b] = blocks.some((block) => inside(x, y, block))
            ? [255, 255, 255]
            : shadeAt(drawing.shades, clamp(((x - tile.x) / tile.w + (y - tile.y) / tile.h) / 2, 0, 1))
          red += r
          green += g
          blue += b
          covered++
        }
      }
      if (covered === 0) continue
      const at = (py * size + px) * 4
      pixels[at] = Math.round(red / covered)
      pixels[at + 1] = Math.round(green / covered)
      pixels[at + 2] = Math.round(blue / covered)
      pixels[at + 3] = Math.round((covered / (across * across)) * 255)
    }
  }
  return pixels
}

// The smallest file writers that do the job: an 8-bit RGBA PNG with no filtering, and a Windows
// icon file, which is a short list of PNG images.
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buffer) => {
  let c = 0xffffffff
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, checksum])
}
function png(size, pixels) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 6, 0, 0, 0], 8)
  // Each line of the image starts with a byte saying no filter was used.
  const image = Buffer.alloc(size * (size * 4 + 1))
  for (let line = 0; line < size; line++) pixels.copy(image, line * (size * 4 + 1) + 1, line * size * 4, (line + 1) * size * 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(image, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
function ico(images) {
  const list = Buffer.alloc(6 + 16 * images.length)
  list.writeUInt16LE(1, 2)
  list.writeUInt16LE(images.length, 4)
  let at = list.length
  images.forEach(({ size, bytes }, index) => {
    const entry = 6 + 16 * index
    list[entry] = size
    list[entry + 1] = size
    list.writeUInt16LE(1, entry + 4)
    list.writeUInt16LE(32, entry + 6)
    list.writeUInt32LE(bytes.length, entry + 8)
    list.writeUInt32LE(at, entry + 12)
    at += bytes.length
  })
  return Buffer.concat([list, ...images.map((image) => image.bytes)])
}

const mark = readDrawing(readFileSync(drawing, 'utf8'))
const sizes = [16, 32]
const save = (name, bytes) => {
  writeFileSync(new URL(`../public/${name}`, import.meta.url), bytes)
  console.log(`Wrote public/${name} (${bytes.length} bytes)`)
}
save('favicon.ico', ico(sizes.map((size) => ({ size, bytes: png(size, draw(mark, size)) }))))
save('apple-touch-icon.png', png(180, draw(mark, 180, { bleed: true })))
