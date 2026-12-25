import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { model, node } from '../../src/testing/fixtures.ts'
import { nodeRegistry } from './packs.ts'
import { readSourceFile } from './readInput.ts'
import { reviewSource } from './review.ts'
import { runCli } from './run.ts'

const LIST = [{ aspect: 'security', responsible: 'Platform team' }, { aspect: 'security', responsible: 'Asha' }]

describe('who is responsible, on the command line', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-responsibilities-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  async function fileOf(responsibilities?: unknown) {
    const path = join(dir, 'diagram.json')
    await writeFile(path, JSON.stringify({ ...model([node('svc1', 'service')]), ...(responsibilities === undefined ? {} : { responsibilities }) }))
    return path
  }
  async function said(path: string, command = 'questions') {
    const lines: string[] = []
    const code = await runCli([command, path], { out: (line) => lines.push(line), err: (line) => lines.push(line) })
    return { code, text: lines.join('\n') }
  }

  it('reads a file with the list, keeps it and leaves the file as it was', async () => {
    const path = await fileOf(LIST)
    const before = await readFile(path, 'utf8')
    const { model: read } = await reviewSource(await readSourceFile(path), nodeRegistry())
    expect(read.responsibilities).toEqual(LIST)
    await said(path)
    expect(await readFile(path, 'utf8')).toBe(before)
  })

  it('asks the same and ends the same with the list, without it, and with one that does not read', async () => {
    const without = await said(await fileOf())
    expect(without.code).toBe(0)
    for (const list of [LIST, 'secret-name', [{ aspect: 'secret-name' }]]) expect(await said(await fileOf(list))).toEqual(without)
  })

  it('warns in the context of the system about a list that does not read, without repeating it', async () => {
    const { code, text } = await said(await fileOf([{ aspect: 'secret-name' }]), 'context')
    expect(code).toBe(0)
    expect(text).toContain('responsibilities[0]: does not have an aspect')
    expect(text).not.toContain('secret-name')
  })
})
