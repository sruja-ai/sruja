import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { InputError, MAX_FILE_BYTES, readSourceFile, revisionOf, textOf } from './readInput.ts'

describe('reading a diagram file for a headless run', () => {
  let dir: string

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-read-'))
    await writeFile(join(dir, 'ok.json'), '{"version":1,"nodes":[],"edges":[]}')
    await writeFile(join(dir, 'huge.json'), Buffer.alloc(MAX_FILE_BYTES + 1))
    await writeFile(join(dir, 'not-text.json'), Buffer.from([0xff, 0xfe, 0xfd]))
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('names a file by the sha256 of its exact bytes', async () => {
    const file = await readSourceFile(join(dir, 'ok.json'))
    expect(file.revision).toBe(revisionOf(file.bytes))
    expect(file.revision).toMatch(/^sha256:[0-9a-f]{64}$/)
  })

  it('reads a file back as UTF-8 text', async () => {
    expect(textOf(await readSourceFile(join(dir, 'ok.json')))).toBe('{"version":1,"nodes":[],"edges":[]}')
  })

  it('refuses bytes over the cap without reading them into a review', async () => {
    await expect(readSourceFile(join(dir, 'huge.json'))).rejects.toThrow(InputError)
    await expect(readSourceFile(join(dir, 'huge.json'))).rejects.toThrow(String(MAX_FILE_BYTES))
  })

  it('accepts a file exactly at the cap', async () => {
    const text = '{"version":1,"nodes":[],"edges":[]}'
    const exact = Buffer.concat([Buffer.from(text), Buffer.alloc(MAX_FILE_BYTES - Buffer.byteLength(text), 0x20)])
    await writeFile(join(dir, 'exact.json'), exact)

    expect((await readSourceFile(join(dir, 'exact.json'))).bytes.byteLength).toBe(MAX_FILE_BYTES)
  })

  it('refuses a missing file', async () => {
    await expect(readSourceFile(join(dir, 'missing.json'))).rejects.toThrow('cannot be read')
  })

  it('refuses bytes that are not UTF-8', async () => {
    expect(() => textOf({ path: 'x', bytes: new Uint8Array([0xff]), revision: '' })).toThrow('is not UTF-8 text')
  })
})
