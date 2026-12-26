import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  expect((await check('missing')).status).toBe(2)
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
  expect(result.log).not.toContain('::error::')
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
