import { inflateSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { render, renderIcons, renderOgImage } from './icons.ts'
import type { Rendered } from './icons.ts'

/*
 * The icons a browser and a phone ask for are rendered from two drawings by "npm run icons", and kept in public/ as they are,
 * since a browser fetches them without running anything. This holds what is kept to what the drawings say, so the two cannot
 * drift apart unnoticed, and holds each file to what asks for it.
 */

/** The pixels of one of the images in an icon file. They are written with no filtering, a row at a time from the top. */
function pixelsOf(png: Buffer): Buffer {
  const data: Buffer[] = []
  for (let at = 8; at < png.length; at = at + 12 + png.readUInt32BE(at)) {
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))
  }
  const row = png.readUInt32BE(16) * 4 + 1
  const lines = inflateSync(Buffer.concat(data))
  return Buffer.from(lines.filter((_, at) => at % row !== 0))
}

/** How far apart two images are at their most different pixel. The renderer is a native library, and two machines may round the
 * shade of an edge differently, so a little apart is nothing and a changed drawing is a long way. */
function furthestApart(kept: Buffer, drawn: Buffer) {
  let most = 0
  for (let at = 0; at < drawn.length; at++) most = Math.max(most, Math.abs(kept[at]! - drawn[at]!))
  return most
}

describe('the icons a browser and a phone ask for', () => {
  const icons = renderIcons()
  const kept = (name: string) => readFileSync(new URL(`../public/${name}`, import.meta.url))

  it('give a browser a 16 and a 32 pixel image, and a phone a 180 pixel picture', () => {
    expect(icons.map((icon) => icon.name)).toEqual(['favicon.ico', 'apple-touch-icon.png'])
    expect(icons[0]!.images.map((image) => image.width)).toEqual([16, 32])
    expect(icons[1]!.images.map((image) => [image.width, image.height])).toEqual([[180, 180]])
  })

  it('are kept in public/ as the drawings render them, so "npm run icons" is run after a drawing changes', () => {
    for (const icon of icons) {
      const file = kept(icon.name)
      // A Windows icon file: six bytes of header, then sixteen for each image, the last four saying where the image starts.
      const images = icon.name.endsWith('.ico') ? icon.images.map((_, at) => file.subarray(file.readUInt32LE(6 + 16 * at + 12))) : [file]

      expect(images).toHaveLength(icon.images.length)
      images.forEach((image, at) => {
        const drawn = icon.images[at] as Rendered
        expect(furthestApart(pixelsOf(image), drawn.pixels), `${icon.name}, image ${at}`).toBeLessThanOrEqual(2)
      })
    }
  })

  it('give a phone nothing transparent, since it rounds the corners itself and shows black there', () => {
    const phone = render('favicon.svg', 180, { edgeToEdge: true })

    expect(phone.pixels.some((byte, at) => at % 4 === 3 && byte !== 255)).toBe(false)
    // A browser draws the tile's corners itself, so they are left clear.
    expect(render('favicon.svg', 32).pixels.subarray(0, 4)).toEqual(Buffer.from([0, 0, 0, 0]))
  })

  it('keep public/og-image.png matched to the generated social card at 1200x630', () => {
    const og = renderOgImage()
    expect(og.name).toBe('og-image.png')
    expect(og.images[0]?.width).toBe(1200)
    expect(og.images[0]?.height).toBe(630)
    const file = kept(og.name)
    expect(furthestApart(pixelsOf(file), og.images[0]!.pixels), og.name).toBeLessThanOrEqual(2)
  })

  it('describe the canvas and review question in the social image alt text', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    const alt = 'Sruja social preview: draw your system, spot the risks and review changes together, beside a system diagram and review questions.'
    for (const attribute of ['property="og:image:alt"', 'name="twitter:image:alt"']) {
      expect(new RegExp(`<meta\\s+${attribute}\\s+content="([^"]+)"`).exec(html)?.[1]).toBe(alt)
    }
  })
})
