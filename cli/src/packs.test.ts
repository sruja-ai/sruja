import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { nodeRegistry } from './packs.ts'

describe('the packs a headless run can load', () => {
  it('are every pack folder with a manifest, and no others', async () => {
    const folder = fileURLToPath(new URL('../../src/packs/', import.meta.url))
    const folders = (await readdir(folder, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && existsSync(join(folder, entry.name, 'manifest.ts')))
      .map((entry) => entry.name)
      .filter((name) => name !== 'core')
    const onDisk: string[] = []
    for (const name of folders) {
      const manifest = (await import(pathToFileURL(join(folder, name, 'manifest.ts')).href)) as { manifest: { id: string } }
      onDisk.push(manifest.manifest.id)
    }
    onDisk.sort()

    const registry = nodeRegistry()
    await registry.whenLoaded()
    const listed = (await registry.list())
      .flatMap((pack) => (pack.id === 'core' ? [] : [pack.id]))
      .sort()

    // A pack added to the browser's glob must be added here too, or the CLI refuses a drawing that lists it.
    expect(listed).toEqual(onDisk)
  })
})
