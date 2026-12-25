import { InputError } from './readInput.ts'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { projectResolver } from '../../src/io/projectLinks.ts'
import { nodeRegistry } from './packs.ts'
import { runCli } from './run.ts'

const link = { diagram: 'root', block: 'api', document: './b.json', documentId: 'b', diagramId: 'root' }
const drawing = (documentId: string, projectLinks: unknown[] = []) => ({
  version: 1, documentId, projectLinks, edges: [],
  nodes: [{ id: 'api', name: 'Same name', type: 'service', props: {} }],
})

async function check(root: string, entry = 'a.json') {
  const lines: string[] = []
  const record = (line: string) => lines.push(line)
  const status = await runCli(['project-check', root, entry], { out: record, err: record })
  return { status, text: lines.join('\n') }
}

it('reads the selected document only on demand and caches within one workspace', async () => {
  const reads: string[] = []
  const project = projectResolver(async path => {
    reads.push(path)
    return path === 'a.json' ? drawing('a', [link]) : drawing('b')
  }, nodeRegistry())
  const source = await project.open('a.json')
  expect(reads).toEqual(['a.json'])
  const target = await project.follow(source, link)
  expect(target.diagram.model.nodes[0]?.id).toBe('api')
  await project.follow(source, { ...link, document: 'child/../b.json' })
  expect(reads).toEqual(['a.json', 'b.json'])
  await expect(project.follow(source, { ...link, documentId: 'wrong' })).rejects.toThrow(/expected.*wrong/)
  await expect(project.follow(source, { ...link, diagramId: 'missing' })).rejects.toThrow(/missing/)
})

it('rejects unsafe paths before consulting storage', async () => {
  const project = projectResolver(async () => { throw new Error('storage reached') }, nodeRegistry())
  for (const path of ['../a.json', '/a.json', 'C:/a.json', 'file:///a.json', 'https://x/a.json', 'a\\b.json', 'a.json/..']) {
    await expect(project.open(path)).rejects.toThrow(/path|root/)
  }
})

it('checks the standalone to bundle example', async () => {
  const result = await check('examples/project-links', 'system.json')
  expect(result.status, result.text).toBe(0)
  expect(result.text).toContain('services/payments.json#payments-overview/ledger → ../ledger.json#root')
  expect(result.text).toContain('services/orders.json#root/ledger → ../ledger.json#root')
})

it('allows a cycle, then detects a replacement and an escaping symlink without guessing by name', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'project-links-'))
  try {
    await writeFile(join(dir, 'a.json'), JSON.stringify(drawing('a', [link])))
    const child = join(dir, 'b.json')
    await writeFile(child, JSON.stringify(drawing('b', [{ ...link, document: './a.json', documentId: 'a' }])))
    const cycle = await check(dir)
    expect(cycle.status, cycle.text).toBe(0)
    expect(cycle.text).toContain('cycle')
    await writeFile(child, JSON.stringify(drawing('replacement')))
    const mismatch = await check(dir)
    expect(mismatch.status).toBe(1)
    expect(mismatch.text).toMatch(/a.json.*api.*b.json.*expected.*b/)
    await rm(child)
    await symlink(join(dir, '..', 'outside.json'), child)
    expect((await check(dir)).text).toContain('symbolic link')
    await rm(child)
    expect((await check(dir)).status).toBe(1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('rejects duplicate identities, conflicting links and unknown source blocks', async () => {
  const project = projectResolver(async path => {
    if (path === 'conflict.json') return drawing('conflict', [link, link])
    if (path === 'bad.json') return drawing('bad', [{ ...link, block: 'unknown' }])
    return drawing('same')
  }, nodeRegistry())
  await project.open('a.json')
  await expect(project.open('copy.json')).rejects.toThrow(/duplicate documentId/)
  await expect(project.open('conflict.json')).rejects.toThrow(/already has a primary link/)
  await expect(project.open('bad.json')).rejects.toThrow(/unknown source/)
})

it('resolves a parent path within the project and retries when a file becomes available', async () => {
  const relative = { ...link, document: '../b.json' }
  let available = false
  const project = projectResolver(async path => {
    if (path === 'services/a.json') return drawing('a', [relative])
    if (path === 'b.json' && available) return drawing('b')
    throw new Error('missing file')
  }, nodeRegistry())
  const source = await project.open('services/a.json')
  await expect(project.follow(source, relative)).rejects.toThrow(/missing file/)
  available = true
  expect((await project.follow(source, relative)).target.path).toBe('b.json')
})

it('checks links on other bundle members and rejects a symlinked parent outside the project', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'project-bundle-'))
  const outside = await mkdtemp(join(tmpdir(), 'project-outside-'))
  try {
    await writeFile(join(dir, 'a.json'), JSON.stringify(drawing('a', [link])))
    await writeFile(join(outside, 'private.json'), JSON.stringify(drawing('private')))
    await symlink(outside, join(dir, 'escape'), 'dir')
    const bundle = {
      version: 2, documentId: 'b',
      diagrams: ['root', 'sibling'].map(id => ({ id, name: id, model: drawing(id) })),
      projectLinks: [{ ...link, diagram: 'sibling', document: 'escape/private.json', documentId: 'private' }],
    }
    await writeFile(join(dir, 'b.json'), JSON.stringify(bundle))
    const result = await check(dir)
    expect(result.status, result.text).toBe(1)
    expect(result.text).toContain('sibling/api')
    expect(result.text).toContain('outside')
  } finally {
    await rm(outside, { recursive: true, force: true })
    await rm(dir, { recursive: true, force: true })
  }
})

it('counts failed files once and stops before reading past the project byte limit', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'project-budget-'))
  try {
    const large = Buffer.alloc(5 * 1024 * 1024, 32)
    const writeEntry = async (paths: string[]) => {
      const links = paths.map((document, i) => ({ ...link, document, block: String(i) }))
      const nodes = links.map(({ block }) => ({ id: block, name: block, type: 'service', props: {} }))
      await writeFile(join(dir, 'a.json'), JSON.stringify({ ...drawing('a', links), nodes }))
    }
    const paths = ['1.json', '2.json', '3.json', '4.json', '5.json']
    for (const path of paths) await writeFile(join(dir, path), large)
    await writeEntry(paths.map(() => '1.json'))
    const repeated = await check(dir)
    expect(repeated.status).toBe(1)
    expect(repeated.text).not.toContain('project exceeds')
    await writeEntry([...paths, 'never.json'])
    const exhausted = await check(dir)
    expect(exhausted.status).toBe(2)
    expect(exhausted.text).toContain('project exceeds')
    expect(exhausted.text).not.toContain('never.json')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it.each(['entry', 'target'])('propagates a Git execution failure reading the %s', async where => {
  const { checkCommittedProject } = await import('./projectCheck.ts')
  const bytes = Buffer.from(JSON.stringify(drawing('a', [link])))
  const git = (...args: string[]) => {
    if (where === 'entry' || args.includes('b.json')) throw Error('Git unavailable')
    if (args.includes('ls-tree')) return Buffer.from('100644 blob abc\ta.json\0')
    return args.includes('-s') ? Buffer.from(String(bytes.length)) : bytes
  }
  await expect(checkCommittedProject('.', 'a.json', 'abc', { out() {}, err() {} }, git)).rejects.not.toBeInstanceOf(InputError)
})
