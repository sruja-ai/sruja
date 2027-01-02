import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { buildDocs, htmlToPlainText } from '../docs-site/build.mjs'
import { CONTRIBUTOR_EXCLUDED_PATTERNS, DOCS_GROUPS, DOCS_PAGES, REPO_RAW_BASE, SITE_ORIGIN, pageUrlPath } from '../docs-site/manifest.mjs'
import { renderMarkdown, resolveDocLink, slugifyHeading, stripInlineMarkdown } from '../docs-site/markdown.mjs'
import { checkDocsBuild } from './check-docs-links.mjs'

const source = (path) => new URL(`../${path}`, import.meta.url)

async function buildTempHome({ mutateRepo } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'sruja-docs-home-'))
  for (const path of [
    'site/',
    'public/',
    'docs-site/',
    'docs/images/',
    'scripts/build-home.mjs',
    'scripts/build-examples.mjs',
  ]) {
    await cp(source(path), join(root, path), { recursive: true })
  }
  for (const page of DOCS_PAGES) {
    if (page.format !== 'markdown') continue
    const dest = join(root, page.source)
    await mkdir(dirname(dest), { recursive: true })
    await cp(source(page.source), dest)
  }
  if (mutateRepo) await mutateRepo(root)
  await promisify(execFile)(process.execPath, ['scripts/build-home.mjs'], { cwd: root })
  return root
}

it('renders Markdown safely with anchored headings, deduplicated IDs, tables and literal code links', () => {
  const md = [
    '# Title',
    '',
    '## Overview',
    '',
    'Example inline code `![alt](docs/images/fake.svg)` and <script>alert(1)</script>.',
    '',
    '```sh',
    '# not a heading',
    'echo "[not a link](missing.md)"',
    '```',
    '',
    '## Overview',
    '',
    '| Key | Value |',
    '| --- | --- |',
    '| `a\\|b` | [CLI](cli.md#mcp-server) |',
    '',
    '> Quoted note with **bold** and *italic*.',
    '',
    '- One',
    '  - Nested',
    '- Two',
    '',
    '---',
  ].join('\n')

  const rendered = renderMarkdown(md, 'docs/guide.md')
  expect(rendered.title).toBe('Title')
  expect(rendered.headings.map((h) => h.id)).toEqual(['overview', 'overview-1'])
  expect(rendered.html).toContain('<code>![alt](docs/images/fake.svg)</code>')
  expect(rendered.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  expect(rendered.html).not.toContain('<script>')
  expect(rendered.html).toContain('href="/docs/reference/cli/#mcp-server"')
  expect(rendered.html).toContain('class="docs-anchor"')
  expect(rendered.html).toContain('class="docs-table-wrap"')
  expect(rendered.html).toContain('<th role="columnheader" scope="col">Value</th>')
  expect(rendered.html).toContain('<span class="docs-cell-label" aria-hidden="true">Value</span>')
  expect(rendered.html).toContain('<blockquote>')
  expect(rendered.html).toContain('<ul><li>One<ul><li>Nested</li></ul></li>')
  expect(rendered.html).toContain('<hr />')
  expect(rendered.images.size).toBe(0)
  expect(slugifyHeading('Checking links across files (experimental)')).toBe('checking-links-across-files-experimental')
  expect(stripInlineMarkdown('**Bold** `code` review_open _italic_ [link](https://example.com)')).toBe(
    'Bold code review_open italic link',
  )
})

it('keeps long sections searchable and provides mobile navigation to the same headings', async () => {
  const root = await buildTempHome({
    async mutateRepo(dir) {
      const page = join(dir, 'docs/guide.md')
      await writeFile(page, `
## Check late content

${'word '.repeat(350)}final-search-term
`, { flag: 'a' })
    },
  })
  try {
    const index = JSON.parse(await readFile(join(root, 'dist-home/docs/search-index.json'), 'utf8'))
    const entry = index.find((item) => item.url === '/docs/design/editor/#check-late-content')
    expect(entry.text).toContain('final-search-term')
    expect(entry.snippet.length).toBeLessThanOrEqual(201)
    expect(index.some((item) => item.url === '/docs/#start-points' && item.text.includes('Start from code'))).toBe(true)
    const guide = await readFile(join(root, 'dist-home/docs/design/editor/index.html'), 'utf8')
    expect(guide).toContain('<details class="docs-jump">')
    expect(guide.split('href="#check-late-content"')).toHaveLength(4) // Desktop, mobile and the heading itself.
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('rewrites internal docs, repo blobs, repo directories and external links deterministically', () => {
  expect(resolveDocLink('cli.md#mcp-server', 'docs/guide.md')).toBe('/docs/reference/cli/#mcp-server')
  expect(resolveDocLink('remote-mcp.md#propose-a-change-to-the-selected-version', 'docs/architecture-proposals.md')).toBe(
    '/docs/agents/remote-mcp/#propose-a-change-to-the-selected-version',
  )
  expect(resolveDocLink('architecture-proposals.md', 'docs/remote-mcp.md')).toBe('/docs/design/proposals/')
  expect(resolveDocLink('policies.md', 'docs/concepts.md')).toBe('/docs/review/policies/')
  expect(resolveDocLink('../README.md#getting-started', 'docs/guide.md')).toBe(
    'https://github.com/sruja-ai/sruja/blob/main/README.md#getting-started',
  )
  expect(resolveDocLink('../examples/project-links', 'docs/guide.md')).toBe(
    'https://github.com/sruja-ai/sruja/tree/main/examples/project-links',
  )
  expect(resolveDocLink('https://example.com/a', 'docs/guide.md')).toBe('https://example.com/a')
  expect(resolveDocLink('#local', 'docs/guide.md')).toBe('#local')
  expect(resolveDocLink('/system-design-review-checklist/', 'docs/guide.md')).toBe('/system-design-review-checklist/')
  expect(resolveDocLink('mailto:support@sruja.ai', 'docs/guide.md')).toBe('mailto:support@sruja.ai')
})

it('builds standalone with local images and passes all link, CSP and sitemap checks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sruja-docs-standalone-'))
  try {
    const outDir = join(root, 'dist/docs')
    await mkdir(join(root, 'docs/images'), { recursive: true })
    await writeFile(join(root, 'docs/images/sample.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    const built = renderMarkdown('![Sample](images/sample.svg)', 'docs/guide.md')
    expect(built.html).toContain('src="/docs/assets/sample.svg"')
    expect(built.images.get('docs/images/sample.svg')).toBe('sample.svg')

    const paths = await buildDocs({ outDir, standalone: true })
    expect(paths.length).toBe(DOCS_PAGES.length)
    expect(paths).toContain('docs/')
    expect(paths).toContain('docs/getting-started/first-review/')
    expect(DOCS_PAGES[1]).toMatchObject({ slug: 'getting-started/first-review', source: 'docs/first-review.md' })
    expect(paths).toContain('docs/concepts/glossary/')
    expect(paths).toContain('docs/design/proposals/')
    expect(paths).toContain('docs/agents/remote-mcp/')
    expect(paths).toContain('docs/automation/retry-walkthrough/')
    expect(paths).toContain('docs/reference/review/')
    expect(paths).toContain('docs/reference/cli/')
    for (const group of DOCS_GROUPS) {
      expect(DOCS_PAGES.some((page) => page.group === group)).toBe(true)
    }
    expect(new Set(paths).size).toBe(DOCS_PAGES.length)
    expect(await readFile(join(root, 'dist/home.css'), 'utf8')).toContain('--indigo')
    const index = JSON.parse(await readFile(join(outDir, 'search-index.json'), 'utf8'))
    expect(index.length).toBeGreaterThan(DOCS_PAGES.length)
    expect(index.some((entry) => entry.url.startsWith('/docs/getting-started/first-review/')
      && entry.text.includes('project_context'))).toBe(true)
    const firstReview = await readFile(join(outDir, 'getting-started/first-review/index.html'), 'utf8')
    expect(firstReview).toContain('data-code-wrap')
    expect(firstReview).toContain('project_context')
    expect(firstReview).toContain('draw_diagram')
    for (const [path, bookmark] of [
      ['concepts/glossary', 'concepts'],
      ['design/editor', 'user-guide'],
      ['reference/cli', 'maintainer-setup-for-npm'],
      ['reference/cli', 'not-in-this-slice'],
      ['review/policies', 'policies'],
      ['review/core-pack-questions', 'what-the-core-pack-asks'],
    ]) {
      const page = await readFile(join(outDir, path, 'index.html'), 'utf8')
      expect(page).toContain(`id="${bookmark}"`)
    }
    for (const entry of index) {
      const entryPath = entry.url.split('#')[0].toLowerCase()
      for (const excluded of CONTRIBUTOR_EXCLUDED_PATTERNS) {
        const isDir = excluded.endsWith('/')
        const isDocsPath = excluded.startsWith('docs/')
        const slug = excluded.replace(/^docs\//, '').replace(/\.md$/, '').replace(/\/$/, '').toLowerCase()
        const leaked = isDir || isDocsPath
          ? entryPath === `/docs/${slug}/` || entryPath.startsWith(`/docs/${slug}/`)
          : entryPath === `/docs/${slug}/`
        expect(leaked).toBe(false)
      }
    }
    const documentIndex = JSON.parse(await readFile(join(outDir, 'document-index.json'), 'utf8'))
    expect(documentIndex.schemaVersion).toBe(1)
    expect(documentIndex.documents).toHaveLength(DOCS_PAGES.length)
    const reference = documentIndex.documents.find((entry) => entry.canonicalUrl === `${SITE_ORIGIN}/docs/reference/review/`)
    expect(reference).toEqual({
      title: 'Review reference for engineers and coding agents',
      group: 'Reference',
      canonicalUrl: `${SITE_ORIGIN}/docs/reference/review/`,
      markdownSource: {
        path: 'docs/review-reference.md',
        url: `${REPO_RAW_BASE}docs/review-reference.md`,
      },
    })
    expect(documentIndex.documents.find((entry) => entry.canonicalUrl === `${SITE_ORIGIN}/docs/`).markdownSource).toBeNull()
    const referenceHtml = await readFile(join(outDir, 'reference/review/index.html'), 'utf8')
    expect(referenceHtml).toContain(`href="${REPO_RAW_BASE}docs/review-reference.md"`)
    expect(referenceHtml).toContain('View Markdown source')
    for (const page of DOCS_PAGES.filter((entry) => entry.format === 'markdown')) {
      const htmlPath = join(outDir, page.slug, 'index.html')
      const html = await readFile(htmlPath, 'utf8')
      expect(html).toContain(`href="${REPO_RAW_BASE}${page.source}"`)
    }
    const landingHtml = await readFile(join(outDir, 'index.html'), 'utf8')
    expect(landingHtml).not.toContain(`${REPO_RAW_BASE}site/docs/index.html`)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('passes link, fragment, canonical, sitemap, CSP and search index checks on built dist-home', async () => {
  const root = await buildTempHome()
  try {
    const dist = join(root, 'dist-home')
    expect(checkDocsBuild(dist)).toEqual([])

    const sitemap = await readFile(join(dist, 'sitemap.xml'), 'utf8')
    for (const page of DOCS_PAGES) {
      expect(sitemap).toContain(`<loc>https://sruja.ai${pageUrlPath(page.slug)}</loc>`)
    }

    // Verify zero inline scripts, eval or WebAssembly in docs output (matches firebase.json CSP).
    const { hosting } = JSON.parse(await readFile(source('firebase.json'), 'utf8'))
    const policy = hosting.find((site) => site.site === 'sruja-home').headers[0].headers[0].value
    expect(policy).toContain("script-src 'self' https://cloud.umami.is")
    const docsJs = await readFile(join(dist, 'docs/docs.js'), 'utf8')
    expect(docsJs).not.toMatch(/WebAssembly|eval\(|new Function/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('preserves literal dollar sequences in inline code, links and nested lists', () => {
  const md = [
    "Run ``echo $$ $& $1 $` $'`` and check [cost $& $1](https://example.com/?x=$$&y=$&).",
    '',
    '- Outer item',
    '  - Nested `price $$ $&`',
  ].join('\n')

  const rendered = renderMarkdown(md, 'docs/guide.md')
  expect(rendered.html).toContain('<code>echo $$ $&amp; $1 $` $&#39;</code>')
  expect(rendered.html).toContain('href="https://example.com/?x=$$&amp;y=$&amp;"')
  expect(rendered.html).toContain('>cost $&amp; $1</a>')
  expect(rendered.html).toContain('<code>price $$ $&amp;</code>')
})

it('extracts plain text without regex tag filtering or double entity unescaping', () => {
  expect(htmlToPlainText('<p>Hello <strong>world</strong></p>')).toBe('Hello world')
  expect(htmlToPlainText('<p>A</p><script>bad()</script ><p>B</p>')).toBe('A B')
  expect(htmlToPlainText('<p>A</p><SCRIPT type="text/javascript">bad()</SCRIPT\n><p>B</p>')).toBe('A B')
  expect(htmlToPlainText('<style>.x{color:red}</style ><span>Keep</span>')).toBe('Keep')
  expect(htmlToPlainText('<p>&amp;lt;script&amp;gt; &amp;quot;x&amp;quot;</p>')).toBe('&lt;script&gt; &quot;x&quot;')
  expect(htmlToPlainText('<p>Safe</p><script>unclosed')).toBe('Safe')
  expect(htmlToPlainText("<p>A</p><!-- don't drop this --><p>B</p><p>C</p>")).toBe('A B C')
  expect(htmlToPlainText('<p>A</p><!-- unterminated comment <p>B</p>')).toBe('A')
})

it('copies only referenced docs/images assets in sparse builds and fails on missing images', async () => {
  const workflow = await readFile(source('.github/workflows/ci.yml'), 'utf8')
  expect(workflow).toContain('/docs/images/\n')
  for (const page of DOCS_PAGES.filter((entry) => entry.format === 'markdown')) {
    expect(workflow).toContain(`/${page.source}\n`)
  }
  expect(workflow).toContain('/docs/remote-mcp.md\n            /docs/review-reference.md\n')

  const defaultRoot = await buildTempHome()
  try {
    const entries = await readdir(join(defaultRoot, 'dist-home/docs/assets'))
    expect(entries.sort()).toEqual(['editor-connect.png', 'review-question.png'])
    const guide = await readFile(join(defaultRoot, 'dist-home/docs/design/editor/index.html'), 'utf8')
    expect(guide).toContain('src="/docs/assets/editor-connect.png"')
    const review = await readFile(join(defaultRoot, 'dist-home/docs/getting-started/first-review/index.html'), 'utf8')
    expect(review).toContain('src="/docs/assets/review-question.png"')
  } finally {
    await rm(defaultRoot, { recursive: true, force: true })
  }

  const withImageRoot = await buildTempHome({
    mutateRepo: async (root) => {
      const guidePath = join(root, 'docs/retry-walkthrough.md')
      const original = await readFile(guidePath, 'utf8')
      await writeFile(guidePath, `${original}\n\n![Checkout review](images/checkout-review.svg)\n`)
    },
  })
  try {
    const dist = join(withImageRoot, 'dist-home')
    expect(checkDocsBuild(dist)).toEqual([])
    const assets = await readdir(join(dist, 'docs/assets'))
    expect(assets.sort()).toEqual(['checkout-review.svg', 'editor-connect.png', 'review-question.png'])
    const html = await readFile(join(dist, 'docs/automation/retry-walkthrough/index.html'), 'utf8')
    expect(html).toContain('<img src="/docs/assets/checkout-review.svg" alt="Checkout review" loading="lazy" />')
  } finally {
    await rm(withImageRoot, { recursive: true, force: true })
  }

  const missingRoot = await mkdtemp(join(tmpdir(), 'sruja-docs-missing-img-'))
  try {
    for (const path of ['site/', 'public/', 'docs-site/', 'docs/images/', 'scripts/build-home.mjs', 'scripts/build-examples.mjs']) {
      await cp(source(path), join(missingRoot, path), { recursive: true })
    }
    for (const page of DOCS_PAGES) {
      if (page.format !== 'markdown') continue
      const dest = join(missingRoot, page.source)
      await mkdir(dirname(dest), { recursive: true })
      await cp(source(page.source), dest)
    }
    const guidePath = join(missingRoot, 'docs/retry-walkthrough.md')
    await writeFile(guidePath, `${await readFile(guidePath, 'utf8')}\n\n![Missing](images/does-not-exist.svg)\n`)
    const missingImageError = await promisify(execFile)(process.execPath, ['scripts/build-home.mjs'], {
      cwd: missingRoot,
    }).catch((err) => err)
    expect(missingImageError).toBeInstanceOf(Error)
    expect(missingImageError.message).toContain('does-not-exist.svg')
  } finally {
    await rm(missingRoot, { recursive: true, force: true })
  }
})

it('fails CI check on broken internal links, broken fragments, missing images, inline scripts and route collisions', async () => {
  const root = await buildTempHome()
  try {
    const dist = join(root, 'dist-home')
    const landing = await readFile(join(dist, 'docs/index.html'), 'utf8')
    for (const anchor of ['id="draw"', 'id="review"', 'id="share"', 'id="agents"']) {
      expect(landing).toContain(anchor)
    }
    expect(landing).toContain('data-open-search')
    expect((landing.match(/class="docs-start-card"/g) ?? []).length).toBe(4)
    expect(landing).toContain('href="/docs/getting-started/first-review/"')
    expect(landing).toContain('href="https://app.sruja.ai/?example=shared-document&amp;review=1"')
    expect(landing).toContain('href="/docs/design/editor/#browse-a-local-project"')

    const target = join(dist, 'docs/concepts/glossary/index.html')
    const original = await readFile(target, 'utf8')
    expect(original).toContain('<span>Get started</span> <span aria-hidden="true">/</span> <span>Concepts &amp; glossary</span>')
    expect(original).toContain('Decisions, rules and results')

    await writeFile(target, original + '<a href="/docs/does-not-exist/">Broken</a>')
    expect(checkDocsBuild(dist).join('\n')).toContain('broken link target "/docs/does-not-exist/"')

    await writeFile(target, original + '<a href="/docs/reference/cli/#no-such-heading">Broken anchor</a>')
    expect(checkDocsBuild(dist).join('\n')).toContain('broken fragment "#no-such-heading"')

    await writeFile(target, original + '<img src="/docs/assets/missing.png" alt="missing" />')
    expect(checkDocsBuild(dist).join('\n')).toContain('broken image target "/docs/assets/missing.png"')

    await writeFile(target, original + '<a href="/docs/concepts/glossary/&amp;quot;">Bad entity</a>')
    expect(checkDocsBuild(dist).join('\n')).toContain('broken link target "/docs/concepts/glossary/&amp;quot;"')

    await writeFile(target, original + '<script>window.x = 1</script>')
    expect(checkDocsBuild(dist).join('\n')).toContain('violates sruja-home CSP')

    await writeFile(target, original + '<script>window.x = 1</script >')
    expect(checkDocsBuild(dist).join('\n')).toContain('inline executable <script> violates sruja-home CSP')

    await writeFile(target, original + '<SCRIPT>window.x = 1</SCRIPT\n>')
    expect(checkDocsBuild(dist).join('\n')).toContain('inline executable <script> violates sruja-home CSP')

    await writeFile(target, original + '<script>window.x = 1')
    expect(checkDocsBuild(dist).join('\n')).toContain('unclosed <script> tag violates sruja-home CSP')

    await writeFile(target, original)
    const searchPath = join(dist, 'docs/search-index.json')
    const originalSearch = await readFile(searchPath, 'utf8')
    await writeFile(searchPath, JSON.stringify([{ url: '/docs/development/#internal', title: 'Dev', pageTitle: 'Dev', group: 'Internal', heading: 'Dev', snippet: 'x', text: 'x' }]))
    const searchErrors = checkDocsBuild(dist).join('\n')
    expect(searchErrors).toContain('unexpected unlisted page')
    expect(searchErrors).toContain('contributor material leaked')
    await writeFile(searchPath, originalSearch)

    const sitemapPath = join(dist, 'sitemap.xml')
    const originalSitemap = await readFile(sitemapPath, 'utf8')
    await writeFile(sitemapPath, originalSitemap.replace('<loc>https://sruja.ai/docs/concepts/glossary/</loc>', ''))
    expect(checkDocsBuild(dist).join('\n')).toContain('https://sruja.ai/docs/concepts/glossary/')
    await writeFile(sitemapPath, originalSitemap)

    const documentIndexPath = join(dist, 'docs/document-index.json')
    const originalDocumentIndex = await readFile(documentIndexPath, 'utf8')
    const documentIndex = JSON.parse(originalDocumentIndex)
    const unsafeDocument = documentIndex.documents.find((entry) => entry.canonicalUrl === 'https://sruja.ai/docs/reference/review/')
    unsafeDocument.markdownSource = {
      path: 'AGENTS.md',
      url: 'https://raw.githubusercontent.com/sruja-ai/sruja/main/AGENTS.md',
    }
    await writeFile(documentIndexPath, JSON.stringify(documentIndex))
    const documentIndexErrors = checkDocsBuild(dist).join('\n')
    expect(documentIndexErrors).toContain('Markdown source does not match manifest')
    expect(documentIndexErrors).toContain('contributor material leaked from "AGENTS.md"')
    await writeFile(documentIndexPath, originalDocumentIndex)

    await mkdir(join(dist, 'abcd1234efgh5678'))
    expect(checkDocsBuild(dist).join('\n')).toContain('collides with the 16-char showcase pattern')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('reports missing build directory, sitemap, docs folder and invalid search index cleanly', async () => {
  expect(checkDocsBuild('/tmp/definitely-missing-sruja-docs-dir')).toEqual([
    'Build directory does not exist: /tmp/definitely-missing-sruja-docs-dir',
  ])
  const empty = await mkdtemp(join(tmpdir(), 'sruja-docs-empty-'))
  try {
    const errors = checkDocsBuild(empty).join('\n')
    expect(errors).toContain('Missing sitemap.xml')
    expect(errors).toContain('Missing docs/ directory')
    expect(errors).toContain('Missing docs/document-index.json')

    await mkdir(join(empty, 'docs'), { recursive: true })
    await writeFile(join(empty, 'docs/search-index.json'), '{bad json')
    expect(checkDocsBuild(empty).join('\n')).toContain('Invalid JSON in docs/search-index.json')

    await writeFile(join(empty, 'docs/search-index.json'), '[]')
    expect(checkDocsBuild(empty).join('\n')).toContain('must be a non-empty array')

    await writeFile(join(empty, 'docs/search-index.json'), JSON.stringify([{ url: 'https://bad.invalid' }]))
    expect(checkDocsBuild(empty).join('\n')).toContain('invalid URL')

    const cliFail = await promisify(execFile)(process.execPath, ['scripts/check-docs-links.mjs', empty]).catch((err) => err)
    expect(cliFail.code).toBe(1)
    expect(cliFail.stderr).toContain('Docs link check failed')
  } finally {
    await rm(empty, { recursive: true, force: true })
  }
})
