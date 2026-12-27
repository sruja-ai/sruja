import { chmod, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CODE_LIFETIME_MS } from './limits.ts'
import { writeBrowserOpener } from './browserOpener.ts'
import { createLinkSession } from './session.ts'

const ORIGIN = 'http://127.0.0.1:51731'
const CODE = 'c'.repeat(43)
const ADDRESS = `${ORIGIN}/#link=${CODE}`

describe('the page that opens the browser on the editor', () => {
  const made: string[] = []
  afterEach(async () => {
    vi.useRealTimers()
    for (const folder of made.splice(0)) {
      await chmod(folder, 0o700).catch(() => undefined)
      await rm(folder, { recursive: true, force: true })
    }
  })

  /** A page as the command writes one, with a launcher that only records what it was given. */
  async function written(codeStandsForMs = CODE_LIFETIME_MS) {
    const given: URL[] = []
    const page = await writeBrowserOpener(ADDRESS, codeStandsForMs)
    made.push(page.folder)
    const launch = () => page.launch((file) => void given.push(file))
    return { page, given, launch }
  }

  it('is a file only this user may read, in a folder of its own, that sends the browser on to the address', async () => {
    const { page } = await written()

    expect(pathToFileURL(page.folder).href).toContain(tmpdir())
    expect(((await stat(page.folder)).mode & 0o777).toString(8)).toBe('700')
    expect(((await stat(page.file)).mode & 0o777).toString(8)).toBe('600')
    expect(page.file.protocol).toBe('file:')
    // The address is in the page, which goes on to it by itself: no script runs, and the browser's address bar keeps only the file's own address.
    const html = await readFile(page.file, 'utf8')
    expect(html).toContain(`url=${ADDRESS}`)
    expect(html).not.toContain('<script')
  })

  it('gives the opener the file and not the address, so no process argument carries the code', async () => {
    const { given, launch } = await written()

    launch()

    expect(given).toHaveLength(1)
    expect(given[0]?.protocol).toBe('file:')
    expect(String(given[0])).not.toContain(CODE)
    expect(String(given[0])).not.toContain('127.0.0.1')
    // The code is in the file, which only this user can read.
    expect(await readFile(given[0]!, 'utf8')).toContain(CODE)
  })

  it('is gone with its folder once removed, however many times that is asked, and one that cannot be removed is left without a word', async () => {
    const { page } = await written()
    page.remove()
    page.remove()
    await expect(stat(page.folder)).rejects.toThrow('ENOENT')

    // As a file still held open on Windows would be.
    const held = await written()
    await chmod(held.page.folder, 0o500)
    expect(() => held.page.remove()).not.toThrow()
  })

  it('removes itself once the code has expired, and not before', async () => {
    vi.useFakeTimers()
    const { page } = await written(CODE_LIFETIME_MS)

    await vi.advanceTimersByTimeAsync(CODE_LIFETIME_MS - 1)
    await expect(stat(page.file)).resolves.toBeDefined()
    await vi.advanceTimersByTimeAsync(1)
    await expect(stat(page.folder)).rejects.toThrow('ENOENT')
  })

  it('goes once the page paired, and with a stop when no page did', async () => {
    const session = createLinkSession({ file: '/p/orders.json' })
    const { page } = await written(session.codeTimeLeft)
    session.onPair(page.remove)
    session.onStop(page.remove)

    session.pair('not-the-code')
    await expect(stat(page.file)).resolves.toBeDefined()
    session.pair(session.code)
    await expect(stat(page.folder)).rejects.toThrow('ENOENT')

    const other = createLinkSession({ file: '/p/orders.json' })
    const never = await written()
    other.onPair(never.page.remove)
    other.onStop(never.page.remove)
    other.stop()
    await expect(stat(never.page.folder)).rejects.toThrow('ENOENT')
  })
})
