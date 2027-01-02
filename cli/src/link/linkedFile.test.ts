import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MAX_FILE_BYTES } from '../readInput.ts'
import { nodeRegistry } from '../packs.ts'
import { allowedRoots, projectRoot } from '../mcp/paths.ts'
import { linkedFileIn, readLinkedFile, saveLinkedFile } from './linkedFile.ts'

// The rename is the one step a crash or a full disk can take away: a test takes it away on purpose.
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>()
  // The real ones unless a test says otherwise: the steps of a save a crash, a full disk or a vanished file can take away.
  return { ...actual, rename: vi.fn(actual.rename), stat: vi.fn(actual.stat), open: vi.fn(actual.open) }
})

const DIAGRAM = {
  version: 1,
  nodes: [
    { id: 'svc', type: 'service', name: 'Orders', props: { instances: 1 } },
    { id: 'db', type: 'database', name: 'Orders DB', props: { replicas: 1, backups: true } },
  ],
  edges: [{ id: 'save', from: 'svc', to: 'db', props: { call: 'sync' } }],
}
const textOf = (diagram: unknown) => `${JSON.stringify(diagram, null, 2)}\n`
const registry = nodeRegistry()

describe('the one file the link may read and save', () => {
  let base: string
  let project: string
  let outside: string
  const FILE = 'architecture/orders.json'

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'sruja-link-file-'))
    project = join(base, 'project')
    outside = join(base, 'outside')
    await mkdir(join(project, 'architecture', 'nested'), { recursive: true })
    await mkdir(outside)
    await writeFile(join(project, FILE), textOf(DIAGRAM))
    await writeFile(join(outside, 'secret.json'), textOf({ ...DIAGRAM, nodes: [{ ...DIAGRAM.nodes[0], name: 'SECRET' }] }))
    // A file of the same name outside, so a swapped-in link that points there finds a file and not a missing one.
    await writeFile(join(outside, 'orders.json'), textOf({ ...DIAGRAM, nodes: [{ ...DIAGRAM.nodes[0], name: 'OUTSIDE' }, DIAGRAM.nodes[1]] }))
  })

  afterAll(async () => {
    await rm(base, { recursive: true, force: true })
  })

  /** Renames a folder with the real rename, whatever the test made the mocked one do. */
  async function renameFolder(from: string, to: string) {
    const { rename: realRename } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    await realRename(join(project, 'architecture', from), join(project, 'architecture', to))
  }

  /** The stray files a save could leave in the architecture folder: a temporary file starts with a dot. */
  async function temporaryFiles() {
    return (await readdir(join(project, 'architecture'))).filter((name) => name.startsWith('.'))
  }

  /** Opens a file of the project by the path a person would type from inside it. */
  async function open(name = FILE) {
    const roots = [await projectRoot(project)]
    return { roots, linked: await linkedFileIn(join(project, name), roots) }
  }

  it('opens a file inside the project grant, by its real path and the name it was given', async () => {
    const { linked } = await open()
    expect(linked.given).toBe(join(project, FILE))
    // The real path, which on macOS is not the temporary folder's own name for itself.
    expect(linked.real).toBe(await realpath(join(project, FILE)))
    expect(linked.name).toBe('orders.json')
    await expect(linkedFileIn(join(project, 'package.json'), [await projectRoot(project)])).rejects.toThrow('outside the directories')
    // A relative path means what it means for the agent's tools: under the granted folder, which for a project is its architecture folder.
    expect((await linkedFileIn('orders.json', [await projectRoot(project)])).real).toBe(linked.real)
    await expect(linkedFileIn(join(outside, 'secret.json'), [await projectRoot(project)])).rejects.toThrow('outside the directories')
  })

  it('reads the file with the revision of its bytes', async () => {
    const { roots, linked } = await open()
    const read = await readLinkedFile(linked, roots)
    expect(read.text).toBe(textOf(DIAGRAM))
    expect(read.revision).toMatch(/^sha256:[0-9a-f]{64}$/)
  })

  it('saves a readable diagram, and keeps the file out of the half-written state', async () => {
    const { roots, linked } = await open()
    await chmod(join(project, FILE), 0o600)
    const { revision } = await readLinkedFile(linked, roots)
    const next = { ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'cache', type: 'cache', name: 'Cache', props: { instances: 1 } }] }

    const saved = await saveLinkedFile(linked, roots, { text: textOf(next), revision }, registry)

    expect(saved).toEqual({ ok: true, revision: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) })
    expect((saved as { revision: string }).revision).not.toBe(revision)
    expect(await readFile(join(project, FILE), 'utf8')).toBe(textOf(next))
    expect(((await stat(join(project, FILE))).mode & 0o777).toString(8)).toBe('600')
    // No temporary file is left beside it.
    expect((await readdir(join(project, 'architecture'))).sort()).toEqual(['nested', 'orders.json'])
    await chmod(join(project, FILE), 0o644)
  })

  it('refuses to save over a file that changed on disk, and leaves both versions whole', async () => {
    const { roots, linked } = await open()
    const { revision } = await readLinkedFile(linked, roots)
    const onDisk = textOf({ ...DIAGRAM, nodes: [{ ...DIAGRAM.nodes[0], name: 'Changed elsewhere' }, DIAGRAM.nodes[1]] })
    await writeFile(join(project, FILE), onDisk)

    const saved = await saveLinkedFile(linked, roots, { text: textOf({ ...DIAGRAM, version: 1 }), revision }, registry)

    expect(saved).toMatchObject({ ok: false, problem: 'conflict' })
    expect(await readFile(join(project, FILE), 'utf8')).toBe(onDisk)
    expect(await temporaryFiles()).toEqual([])
  })

  it('refuses to save a body that is not a readable diagram, and leaves the file as it was', async () => {
    const { roots, linked } = await open()
    const before = await readFile(join(project, FILE), 'utf8')
    const { revision } = await readLinkedFile(linked, roots)
    // What the reader refuses, not what it opens with a warning: the editor's own files are what come back.
    const unreadable = ['{ not json', '{"a":1}', textOf({ ...DIAGRAM, nodes: [{ id: 'a' }] }), textOf({ ...DIAGRAM, version: 99 }), '{"version":1,"nodes":[],"edges":[],"x":"' + 'y'.repeat(MAX_FILE_BYTES) + '"}']
    for (const text of unreadable) {
      const saved = await saveLinkedFile(linked, roots, { text, revision }, registry)
      expect(saved, text.slice(0, 40)).toMatchObject({ ok: false, problem: expect.stringMatching(/^unreadable|tooLarge$/) })
      expect(await readFile(join(project, FILE), 'utf8')).toBe(before)
    }
    // A file exactly at the cap of bytes, padded with spaces, still saves.
    const padded = textOf(DIAGRAM) + ' '.repeat(MAX_FILE_BYTES - Buffer.byteLength(textOf(DIAGRAM)))
    expect(await saveLinkedFile(linked, roots, { text: padded, revision }, registry)).toMatchObject({ ok: true })
    await writeFile(join(project, FILE), before)
  })

  it('refuses a save whose parent was swapped for a link to another folder, and one that leaves the project', async () => {
    const nestedFile = 'architecture/nested/orders.json'
    await writeFile(join(project, nestedFile), textOf(DIAGRAM))
    const { roots, linked } = await open(nestedFile)
    const { revision } = await readLinkedFile(linked, roots)
    // A decoy with the same name sits where the swapped-in folder points: still inside the grant.
    const decoy = join(project, 'architecture', 'elsewhere', 'orders.json')
    await mkdir(join(project, 'architecture', 'elsewhere'))
    await writeFile(decoy, textOf({ ...DIAGRAM, nodes: [{ ...DIAGRAM.nodes[0], name: 'DECOY' }, DIAGRAM.nodes[1]] }))
    await renameFolder('nested', 'moved-aside')
    await symlink(join(project, 'architecture', 'elsewhere'), join(project, 'architecture', 'nested'))
    try {
      // Still inside the grant, but no longer the file that was opened: nothing is written over the decoy.
      expect(await saveLinkedFile(linked, roots, { text: textOf({ ...DIAGRAM, version: 1 }), revision }, registry)).toMatchObject({ ok: false, problem: 'moved' })
      await expect(readLinkedFile(linked, roots)).rejects.toThrow('no longer the file')
      expect(await readFile(decoy, 'utf8')).toContain('DECOY')
    } finally {
      await rm(join(project, 'architecture', 'nested'))
      await renameFolder('moved-aside', 'nested')
      await rm(join(project, 'architecture', 'elsewhere'), { recursive: true })
    }

    // A link in the parent that points out of the project.
    await rm(join(project, 'architecture', 'nested'), { recursive: true })
    await symlink(outside, join(project, 'architecture', 'nested'))
    try {
      expect(await saveLinkedFile(linked, roots, { text: textOf({ ...DIAGRAM, version: 1 }), revision }, registry)).toMatchObject({ ok: false })
      await expect(readLinkedFile(linked, roots)).rejects.toThrow('outside the directories')
    } finally {
      await rm(join(project, 'architecture', 'nested'))
    }
    await mkdir(join(project, 'architecture', 'nested'))
    await writeFile(join(project, nestedFile), textOf(DIAGRAM))
    expect(await readFile(join(outside, 'secret.json'), 'utf8')).toContain('SECRET')
    expect(await readFile(join(outside, 'orders.json'), 'utf8')).toContain('OUTSIDE')
  })

  it('refuses a save when the file itself became a link out of the project', async () => {
    const { roots, linked } = await open()
    const { revision } = await readLinkedFile(linked, roots)
    await rm(join(project, FILE))
    await symlink(join(outside, 'secret.json'), join(project, FILE))
    try {
      expect(await saveLinkedFile(linked, roots, { text: textOf({ ...DIAGRAM, version: 1 }), revision }, registry)).toMatchObject({ ok: false })
      await expect(readLinkedFile(linked, roots)).rejects.toThrow('symbolic link')
    } finally {
      await rm(join(project, FILE))
    }
    await writeFile(join(project, FILE), textOf(DIAGRAM))
    expect(await readFile(join(outside, 'secret.json'), 'utf8')).toContain('SECRET')
  })

  it('refuses a save when the file is gone', async () => {
    const { roots, linked } = await open()
    const { revision } = await readLinkedFile(linked, roots)
    await rm(join(project, FILE))
    try {
      expect(await saveLinkedFile(linked, roots, { text: textOf(DIAGRAM), revision }, registry)).toMatchObject({ ok: false, problem: 'gone' })
    } finally {
      await writeFile(join(project, FILE), textOf(DIAGRAM))
    }
  })

  // Root may write any file whatever its permissions say, so the refusal cannot be seen as root.
  it.skipIf(process.getuid?.() === 0)('refuses to save over a file this user may not write, leaving the file and its folder as they were', async () => {
    const { roots, linked } = await open()
    const before = await readFile(join(project, FILE), 'utf8')
    const { revision } = await readLinkedFile(linked, roots)
    await chmod(join(project, FILE), 0o444)
    try {
      // The rename that ends a save replaces the folder's entry and never asks whether the file itself could be written, so it is asked here first.
      const saved = await saveLinkedFile(linked, roots, { text: textOf({ ...DIAGRAM, version: 1 }), revision }, registry)

      expect(saved).toMatchObject({ ok: false, problem: 'failed' })
      expect((saved as { reason: string }).reason).toContain('read-only')
      expect(await readFile(join(project, FILE), 'utf8')).toBe(before)
      expect(await temporaryFiles()).toEqual([])
      // Once the file may be written again, the same save goes through.
      await chmod(join(project, FILE), 0o644)
      expect(await saveLinkedFile(linked, roots, { text: before, revision }, registry)).toMatchObject({ ok: true })
    } finally {
      await chmod(join(project, FILE), 0o644)
    }
  })

  it('leaves the old file whole when the write fails, with no temporary file behind', async () => {
    const { rename } = await import('node:fs/promises')
    const { roots, linked } = await open()
    const before = await readFile(join(project, FILE), 'utf8')
    const { revision } = await readLinkedFile(linked, roots)
    vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error('disk full'), { code: 'ENOSPC' }))
    try {
      expect(await saveLinkedFile(linked, roots, { text: textOf({ ...DIAGRAM, version: 1 }), revision }, registry)).toMatchObject({ ok: false, problem: 'failed' })
    } finally {
      vi.mocked(rename).mockRestore()
    }
    expect(await readFile(join(project, FILE), 'utf8')).toBe(before)
    expect(await temporaryFiles()).toEqual([])
    // The next save, with the disk back, goes through.
    expect(await saveLinkedFile(linked, roots, { text: before, revision }, registry)).toMatchObject({ ok: true })
  })

  it('answers gone, not failed, when the file disappears between the last read and the write', async () => {
    const { stat } = await import('node:fs/promises')
    const { roots, linked } = await open()
    const { revision } = await readLinkedFile(linked, roots)
    const { stat: realStat } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    // The first stat is the read of the file; the second is the one that reads its permissions, and that is where it vanishes.
    vi.mocked(stat).mockImplementationOnce(realStat).mockRejectedValueOnce(Object.assign(new Error('vanished'), { code: 'ENOENT' }))
    try {
      expect(await saveLinkedFile(linked, roots, { text: textOf({ ...DIAGRAM, version: 1 }), revision }, registry)).toMatchObject({ ok: false, problem: 'gone' })
    } finally {
      vi.mocked(stat).mockImplementation(realStat)
    }
    expect(await temporaryFiles()).toEqual([])
  })

  it('removes nothing it did not make when the temporary file cannot be created', async () => {
    const { open: openFile } = await import('node:fs/promises')
    const { roots, linked } = await open()
    const before = await readFile(join(project, FILE), 'utf8')
    const { revision } = await readLinkedFile(linked, roots)
    // A file of the temporary name's shape, standing there from something else.
    const decoy = join(project, 'architecture', '.orders.json.abcdef012345.tmp')
    await writeFile(decoy, 'not the link\'s')
    vi.mocked(openFile).mockRejectedValueOnce(Object.assign(new Error('already there'), { code: 'EEXIST' }))
    try {
      expect(await saveLinkedFile(linked, roots, { text: textOf({ ...DIAGRAM, version: 1 }), revision }, registry)).toMatchObject({ ok: false, problem: 'failed' })
    } finally {
      vi.mocked(openFile).mockReset()
    }
    expect(await readFile(decoy, 'utf8')).toBe('not the link\'s')
    expect(await readFile(join(project, FILE), 'utf8')).toBe(before)
    await rm(decoy)
  })

  it('refuses a save when a plain --allow grant does not cover the file', async () => {
    const roots = await allowedRoots([outside])
    await expect(linkedFileIn(join(project, FILE), roots)).rejects.toThrow('outside the directories')
  })
})
