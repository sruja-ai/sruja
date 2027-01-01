import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { architectureCheck } from './architectureCheck.ts'

let cwd: string
const git = (...args: string[]) => execFileSync('git', args, { cwd })
const write = (path: string, data: unknown) => writeFileSync(join(cwd, path), JSON.stringify(data))
const commit = () => {
  git('add', '-A')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'test')
}
const drawing = (name: string) => ({ version: 1, nodes: [{ id: 'api', type: 'service', name, props: {} }], edges: [] })
const bundle = (name: string) => ({ diagrams: [{ name: 'Orders', model: drawing(name) }, { name: 'Other', model: drawing('Other') }] })

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'architecture-'))
  git('init', '-q')
})
afterEach(() => rmSync(cwd, { recursive: true, force: true }))

async function check(base = 'HEAD~1') {
  const out: string[] = []
  const errors: string[] = []
  const status = await architectureCheck([base], { out: line => out.push(line), err: line => errors.push(line) }, cwd)
  return { status, summary: out.join('\n'), log: errors.join('\n') }
}

it('compares committed drawings and bundles, skips metadata and continues past damaged files', async () => {
  write('api.json', drawing('Old'))
  write('bundle.json', bundle('Old'))
  write('broken.json', bundle('Old'))
  write('package.json', { version: 1 })
  commit()
  write('api.json', drawing('New'))
  write('bundle.json', bundle('Changed'))
  write('broken.json', { diagrams: [bundle('Old').diagrams[0], { name: 'Broken', model: { nodes: [null] } }] })
  write('package.json', { version: 2 })
  commit()
  write('api.json', drawing('Uncommitted'))
  const result = await check()
  expect(result.status).toBe(1)
  expect(result.summary).not.toContain('Source changes')
  expect(result.summary).toContain('Old → New')
  expect(result.summary).toContain('"Orders": Old → Changed')
  expect(result.summary).toContain('package.json` holds no diagram this version can read; skipped')
  expect(result.summary).toContain('broken.json` held a diagram on the base branch but no longer reads as one')
  expect(result.log).toContain('broken.json')
  expect(result.log).toContain('1 changed file(s)')
})

it('keeps a repaired base distinct from unrelated JSON and escapes Markdown', async () => {
  const path = '-new`\nfile.json'
  writeFileSync(join(cwd, path), '{')
  write('api.json', drawing('Before'))
  commit()
  write(path, drawing('Repaired'))
  write('api.json', drawing('After````'))
  commit()
  const result = await check()
  expect(result.status).toBe(0)
  expect(result.summary).toContain('``-new`\\nfile.json`` has a diagram now')
  expect(result.summary).toContain('\n`````\n  Before → After````\n`````')
})

it('reports a missing base as an operational failure', async () => {
  const result = await check(cwd + '/missing')
  expect(result.status).toBe(2)
  expect(result.summary).toContain('Error:')
  expect(result.summary + result.log).not.toContain(cwd)
})

it('quotes workflow commands in diagnostics and handles long Markdown delimiters', async () => {
  const path = 'first\n::error::fake command.json'
  write(path, drawing('Before'))
  write('long.json', drawing('Before'))
  commit()
  writeFileSync(join(cwd, path), '{')
  write('long.json', drawing('`'.repeat(90_000)))
  commit()
  const result = await check()
  expect(result.log).toContain('fake command')
  expect(result.log + result.summary).not.toContain('::error::')
  expect(result.summary).toContain('\n' + '`'.repeat(90_001) + '\n')
})

async function linkedCheck(root = '.') {
  const out: string[] = []
  const errors: string[] = []
  const status = await architectureCheck(['HEAD~1', '--project', root, 'system.json'], {
    out: line => out.push(line), err: line => errors.push(line),
  }, cwd)
  return { status, summary: out.join('\n'), log: errors.join('\n') }
}

const overview = { ...drawing('System'), documentId: 'system', projectLinks: [
  { diagram: 'root', block: 'api', document: './service.json', documentId: 'service', diagramId: 'root' },
] }
const service = { ...drawing('Service'), documentId: 'service' }

it('flags an unchanged overview pointing to a moved file even when restored locally', async () => {
  write('system.json', overview)
  write('service.json', service)
  commit()
  git('mv', 'service.json', 'other.json')
  commit()
  write('service.json', service)
  expect((await check()).status).toBe(0)
  const result = await linkedCheck()
  expect(result.status).toBe(1)
  expect(result.summary).toContain('Base project: valid')
  expect(result.summary).toContain('HEAD project: invalid')
  expect(result.log).toMatch(/system.json#root\/api.*service.json/)
})

it('allows repairing an old identity mismatch and checks each commit independently', async () => {
  write('system.json', overview)
  write('service.json', { ...service, documentId: 'other' })
  commit()
  write('service.json', service)
  commit()
  write('system.json', {})
  const result = await linkedCheck()
  expect(result.status).toBe(0)
  expect(result.summary).toContain('Base project: invalid')
  expect(result.summary).toContain('HEAD project: valid')
})

it('confines links to the selected subdirectory in both trees', async () => {
  mkdirSync(join(cwd, 'diagrams'))
  write('diagrams/system.json', overview)
  write('diagrams/service.json', service)
  write('service.json', service)
  commit()
  write('diagrams/system.json', { ...overview, projectLinks: [{ ...overview.projectLinks[0], document: '../service.json' }] })
  commit()
  const result = await linkedCheck('diagrams')
  expect(result.status).toBe(1)
  expect(result.summary).toContain('Base project: valid')
  expect(result.log).toContain('escapes the project root')
  expect((await linkedCheck('../outside')).status).toBe(2)
})

it('refuses a committed symlink even if it resolves to the intended drawing', async () => {
  write('system.json', overview)
  write('service.json', service)
  commit()
  git('mv', 'service.json', 'other.json')
  symlinkSync('other.json', join(cwd, 'service.json'))
  commit()
  const result = await linkedCheck()
  expect(result.status).toBe(1)
  expect(result.log).toContain('expected a committed regular file')
})

const cited = (tool: string) => ({ origin: 'inferred', tool, confirmedBy: 'Team' })

it('limits a no-match result to reviewed files', async () => {
  write('system.json', drawing('Orders'))
  commit()
  write('new.ts', 1)
  commit()
  const result = await check()
  expect(result.status).toBe(0)
  expect(result.summary).toContain('No changed paths matched in the files reviewed')
  expect(result.summary).toContain('Unmapped paths: 1.')
  expect(result.summary).not.toMatch(/nothing to compare|unavailable|Scan limit reached/)
})

it('keeps a failed Git inventory advisory without printing Git diagnostics', () => {
  write('system.json', drawing('Orders'))
  commit()
  write('new.ts', 1)
  commit()
  // Fail only the source inventory. Base resolution and diagram comparison use real Git.
  writeFileSync(join(cwd, 'git'), `#!/bin/sh
if [ "$1" = ls-tree ] || { [ "$1" = -c ] && [ "$3" = ls-tree ]; }; then
  echo "::error::private $PWD ##[warning]" >&2
  exit 1
fi
PATH="$ORIGINAL_PATH" exec git "$@"
`, { mode: 0o755 })
  const cli = fileURLToPath(new URL('./main.ts', import.meta.url))
  const result = spawnSync(process.execPath, [cli, 'architecture-check', 'HEAD~1'], {
    cwd, encoding: 'utf8', env: { ...process.env, ORIGINAL_PATH: process.env.PATH, PATH: cwd + ':' + process.env.PATH },
  })
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toContain('## Source changes (advisory)')
  expect(result.stdout).toContain('Source review unavailable')
  expect(result.stdout).toContain('Git')
  expect(result.stdout).toContain('retry')
  expect(result.stdout + result.stderr).not.toMatch(/private|::error::|##\[|nothing to compare|No changed paths matched/)
  expect(result.stdout + result.stderr).not.toContain(cwd)
})

it('reports committed citations, distinguishing replaced base lines from shifted lines', async () => {
  const path = 'deploy site.yml'
  const source = (text: string) => writeFileSync(join(cwd, path), text)
  source('first\nsecond\nthird\n')
  write('system.json', {
    version: 1, about: { owner: 'Operations' },
    nodes: [
      { ...drawing('Orders').nodes[0], props: { instances: 3 }, evidence: { instances: cited('./deploy site.yml:2') } },
      { id: 'db', type: 'database', name: 'Store', props: {} },
    ],
    edges: [{ id: 'sql', from: 'api', to: 'db', props: { retries: 0 }, evidence: { retries: cited('deploy site.yml:3') } }],
  })
  commit()
  source('inserted\nfirst\nreplaced\nthird\n')
  commit()
  write('system.json', drawing('Local'))
  const result = await check()
  expect(result.status).toBe(0)
  expect(result.summary).toContain('1 changed path matched in the files reviewed')
  expect(result.summary).toContain('Orders [api] (owner: Operations) instances=3 may be out of date (changed deploy site.yml:2, cited line edited directly)')
  expect(result.summary).toContain('Orders → Store [sql] (owner: unknown) retries=0 may be out of date (changed deploy site.yml:3)')
  expect(result.summary).not.toContain('nothing to compare')
  expect(git('status', '--porcelain').toString()).toBe(' M system.json\n')
})

it('matches both rename paths, deletions and exact directory boundaries in named drawings', async () => {
  mkdirSync(join(cwd, '.sruja'))
  mkdirSync(join(cwd, 'src'))
  write('bundle.json', bundle('Orders API'))
  const target = { diagram: 'bundle.json', name: 'Orders', block: 'api' }
  write('.sruja/paths.json', [
    { ...target, prefix: 'src/' }, { ...target, prefix: 'new.ts' },
    { ...target, prefix: 'src', block: 'missing' }, { ...target, prefix: '../outside' },
  ])
  write('src/old.ts', 1)
  write('src/deleted.ts', 2)
  commit()
  git('mv', 'src/old.ts', 'new.ts')
  git('rm', '-q', 'src/deleted.ts')
  write('src2.ts', 3)
  commit()
  const result = await check()
  expect(result.status).toBe(0)
  expect(result.summary).toContain('bundle.json [Orders] — Orders API [api] (owner: unknown)')
  expect(result.summary).toContain('renamed src/old.ts')
  expect(result.summary).toContain('renamed new.ts')
  expect(result.summary).toContain('deleted src/deleted.ts')
  expect(result.summary).not.toMatch(/Other|src2/)
  expect(result.summary).toContain('Unmapped paths: 1. Stale IDs: 1. Invalid mappings: 1.')
})

it('skips unsafe and non-path tools, ignores linked drawings and quotes workflow commands', async () => {
  const tools = ['../config.json', '/config.json', 'C:\\config.json', 'https://example.org/config.json', 'outline import', 'config.json:0', 'config.json']
  write('system.json', {
    version: 1, edges: [],
    nodes: tools.map((tool, i) => ({ ...drawing('::error::fake\n```').nodes[0], id: 'n' + i, evidence: { '': cited(tool) } })),
  })
  symlinkSync('system.json', join(cwd, 'link.json'))
  write('config.json', { value: 1 })
  commit()
  git('rm', '-q', 'config.json')
  commit()
  const result = await check()
  expect(result.status).toBe(0)
  expect(result.summary).toContain('Skipped non-path citations: 6. Unmapped paths: 0.')
  expect(result.summary).toContain('[n6] (owner: unknown) may be out of date (deleted config.json)')
  expect(result.summary).not.toMatch(/::error::|link.json/)
})

it('keeps incomplete scans and malformed mappings advisory', async () => {
  mkdirSync(join(cwd, '.sruja'))
  write('.sruja/paths.json', {})
  writeFileSync(join(cwd, 'large.json'), ' '.repeat(5 * 1024 * 1024 + 1))
  commit()
  write('new.ts', 0)
  commit()
  const result = await check()
  expect(result.status).toBe(0)
  expect(result.summary).toContain('No changed paths matched in the files reviewed')
  expect(result.summary).not.toMatch(/nothing to compare|Scan complete|unavailable/)
  expect(result.summary).toContain('Invalid mappings: 1.')
  expect(result.summary).toContain('Scan limit reached. Skipped 1 JSON files.')
})

it('keeps matches and the skipped count together when the byte budget runs out', async () => {
  write('api.json', {
    ...drawing('Orders'), nodes: [{ ...drawing('Orders').nodes[0], evidence: { type: cited('api.ts') } }],
  })
  // Four 4 MiB files plus the drawing fit in the 20 MiB scan budget.
  const metadata = '{}'.padEnd(4 * 1024 * 1024)
  for (let i = 0; i < 6; i++) writeFileSync(join(cwd, `metadata-${i}.json`), metadata)
  commit()
  write('api.ts', 1)
  commit()
  const result = await check()
  expect(result.status).toBe(0)
  expect(result.summary).toContain('1 changed path matched in the files reviewed')
  expect(result.summary).toContain('Scan limit reached. Skipped 2 JSON files.')
  expect(result.summary).not.toMatch(/nothing to compare|Scan complete|unavailable/)
})

it('limits advisory drawings to the selected project but matches repository-relative sources', async () => {
  mkdirSync(join(cwd, 'diagrams'))
  const model = (name: string) => ({
    ...drawing(name), documentId: 'system', nodes: [{ ...drawing(name).nodes[0], evidence: { type: cited('Dockerfile') } }],
  })
  write('diagrams/system.json', model('Inside'))
  write('other.json', model('Outside'))
  write('Dockerfile', 1)
  commit()
  write('Dockerfile', 2)
  commit()
  const result = await linkedCheck('diagrams')
  expect(result.status, result.log).toBe(0)
  expect(result.summary).toContain('selected project')
  expect(result.summary).toMatch(/Inside .*type=.*service.*may be out of date/)
  expect(result.summary).not.toContain('Outside')
})

it('bounds output while counting paths beyond the displayed matches', async () => {
  mkdirSync(join(cwd, '.sruja'))
  mkdirSync(join(cwd, 'src'))
  write('api.json', drawing('Orders'))
  write('.sruja/paths.json', [{ diagram: 'api.json', block: 'api', prefix: 'src' }])
  commit()
  for (let i = 0; i < 102; i++) write(`src/${i}.ts`, i)
  commit()
  const result = await check()
  expect(result.status).toBe(0)
  expect(result.summary.match(/may be out of date/g)).toHaveLength(100)
  expect(result.summary).toContain('102 changed paths matched in the files reviewed')
  expect(result.summary).toContain('2 additional matches omitted.')
  expect(result.summary).toContain('Unmapped paths: 0.')
})
