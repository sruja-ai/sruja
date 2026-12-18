import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allowedRoots, resolveAllowedFile } from './paths.ts'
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
