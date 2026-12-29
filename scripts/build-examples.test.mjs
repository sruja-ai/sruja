import { execFile } from 'node:child_process'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'

const source = path => new URL(`../${path}`, import.meta.url)
const lessons = JSON.parse(await readFile(source('site/examples/lessons.json'), 'utf8'))

it.each(lessons)('places each $slug message between distinct neighbouring blocks', lesson => {
  const nodes = new Map(lesson.nodes.map(node => [node.id, node]))
  expect(nodes.size).toBe(lesson.nodes.length)
  const cells = new Set()
  for (const node of lesson.nodes) {
    expect([0, 1, 2]).toContain(node.col)
    expect([0, 1]).toContain(node.row)
    cells.add(`${node.col},${node.row}`)
  }
  expect(cells.size).toBe(nodes.size)
  const visited = new Set()
  for (const { from, to, caption } of lesson.steps) {
    const a = nodes.get(from)
    const b = nodes.get(to)
    expect(Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row))).toBe(1)
    expect(caption.trim()).not.toBe('')
    visited.add(from).add(to)
  }
  expect(visited).toEqual(new Set(nodes.keys()))
})

it('builds linked, indexable walkthroughs from the files available to the publishing job', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sruja-home-'))
  const read = path => readFile(join(root, 'dist-home', path), 'utf8')
  try {
    const workflow = await readFile(source('.github/workflows/ci.yml'), 'utf8')
    for (const path of ['site/', 'public/', 'scripts/build-home.mjs', 'scripts/build-examples.mjs']) {
      expect(workflow).toContain(`/${path}\n`)
      await cp(source(path), join(root, path), { recursive: true })
    }
    await promisify(execFile)(process.execPath, ['scripts/build-home.mjs'], { cwd: root })
    const sitemap = await read('sitemap.xml')
    const gallery = await read('examples/index.html')
    const { systems } = await import('./build-examples.mjs')
    expect(gallery.match(/<iframe /g)).toHaveLength(1)
    const { hosting } = JSON.parse(await readFile(source('firebase.json'), 'utf8'))
    const policy = hosting.find(site => site.site === 'sruja-home').headers[0].headers[0].value
    expect(policy).toContain("frame-src https://app.sruja.ai; frame-ancestors 'none'")
    for (const { slug, flows, experiment, incident } of systems) {
      const path = `examples/${slug}/system/`
      const page = await read(path + 'index.html')
      expect(sitemap.split(`<loc>https://sruja.ai/${path}</loc>`)).toHaveLength(2)
      expect(gallery).toContain(`href="/${path}"`)
      expect(await read(`examples/${slug}/index.html`)).toContain(`href="/${path}"`)
      expect(page).toContain(`rel="canonical" href="https://sruja.ai/${path}"`)
      expect(page).toContain(`src="https://app.sruja.ai/embed.html?example=system-${slug}-${incident}" allowfullscreen`)
      expect(page).toContain(experiment.question)
      expect(page).toContain('data-other=')
      for (const flow of flows) {
        expect(page).toContain(`href="https://app.sruja.ai/?example=system-${slug}-${flow.id}&amp;present=1"`)
        expect(page).toContain(`data-story="${flow.id}"`)
      }
    }
    const home = await read('index.html')
    expect(home).toContain('href="/examples/"')
    expect(home).toContain('href="https://app.sruja.ai/?example=collaborative-editor&amp;review=1"')
    expect(home).not.toContain('checkout-incident')
    expect(gallery).toContain('href="/examples/checkout-retries/"')
    expect(await read('examples/checkout-retries/index.html')).toContain('href="https://app.sruja.ai/?example=checkout-incident"')
    expect(sitemap).toContain('<loc>https://sruja.ai/examples/checkout-retries/</loc>')
    expect(sitemap).toContain('<loc>https://sruja.ai/</loc>')
    for (const slug of ['', ...lessons.map(item => item.slug)]) {
      const path = slug ? `examples/${slug}/` : 'examples/'
      const html = await read(path + 'index.html')
      const url = 'https://sruja.ai/' + path
      expect(sitemap.split(`<loc>${url}</loc>`)).toHaveLength(2)
      expect(html).toContain(`rel="canonical" href="${url}"`)
      expect(html).toContain('name="description"')
      if (!slug) continue
      expect(gallery).toContain(`href="/${path}"`)
      expect(html).toContain(`src="https://app.sruja.ai/embed.html?example=learn-${slug}" allowfullscreen`)
      const app = `https://app.sruja.ai/?example=learn-${slug}`
      expect(html).toContain(`href="${app}"`)
      expect(html).toContain(`href="${app}&amp;present=1"`)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('escapes lesson text and rejects paths that could write outside the gallery', async () => {
  const { renderGallery, renderLesson } = await import('./build-examples.mjs')
  const example = { ...lessons[0], title: '<script>alert(1)</script>' }
  for (const html of [renderGallery([example]), renderLesson(example)]) {
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain(example.title)
  }
  expect(() => renderGallery([{ ...example, slug: '../other' }])).toThrow(/slug/)
  expect(() => renderGallery([example, example])).toThrow(/Duplicate/)
})
