import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { architectureCheck } from './architectureCheck.ts'
import { nodeRegistry } from './packs.ts'
import { MAX_FILE_BYTES, revisionOf } from './readInput.ts'
import { reviewsForDiff } from './review.ts'
import { sourceAdvisory } from './sourceAdvisory.ts'
import { sourceInventory } from './sourceInventory.ts'

let cwd: string
const git = (input: string, ...args: string[]) => execFileSync('git', args, { cwd, input, maxBuffer: 64 * 1024 * 1024 }).toString()

/** Stages files directly in the index, so large trees need no files on disk. */
function stage(files: Record<string, unknown>, mode = '100644') {
  for (const [path, data] of Object.entries(files)) {
    const id = git(JSON.stringify(data), 'hash-object', '-w', '--stdin').trim()
    // Paths go through stdin because Git on macOS rewrites decomposed accents in arguments.
    git(`${mode} ${id}\t${path}\n`, 'update-index', '--add', '--index-info')
  }
}

function stageMany(count: number, pathOf: (index: number) => string) {
  const id = git('{}', 'hash-object', '-w', '--stdin').trim()
  git(Array.from({ length: count }, (_, i) => `100644 ${id}\t${pathOf(i)}\n`).join(''), 'update-index', '--add', '--index-info')
}

const commit = () => git('', '-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'test')

const drawing = (name: string, tools: string[] = []) => ({
  version: 1, documentId: 'system', edges: [],
  nodes: [
    { id: 'api', type: 'service', name, props: {} },
    ...tools.map((tool, i) => ({
      id: 'cited' + i, type: 'service', name: 'Cited', props: {}, evidence: { type: { origin: 'inferred', tool, confirmedBy: 'Team' } },
    })),
  ],
})
const mapped = (diagram: string) => [{ diagram, block: 'api', prefix: 'src/orders' }]

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'inventory-'))
  git('', 'init', '-q')
})
afterEach(() => rmSync(cwd, { recursive: true, force: true }))

async function check(root?: string, directory = cwd) {
  const out: string[] = []
  const args = root ? ['HEAD~1', '--project', root, 'system.json'] : ['HEAD~1']
  const status = await architectureCheck(args, { out: line => out.push(line), err: line => out.push(line) }, directory)
  return { status, summary: out.join('\n') }
}

/** Runs the advisory on real Git output, parsing only system.json so the 256 allowed reads stay quick. */
async function advise(root?: string) {
  const limitedGit = (...args: string[]) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_FILE_BYTES })
  const reads: string[] = []
  const { lines } = await sourceAdvisory(limitedGit, git('', 'rev-parse', 'HEAD~1').trim(), git('', 'rev-parse', 'HEAD').trim(), async (_mode, id, path) => {
    reads.push(path)
    if (!path.endsWith('system.json')) return
    const bytes = limitedGit('cat-file', 'blob', id)
    return reviewsForDiff({ path, bytes, revision: revisionOf(bytes) }, nodeRegistry())
  }, root)
  return { reads, summary: lines.join('\n') }
}

const longName = 'x'.repeat(200)

it('matches mapped and cited sources when the full tree listing exceeds the buffer', async () => {
  stage({
    'architecture/system.json': drawing('Orders API', ['Dockerfile', 'Makefile', 'src', 'outline import']),
    '.sruja/paths.json': mapped('architecture/system.json'),
    'src/orders/handler.ts': 1, 'src/orders/old.ts': 'renamed', 'src/orders/gone.ts': 'deleted', Dockerfile: 1, Makefile: 1,
  })
  stageMany(22_000, i => `vendor/${longName}/${i}.txt`)
  commit()
  stage({ 'src/orders/handler.ts': 2, 'src/orders/new.ts': 'renamed', Dockerfile: 2 })
  git('', 'update-index', '--force-remove', 'src/orders/old.ts', 'src/orders/gone.ts')
  commit()
  expect(git('', 'ls-tree', '-rlz', '--full-tree', 'HEAD').length).toBeGreaterThan(MAX_FILE_BYTES)

  for (const root of [undefined, 'architecture']) {
    const { status, summary } = await check(root)
    expect(status, summary).toBe(0)
    const subject = 'architecture/system.json — Orders API [api] (owner: unknown) may be out of date'
    expect(summary).toContain(`${subject} (changed src/orders/handler.ts)`)
    expect(summary).toContain(`${subject} (renamed src/orders/old.ts)`)
    expect(summary).toContain(`${subject} (renamed src/orders/new.ts)`)
    expect(summary).toContain(`${subject} (deleted src/orders/gone.ts)`)
    expect(summary).toMatch(/\[cited0\] .*type=.*service.* may be out of date \(changed Dockerfile\)/)
    // Makefile is tracked. The src directory and the prose are not files.
    expect(summary).toContain('Skipped non-path citations: 2. Unmapped paths: 0. Stale IDs: 0. Invalid mappings: 0.')
    expect(summary).not.toContain('Scan limit reached')
  }
}, 60_000)

it('reads a mapped diagram before unrelated JSON and counts what it skipped', async () => {
  stage({
    'architecture/system.json': drawing('Orders API'),
    '.sruja/paths.json': mapped('architecture/system.json'), 'src/orders/handler.ts': 1,
  })
  stageMany(300, i => `architecture/a/${i}.json`)
  stage({ 'architecture/a/link.json': 'target' }, '120000')
  commit()
  stage({ 'src/orders/handler.ts': 2 })
  commit()
  for (const root of [undefined, 'architecture']) {
    const { reads, summary } = await advise(root)
    expect(reads).toHaveLength(256)
    expect(reads[0]).toBe('architecture/system.json')
    expect(summary).toContain('Orders API [api] (owner: unknown) may be out of date (changed src/orders/handler.ts)')
    expect(summary).toContain('Scan limit reached. Skipped 45 JSON files. To check a skipped diagram, map it in .sruja/paths.json')
    expect(summary).not.toContain('More were not listed')
  }
}, 60_000)

it('keeps mapped matches and says the count is incomplete when the JSON listing exceeds the buffer', async () => {
  stage({ 'system.json': drawing('Orders API'), '.sruja/paths.json': mapped('system.json'), 'src/orders/handler.ts': 1 })
  stageMany(20_000, i => `data/${longName}/${i}.json`)
  commit()
  stage({ 'src/orders/handler.ts': 2 })
  commit()
  const { summary } = await advise()
  expect(summary).toContain('Orders API [api] (owner: unknown) may be out of date (changed src/orders/handler.ts)')
  expect(summary).toMatch(/Scan limit reached\. Skipped \d{5} JSON files\. More were not listed\./)
}, 60_000)

it('finds decomposed accents and still reads small files after an oversized one', async () => {
  const path = 'cafe\u0301.json'
  stage({ [path]: drawing('Orders API'), 'a-large.json': ' '.repeat(MAX_FILE_BYTES), '.sruja/paths.json': mapped(path), 'src/orders/handler.ts': 1 })
  commit()
  stage({ 'src/orders/handler.ts': 2 })
  commit()
  const { summary } = await check()
  expect(summary).toContain('Orders API [api] (owner: unknown) may be out of date (changed src/orders/handler.ts)')
  expect(summary).toContain('Skipped 1 JSON files.')
}, 60_000)

it('treats the project directory literally and works from a subdirectory', async () => {
  stage({
    'team[1]*/system.json': drawing('Inside', ['src/api.ts']), 'team1x/system.json': drawing('Outside', ['src/api.ts']),
    'src/api.ts': 1,
  })
  commit()
  stage({ 'src/api.ts': 2 })
  commit()
  mkdirSync(join(cwd, 'src'))
  const { status, summary } = await check('team[1]*', join(cwd, 'src'))
  expect(status, summary).toBe(0)
  expect(summary).toContain('team[1]*/system.json — Cited [cited0]')
  expect(summary).not.toContain('team1x')
}, 60_000)

it('lists only the literal root when its name holds wildcards and a backslash', () => {
  const root = 'a\\*?[1]'
  stage({ [`${root}/system.json`]: 1, 'a*?[1]/system.json': 1, 'a\\other?[1]/system.json': 1, 'axy1/system.json': 1 })
  commit()
  const { candidates } = sourceInventory((...args) => execFileSync('git', args, { cwd }), 'HEAD', root)
  expect([...candidates.keys()]).toEqual([`${root}/system.json`])
})
