import { lstat, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allowedRoots, projectRoot, resolveAllowedFile } from './paths.ts'
import type { GrantedRoot } from './paths.ts'

describe('the files an MCP request may reach', () => {
  let root: string
  let outside: string
  let roots: GrantedRoot[]

  beforeAll(async () => {
    const base = await mkdtemp(join(tmpdir(), 'sruja-mcp-paths-'))
    root = join(base, 'allowed')
    outside = join(base, 'outside')
    await mkdir(join(root, 'sub'), { recursive: true })
    await mkdir(outside)
    await writeFile(join(root, 'inside.json'), '{}')
    await writeFile(join(root, 'sub', 'deep.json'), '{}')
    await writeFile(join(outside, 'secret.json'), '{}')
    await symlink(join(outside, 'secret.json'), join(root, 'link.json'))
    await symlink(outside, join(root, 'linkdir'))
    roots = await allowedRoots([root])
  })

  afterAll(async () => {
    const parent = join(root, '..')
    await rm(parent, { recursive: true, force: true })
  })

  it('reads a file under a granted directory, by a relative or absolute path', async () => {
    await expect(resolveAllowedFile('inside.json', roots)).resolves.toContain('inside.json')
    await expect(resolveAllowedFile('sub/deep.json', roots)).resolves.toContain('deep.json')
    await expect(resolveAllowedFile(join(root, 'inside.json'), roots)).resolves.toContain('inside.json')
  })

  it('refuses traversal out of the granted directories', async () => {
    await expect(resolveAllowedFile('../outside/secret.json', roots)).rejects.toThrow('outside the directories')
    await expect(resolveAllowedFile(join(outside, 'secret.json'), roots)).rejects.toThrow('outside the directories')
  })

  it('refuses a symbolic link, and a path through one', async () => {
    await expect(resolveAllowedFile('link.json', roots)).rejects.toThrow('symbolic link')
    await expect(resolveAllowedFile('linkdir/secret.json', roots)).rejects.toThrow('outside the directories')
  })

  it('refuses a missing file and a directory', async () => {
    await expect(resolveAllowedFile('missing.json', roots)).rejects.toThrow('cannot be read')
    await expect(resolveAllowedFile('sub', roots)).rejects.toThrow('not a regular file')
  })

  it('refuses to grant a directory that does not exist', async () => {
    await expect(allowedRoots([join(outside, 'nowhere')])).rejects.toThrow('not a directory that exists')
  })
})

/*
 * A project grant reaches the project's architecture folder and nothing else. The folder may not
 * exist when the server starts, and the checks run again on every request, so what is swapped in
 * later is held to the same rule without a restart. Each test makes its own project folder, so
 * one test's folder is never another test's starting point.
 */
describe('a project grant', () => {
  let base: string
  let outside: string

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'sruja-mcp-project-'))
    outside = join(base, 'outside')
    await mkdir(outside)
    await writeFile(join(outside, 'secret.json'), '{}')
  })

  afterAll(async () => {
    await rm(base, { recursive: true, force: true })
  })

  /** A project folder of this test's own, holding only a package.json beside whatever the test adds. */
  async function projectNamed(name: string): Promise<string> {
    const project = join(base, name)
    await mkdir(join(project, 'architecture'), { recursive: true })
    await writeFile(join(project, 'package.json'), '{}')
    return project
  }

  it('starts when the architecture folder is missing, and refuses a request without making the folder', async () => {
    const project = join(base, 'not-mapped-yet')
    await mkdir(project)
    const root = await projectRoot(project)
    const answer = resolveAllowedFile('system.json', [root])
    await expect(answer).rejects.toThrow('architecture')
    // The server never makes the folder: a refusal leaves the project as it was.
    await expect(lstat(join(project, 'architecture'))).rejects.toThrow('ENOENT')
  })

  it('reads a file once the folder is created, without a restart', async () => {
    const project = join(base, 'created-later')
    await mkdir(project)
    const root = await projectRoot(project)
    await expect(resolveAllowedFile('system.json', [root])).rejects.toThrow('no architecture folder yet')
    await mkdir(join(project, 'architecture'))
    const file = join(project, 'architecture', 'system.json')
    await writeFile(file, '{}')
    // The real path is what the server hands on, so the folder the temporary directory is reached through counts.
    await expect(resolveAllowedFile('system.json', [root])).resolves.toBe(await realpath(file))
    await expect(resolveAllowedFile(file, [root])).resolves.toBe(await realpath(file))
  })

  it("refuses the project's own files, `..` and absolute paths outside architecture", async () => {
    const project = await projectNamed('own-files')
    const root = await projectRoot(project)
    for (const path of ['../package.json', 'package.json', join(project, 'package.json'), join(outside, 'secret.json')]) {
      await expect(resolveAllowedFile(path, [root]), path).rejects.toThrow()
    }
  })

  it('refuses an architecture folder that is a symbolic link at start, and when swapped in later', async () => {
    const linked = join(base, 'linked-at-start')
    await mkdir(linked)
    await symlink(outside, join(linked, 'architecture'))
    await expect(projectRoot(linked)).rejects.toThrow('symbolic link')

    const swapped = await projectNamed('swapped-later')
    const root = await projectRoot(swapped)
    await rm(join(swapped, 'architecture'), { recursive: true })
    await symlink(outside, join(swapped, 'architecture'))
    await expect(resolveAllowedFile('secret.json', [root])).rejects.toThrow('symbolic link')
  })

  it('refuses an architecture folder that is a link even when it points inside the project', async () => {
    const project = await projectNamed('linked-inside')
    const root = await projectRoot(project)
    // A link to a sibling folder of the project would pass a check that only looked at what it reaches.
    await mkdir(join(project, 'elsewhere'))
    await writeFile(join(project, 'elsewhere', 'notes.json'), '{}')
    await rm(join(project, 'architecture'), { recursive: true })
    await symlink(join(project, 'elsewhere'), join(project, 'architecture'))
    await expect(resolveAllowedFile('notes.json', [root])).rejects.toThrow('symbolic link')
  })

  it('leaves --allow unchanged when a project is granted beside it', async () => {
    const allowed = await mkdtemp(join(tmpdir(), 'sruja-mcp-allowed-'))
    await writeFile(join(allowed, 'granted.json'), '{}')
    const project = await projectNamed('beside-allow')
    await writeFile(join(project, 'architecture', 'system.json'), '{}')
    try {
      const roots = [...(await allowedRoots([allowed])), await projectRoot(project)]
      await expect(resolveAllowedFile('granted.json', roots)).resolves.toContain('granted.json')
      await expect(resolveAllowedFile(join(allowed, 'granted.json'), roots)).resolves.toContain('granted.json')
      // The project grant beside it widens nothing: its files are refused, and the allowed folder does not reach it.
      await expect(resolveAllowedFile(join(project, 'package.json'), roots)).rejects.toThrow()
      await expect(resolveAllowedFile('architecture/system.json', roots)).rejects.toThrow()
      await expect(resolveAllowedFile(join(project, 'architecture', 'system.json'), roots)).resolves.toContain('system.json')
    } finally {
      await rm(allowed, { recursive: true, force: true })
    }
  })

  it('still reads an allowed directory while the project beside it has no architecture folder', async () => {
    const allowed = join(base, 'allowed-beside-unmapped')
    const project = join(base, 'unmapped')
    await mkdir(allowed)
    await mkdir(project)
    await writeFile(join(allowed, 'granted.json'), '{}')
    const roots = [...(await allowedRoots([allowed])), await projectRoot(project)]
    await expect(resolveAllowedFile('granted.json', roots)).resolves.toBe(await realpath(join(allowed, 'granted.json')))
    await expect(resolveAllowedFile(join(project, 'architecture', 'system.json'), roots)).rejects.toThrow('no architecture folder yet')
  })

  it('refuses a project folder that does not exist', async () => {
    await expect(projectRoot(join(base, 'nowhere'))).rejects.toThrow('not a directory that exists')
  })
})

describe('a project grant reached through a link', () => {
  it('reads by the typed path, and holds the folder to the real project', async () => {
    const base = await mkdtemp(join(tmpdir(), 'sruja-mcp-project-link-'))
    const project = join(base, 'real-project')
    const typed = join(base, 'link-to-project')
    try {
      await mkdir(join(project, 'architecture'), { recursive: true })
      await writeFile(join(project, 'architecture', 'system.json'), '{}')
      await symlink(project, typed)
      const root = await projectRoot(typed)
      await expect(resolveAllowedFile('system.json', [root])).resolves.toBe(await realpath(join(project, 'architecture', 'system.json')))
      await expect(resolveAllowedFile(join(typed, 'architecture', 'system.json'), [root])).resolves.toContain('system.json')
      // The project's own files, by the typed path, are still refused.
      await expect(resolveAllowedFile(join(typed, 'package.json'), [root])).rejects.toThrow()
    } finally {
      await rm(base, { recursive: true, force: true })
    }
  })
})
