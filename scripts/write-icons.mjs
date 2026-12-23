// Writes the icons a browser and a phone ask for, from two drawings of the mark in public/: favicon.svg, and favicon-16.svg for
// 16 pixels, where the curve of the mark cannot be made out. They are public/favicon.ico, with the mark at 16 and 32 pixels, and
// public/apple-touch-icon.png, the icon a phone shows on its home screen. icons.ts renders them, and a test holds what is here
// to the drawings.
// Run with "npm run icons" after changing a drawing.
import { writeFileSync } from 'node:fs'
import { renderIcons, renderOgImage } from './icons.ts'

for (const { name, bytes } of [...renderIcons(), renderOgImage()]) {
  writeFileSync(new URL(`../public/${name}`, import.meta.url), bytes)
  console.log(`Wrote public/${name} (${bytes.length} bytes)`)
}
