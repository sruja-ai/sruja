import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

/*
 * The four pictures of the checkout tour (scripts/capture-tour-shots.mjs) are used on the checkout and features pages with the
 * size each file is, so the page keeps their room before they load and never shows a link to a file that is gone.
 */
const here = new URL('../site/', import.meta.url)
const page = ['examples/checkout-retries/index.html', 'features/index.html'].map(path => readFileSync(new URL(path, here), 'utf8')).join('\n')

/** The size a WebP file says it is, read from its first chunk as a browser reads it. */
function webpSize(file: Buffer): { width: number; height: number } {
  expect(file.toString('ascii', 0, 4)).toBe('RIFF')
  expect(file.toString('ascii', 8, 12)).toBe('WEBP')
  const kind = file.toString('ascii', 12, 16)
  if (kind === 'VP8X') return { width: 1 + file.readUIntLE(24, 3), height: 1 + file.readUIntLE(27, 3) }
  if (kind === 'VP8L') {
    const bits = file.readUInt32LE(21)
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
  }
  return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff }
}

const pictures = [...page.matchAll(/<(?:img|source)\b[^>]*\/images\/checkout-[^>]*>/g)].map(([tag]) => tag)

it('names each picture of the tour a WebP that exists, at the size the file is', () => {
  expect(pictures).toHaveLength(6)
  for (const tag of pictures) {
    const path = tag.match(/(?:srcset|src)="(\/images\/[^"]+)"/)![1]
    expect(path, tag).toMatch(/\.webp$/)
    const { width, height } = webpSize(readFileSync(new URL(`.${path}`, here)))
    expect(tag).toContain(`width="${width}"`)
    expect(tag).toContain(`height="${height}"`)
  }
})

it('enlarges each view to a WebP that exists', () => {
  const links = [...page.matchAll(/<a\b[^>]* href="(\/images\/checkout-[^"]+)"/g)].map(([, href]) => href)
  expect(links).toHaveLength(3)
  for (const href of links) {
    expect(href).toMatch(/\.webp$/)
    expect(readFileSync(new URL(`.${href}`, here)).toString('ascii', 8, 12)).toBe('WEBP')
  }
})
