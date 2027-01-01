import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { RELEASE_DIR, bundleName, clearViteEnv, headCommit, packageStandalone, sha256, writeEditorList } from './package-standalone.mjs'

const run = promisify(execFile)
const ROOT = fileURLToPath(new URL('..', import.meta.url))

const NOTICE_SAMPLE = '# Sruja editor, standalone bundle {{VERSION}}\n\nBuilt from commit {{COMMIT}}. Serve the files; check the checksum first.\n'

/** A built bundle as a build would leave it: the page and its assets. */
async function builtBundle() {
  const bundle = await mkdtemp(join(tmpdir(), 'sruja-standalone-built-'))
  await writeFile(join(bundle, 'index.html'), '<!doctype html><title>sruja-app</title>')
  await mkdir(join(bundle, 'assets'), { recursive: true })
  await writeFile(join(bundle, 'assets', 'app.js'), 'console.log("built")\n')
  return bundle
}

/** A checkout-shaped folder: only what packaging reads or writes. */
async function checkout() {
  const root = await mkdtemp(join(tmpdir(), 'sruja-standalone-test-'))
  const notice = join(root, 'notice.md')
  await writeFile(notice, NOTICE_SAMPLE)
  return { root, notice, release: join(root, RELEASE_DIR) }
}

const unpack = async (tarball, into) => {
  await mkdir(into, { recursive: true })
  await run('tar', ['-xzf', tarball, '-C', into])
  return into
}

it('names the archive after the version it packages', () => {
  expect(bundleName('3.4.5')).toBe('sruja-standalone-3.4.5.tar.gz')
})

it('packages the bundle with its notice and a checksum that matches the archive', async () => {
  const [bundle, where] = [await builtBundle(), await checkout()]
  try {
    const made = await packageStandalone({ build: false, bundleSource: bundle, root: where.root, noticePath: where.notice, version: '3.4.5', commit: 'abc1234' })
    expect(made.version).toBe('3.4.5')
    expect(made.commit).toBe('abc1234')
    expect(made.tarball).toBe(join(where.release, 'sruja-standalone-3.4.5.tar.gz'))
    expect(made.digest).toBe(await sha256(made.tarball))
    expect(await readFile(made.sums, 'utf8')).toBe(`${made.digest}  sruja-standalone-3.4.5.tar.gz\n`)

    const unpacked = await unpack(made.tarball, join(where.root, 'unpacked'))
    expect(await readFile(join(unpacked, 'index.html'), 'utf8')).toContain('sruja-app')
    expect(await readFile(join(unpacked, 'assets', 'app.js'), 'utf8')).toContain('console.log(')
    const notice = await readFile(join(unpacked, 'STANDALONE.md'), 'utf8')
    expect(notice).toContain('standalone bundle 3.4.5')
    expect(notice).toContain('Built from commit abc1234')
  } finally {
    await rm(bundle, { recursive: true, force: true })
    await rm(where.root, { recursive: true, force: true })
  }
})

it('leaves out what names sruja.ai as the address of the site', async () => {
  const [bundle, where] = [await builtBundle(), await checkout()]
  try {
    await cp(join(ROOT, 'public'), bundle, { recursive: true })
    await cp(join(ROOT, 'index.html'), join(bundle, 'index.html'))
    const made = await packageStandalone({ build: false, bundleSource: bundle, root: where.root, noticePath: where.notice, version: '3.4.5', commit: 'abc1234' })
    const unpacked = await unpack(made.tarball, join(where.root, 'unpacked'))

    const page = await readFile(join(unpacked, 'index.html'), 'utf8')
    // The checklist opens only on click. Hosted metadata, scripts and resource URLs must still be absent.
    const checklist = '<a href="https://sruja.ai/system-design-review-checklist/" target="_blank" rel="noreferrer">'
    expect(page.replaceAll(checklist, '')).not.toContain('sruja.ai')
    expect(page).toContain('<noscript>')
    expect(page).toContain('name="twitter:description"')
    // The measurement blocks went, and nothing around them went with them.
    expect(page).toContain('<title>')
    expect(page).toContain('<style>')
    expect(page).toContain('__srujaStartupFailed')
    expect(/umami/i.test(page)).toBe(false)
    const names = await readdir(unpacked)
    expect(names).toContain('favicon.svg')
    expect(names.filter((name) => ['robots.txt', 'sitemap.xml', '.well-known', 'slack', 'openrouter'].includes(name))).toEqual([])
  } finally {
    await rm(bundle, { recursive: true, force: true })
    await rm(where.root, { recursive: true, force: true })
  }
})

it('refuses to replace an existing archive of the same version without --force', async () => {
  const [bundle, where] = [await builtBundle(), await checkout()]
  try {
    const options = { build: false, bundleSource: bundle, root: where.root, noticePath: where.notice, version: '0.0.1' }
    const first = await packageStandalone(options)
    await expect(packageStandalone(options)).rejects.toThrow(/already exists; pass --force/)
    const again = await packageStandalone({ ...options, force: true })
    expect(again.tarball).toBe(first.tarball)
    // An archive is not byte-for-byte the same twice over (tar keeps timestamps), so what
    // matters is that the checksum file names the archive that now stands beside it.
    expect(again.digest).toBe(await sha256(again.tarball))
    expect(await readFile(again.sums, 'utf8')).toBe(`${again.digest}  sruja-standalone-0.0.1.tar.gz\n`)
  } finally {
    await rm(bundle, { recursive: true, force: true })
    await rm(where.root, { recursive: true, force: true })
  }
})

it('digests a file the way sha256 prints it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sruja-standalone-test-'))
  try {
    const file = join(dir, 'one.txt')
    await writeFile(file, 'known bytes')
    expect(await sha256(file)).toBe(createHash('sha256').update('known bytes').digest('hex'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

/** The packaging left no staging folder behind: the release holds only its own artifacts. */
it('leaves the release folder with the archive and its checksum only', async () => {
  const [bundle, where] = [await builtBundle(), await checkout()]
  try {
    const made = await packageStandalone({ build: false, bundleSource: bundle, root: where.root, noticePath: where.notice, version: '0.0.2' })
    const kept = (await readdir(where.release)).sort()
    expect(kept).toEqual(['SHA256SUMS.txt', 'sruja-standalone-0.0.2.tar.gz'])
    expect(made.sums).toBe(join(where.release, 'SHA256SUMS.txt'))
  } finally {
    await rm(bundle, { recursive: true, force: true })
    await rm(where.root, { recursive: true, force: true })
  }
})

it('clears every Vite setting from the build environment, and nothing else', () => {
  const env = { VITE_SHARE_SERVICE: 'https://share', VITE_GOOGLE_CLIENT_ID: 'id', VITE_SMOKE_CRASH: '1', HOME: '/home/someone' }
  expect(clearViteEnv(env)).toEqual(['VITE_SHARE_SERVICE', 'VITE_GOOGLE_CLIENT_ID', 'VITE_SMOKE_CRASH'])
  expect(env).toEqual({ HOME: '/home/someone' })
})

it('lists the built files for the local link to serve, sorted and without what only a static host or an administrator reads', async () => {
  const bundle = await builtBundle()
  try {
    await writeFile(join(bundle, 'STANDALONE.md'), '# notice')
    await writeFile(join(bundle, '.nojekyll'), '')
    await writeFile(join(bundle, '404.html'), '<title>404</title>')
    await mkdir(join(bundle, 'assets', 'deep'), { recursive: true })
    await writeFile(join(bundle, 'assets', 'deep', 'pack.js'), '')
    await writeFile(join(bundle, 'files.json'), 'stale list')

    expect(await writeEditorList(bundle)).toEqual(['404.html', 'assets/app.js', 'assets/deep/pack.js', 'index.html'])
    expect(JSON.parse(await readFile(join(bundle, 'files.json'), 'utf8'))).toEqual({ files: ['404.html', 'assets/app.js', 'assets/deep/pack.js', 'index.html'] })
  } finally {
    await rm(bundle, { recursive: true, force: true })
  }
})

it('describes the archive just packaged, so moving the pair always verifies', async () => {
  const [bundle, where] = [await builtBundle(), await checkout()]
  try {
    const options = { build: false, bundleSource: bundle, root: where.root, noticePath: where.notice, commit: 'abc1234' }
    await packageStandalone({ ...options, version: '0.0.1' })
    const newer = await packageStandalone({ ...options, version: '0.0.2' })
    // The archive and the checksum file travel together: the file names the archive beside it,
    // with its real digest, and no older line that a two-file move would leave unverifiable.
    const lines = (await readFile(newer.sums, 'utf8')).trim().split('\n')
    expect(lines).toHaveLength(1)
    const [digest, file] = lines[0].split(/\s+/)
    expect(file).toBe('sruja-standalone-0.0.2.tar.gz')
    expect(await sha256(join(where.release, file))).toBe(digest)
  } finally {
    await rm(bundle, { recursive: true, force: true })
    await rm(where.root, { recursive: true, force: true })
  }
})

it('names the release tag, and marks a changed checkout', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sruja-standalone-git-'))
  try {
    const git = (...args) => run('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { cwd: root, env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' } })
    await git('init', '-q')
    await writeFile(join(root, 'one.txt'), 'one\n')
    await git('add', '.')
    await git('commit', '-q', '-m', 'one')
    await git('tag', 'sruja-v0.0.1')
    // Lightweight tags count, and a changed tree is marked.
    expect(await headCommit(root)).toBe('sruja-v0.0.1')
    await writeFile(join(root, 'one.txt'), 'changed\n')
    expect(await headCommit(root)).toBe('sruja-v0.0.1-dirty')
    await git('commit', '-q', '-am', 'two')
    expect(await headCommit(root)).toMatch(/^sruja-v0\.0\.1-1-g[0-9a-f]+$/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('leaves no archive behind when the checksum cannot be written', async () => {
  const [bundle, where] = [await builtBundle(), await checkout()]
  try {
    await mkdir(join(where.release, 'SHA256SUMS.txt'), { recursive: true })
    await expect(packageStandalone({ build: false, bundleSource: bundle, root: where.root, noticePath: where.notice, version: '0.0.3' })).rejects.toThrow()
    expect(await readdir(where.release)).toEqual(['SHA256SUMS.txt'])
  } finally {
    await rm(bundle, { recursive: true, force: true })
    await rm(where.root, { recursive: true, force: true })
  }
})
