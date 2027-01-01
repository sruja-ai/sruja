/*
 * Puts the home page of sruja.ai together in dist-home/: the page in site/, and the files in public/ that it shares
 * with the app. Run `npm run build:home`.
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { renderGallery, renderGuides, renderLesson, renderResource, renderSystem, systems } from './build-examples.mjs'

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
  'slack',
  'terms.html',
]

await rm(OUT, { recursive: true, force: true })
await cp(from('site'), OUT, { recursive: true })
await Promise.all(SHARED_FILES.map((name) => cp(from(`public/${name}`), `${OUT}/${name}`, { recursive: true })))

// Publish the walkthroughs as static pages. Keep their URLs and sitemap entries together.
const lessons = JSON.parse(await readFile(from('site/examples/lessons.json'), 'utf8'))
const pages = new Map([['examples/', renderGallery(lessons)], ...renderGuides(lessons)])
// Wrap the editorial pages in the same navigation and metadata as the walkthroughs.
for (const [slug, title, description] of [
  ['integrations/slack', 'Sruja Reviews for Slack', 'Send a private message to an assigned architecture reviewer. Learn how the pilot works, what admins approve and how to disconnect.'],
  ['features', 'Software architecture design and review features', 'Explore diagram imports, architecture checks, animated flows, AI drafts, team reviews and CI policies. See what works locally and what needs a connection.'],
  ['docs', 'Sruja documentation and quick start', 'Draw your first connection, answer a review question, import a system and share a diagram. Find guides for coding agents, policy checks and self-hosting.'],
  ['whats-new', 'What’s new in Sruja', 'Explore Sruja release highlights and try new architecture review, diagramming and coding agent workflows.'],
]) {
  const content = await readFile(from(`site/${slug}/index.html`), 'utf8')
  pages.set(slug + '/', renderResource(slug, title, description, content))
}
for (const lesson of lessons) {
  const path = `examples/${lesson.slug}/`
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(lesson.slug) || pages.has(path)) {
    throw new Error(`Invalid or duplicate example: ${lesson.slug}`)
  }
  pages.set(path, renderLesson(lesson, lessons))
}
for (const system of systems) {
  const parent = `examples/${system.slug}/`
  if (!pages.has(parent) || pages.has(parent + 'system/')) throw new Error('Invalid system page')
  pages.set(parent + 'system/', renderSystem(system))
}
for (const [path, html] of pages) {
  await mkdir(`${OUT}/${path}`, { recursive: true })
  await writeFile(`${OUT}/${path}index.html`, html)
}
const sitemap = await readFile(from('site/sitemap.xml'), 'utf8')
const entries = [...pages.keys()].map(path => `  <url><loc>https://sruja.ai/${path}</loc></url>`)
await writeFile(`${OUT}/sitemap.xml`, sitemap.replace('</urlset>', [...entries, '</urlset>'].join('\n')))
