/*
 * Puts the home page of sruja.ai together in dist-home/: the page in site/, and the files in public/ that it shares
 * with the app. Run `npm run build:home`.
 */
import { cp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const from = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const OUT = from('dist-home')

const SHARED_FILES = [
  '.well-known',
  '404.html',
  'apple-touch-icon.png',
  'favicon.ico',
  'favicon.svg',
  'og-image.png',
  'privacy.html',
  'robots.txt',
  'sitemap.xml',
  'terms.html',
]

await rm(OUT, { recursive: true, force: true })
await cp(from('site'), OUT, { recursive: true })
await Promise.all(SHARED_FILES.map((name) => cp(from(`public/${name}`), `${OUT}/${name}`, { recursive: true })))
