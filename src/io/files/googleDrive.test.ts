import { describe, expect, it, vi } from 'vitest'
import { MAX_RESOURCE_FILE_BYTES } from '../resources/resourceFile.ts'
import { createDriveFile, createDriveFolder, readDriveFile, updateDriveFile } from './googleDrive.ts'
import type { DriveApi } from './googleDrive.ts'
import type { FileRef } from './types.ts'

type Recorded = { url: string; init: RequestInit | undefined }

function fakeApi(
  responses: Array<Response | (() => never)>,
  options: { token?: () => Promise<string | null>; renew?: () => Promise<string | null> } = {},
) {
  const requests: Recorded[] = []
  let index = 0
  const fetchMock: typeof fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), init })
    const next = responses[index++]
    if (!next) throw new Error(`Unexpected fetch #${index}: ${String(input)}`)
    if (typeof next === 'function') return next()
    return next
  })
  const token = vi.fn(options.token ?? (async () => 'tok-1'))
  const renew = vi.fn(options.renew ?? (async () => 'tok-2'))
  const api: DriveApi = { fetch: fetchMock, token, renew }
  return { api, requests, token, renew }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const headerOf = (init: RequestInit | undefined, name: string): string | null => new Headers(init?.headers).get(name)

describe('Google Drive reads and writes', () => {
  it('reads metadata and content with a bearer token and returns version from metadata', async () => {
    const { api, requests } = fakeApi([
      json({ id: 'file-1', name: 'orders.json', version: '7', trashed: false }),
      new Response('{"nodes":[]}', { status: 200 }),
    ])

    const opened = await readDriveFile(api, 'file-1')

    expect(opened).toEqual({
      ok: true,
      ref: { provider: 'drive', id: 'file-1', name: 'orders.json', version: '7' },
      text: '{"nodes":[]}',
    })
    expect(requests).toHaveLength(2)
    expect(requests[0]?.url).toBe('https://www.googleapis.com/drive/v3/files/file-1?supportsAllDrives=true&fields=id,name,version,trashed')
    expect(headerOf(requests[0]?.init, 'Authorization')).toBe('Bearer tok-1')
    expect(requests[1]?.url).toBe('https://www.googleapis.com/drive/v3/files/file-1?supportsAllDrives=true&alt=media')
    expect(headerOf(requests[1]?.init, 'Authorization')).toBe('Bearer tok-1')
  })

  it('creates a file with a multipart body whose metadata has mimeType application/json and optional parents folder', async () => {
    const { api, requests } = fakeApi([
      json({ id: 'new-9', name: 'orders.json', version: '1' }),
      json({ id: 'new-10', name: 'orders.json', version: '1' }),
    ])

    const written = await createDriveFile(api, 'orders.json', '{"version":1}')

    expect(written).toEqual({
      ok: true,
      ref: { provider: 'drive', id: 'new-9', name: 'orders.json', version: '1' },
    })
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,version')
    expect(requests[0]?.init?.method).toBe('POST')
    expect(headerOf(requests[0]?.init, 'Authorization')).toBe('Bearer tok-1')
    const contentType = headerOf(requests[0]?.init, 'Content-Type') ?? ''
    expect(contentType).toMatch(/^multipart\/related; boundary=/)
    const body = String(requests[0]?.init?.body ?? '')
    expect(body).toContain(JSON.stringify({ name: 'orders.json', mimeType: 'application/json' }))
    expect(body).toContain('{"version":1}')

    const inFolder = await createDriveFile(api, 'orders.json', '{"version":1}', 'folder-42')
    expect(inFolder).toEqual({
      ok: true,
      ref: { provider: 'drive', id: 'new-10', name: 'orders.json', version: '1' },
    })
    expect(String(requests[1]?.init?.body ?? '')).toContain(
      JSON.stringify({ name: 'orders.json', mimeType: 'application/json', parents: ['folder-42'] }),
    )
  })

  it('creates a folder in My Drive or inside an existing parent folder', async () => {
    const { api, requests } = fakeApi([
      json({ id: 'dir-1', name: 'Architecture' }),
      json({ id: 'dir-2', name: 'Q1 reviews' }),
    ])

    const top = await createDriveFolder(api, 'Architecture')
    expect(top).toEqual({ ok: true, id: 'dir-1', name: 'Architecture' })
    expect(requests[0]?.url).toBe('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name')
    expect(requests[0]?.init?.method).toBe('POST')
    expect(headerOf(requests[0]?.init, 'Authorization')).toBe('Bearer tok-1')
    expect(String(requests[0]?.init?.body ?? '')).toBe(
      JSON.stringify({ name: 'Architecture', mimeType: 'application/vnd.google-apps.folder' }),
    )

    const nested = await createDriveFolder(api, 'Q1 reviews', 'dir-1')
    expect(nested).toEqual({ ok: true, id: 'dir-2', name: 'Q1 reviews' })
    expect(String(requests[1]?.init?.body ?? '')).toBe(
      JSON.stringify({ name: 'Q1 reviews', mimeType: 'application/vnd.google-apps.folder', parents: ['dir-1'] }),
    )
  })

  it('returns conflict without sending PATCH when version moved, and sends PATCH when force is true', async () => {
    const ref: FileRef = { provider: 'drive', id: 'file-1', name: 'orders.json', version: '3' }

    const first = fakeApi([json({ id: 'file-1', name: 'orders.json', version: '4', trashed: false })])
    const blocked = await updateDriveFile(first.api, ref, '{"nodes":[1]}')
    expect(blocked).toEqual({ ok: false, problem: 'conflict' })
    expect(first.requests).toHaveLength(1)
    expect(first.requests[0]?.init?.method ?? 'GET').toBe('GET')

    const second = fakeApi([
      json({ id: 'file-1', name: 'orders.json', version: '4', trashed: false }),
      json({ id: 'file-1', name: 'orders.json', version: '5' }),
    ])
    const forced = await updateDriveFile(second.api, ref, '{"nodes":[1]}', true)
    expect(forced).toEqual({
      ok: true,
      ref: { provider: 'drive', id: 'file-1', name: 'orders.json', version: '5' },
    })
    expect(second.requests).toHaveLength(2)
    expect(second.requests[1]?.url).toBe('https://www.googleapis.com/upload/drive/v3/files/file-1?uploadType=media&supportsAllDrives=true&fields=id,name,version')
    expect(second.requests[1]?.init?.method).toBe('PATCH')
    expect(second.requests[1]?.init?.body).toBe('{"nodes":[1]}')
  })

  it('renews once on 401 and retries the request with the new token', async () => {
    const { api, requests, renew } = fakeApi([
      new Response('expired', { status: 401 }),
      json({ id: 'file-1', name: 'orders.json', version: '2', trashed: false }),
      new Response('{"nodes":[]}', { status: 200 }),
    ])

    const opened = await readDriveFile(api, 'file-1')

    expect(opened.ok).toBe(true)
    expect(renew).toHaveBeenCalledOnce()
    expect(requests).toHaveLength(3)
    expect(headerOf(requests[0]?.init, 'Authorization')).toBe('Bearer tok-1')
    expect(headerOf(requests[1]?.init, 'Authorization')).toBe('Bearer tok-2')
  })

  it('returns denied on two 401 responses in a row or when silent renewal yields null', async () => {
    const two401 = fakeApi([new Response('expired', { status: 401 }), new Response('still expired', { status: 401 })])
    expect(await readDriveFile(two401.api, 'file-1')).toEqual({ ok: false, problem: 'denied' })
    expect(two401.renew).toHaveBeenCalledOnce()

    const noRenew = fakeApi([new Response('expired', { status: 401 })], { renew: async () => null })
    expect(await readDriveFile(noRenew.api, 'file-1')).toEqual({ ok: false, problem: 'denied' })
  })

  it('returns notFound on 404 and gone when metadata says trashed is true', async () => {
    const missing = fakeApi([new Response('not found', { status: 404 })])
    expect(await readDriveFile(missing.api, 'file-1')).toEqual({ ok: false, problem: 'notFound' })

    const trashedRead = fakeApi([json({ id: 'file-1', name: 'orders.json', version: '2', trashed: true })])
    expect(await readDriveFile(trashedRead.api, 'file-1')).toEqual({ ok: false, problem: 'gone' })

    const trashedUpdate = fakeApi([json({ id: 'file-1', name: 'orders.json', version: '2', trashed: true })])
    expect(
      await updateDriveFile(trashedUpdate.api, { provider: 'drive', id: 'file-1', name: 'orders.json', version: '2' }, '{}'),
    ).toEqual({ ok: false, problem: 'gone' })
  })

  it('returns large and cancels the body without reading when content-length is over 5 MiB', async () => {
    const huge = new Response('unused', { status: 200, headers: { 'Content-Length': String(MAX_RESOURCE_FILE_BYTES + 1) } })
    const cancel = vi.spyOn(huge.body!, 'cancel')
    const { api } = fakeApi([
      json({ id: 'file-1', name: 'orders.json', version: '7', trashed: false }),
      huge,
    ])

    expect(await readDriveFile(api, 'file-1')).toEqual({ ok: false, problem: 'large' })
    expect(cancel).toHaveBeenCalledOnce()
  })

  describe.each([null, '12'])('chunked Drive response with Content-Length %s', (length) => {
    it.each([0, 1])('stops at the byte limit plus %i', async (extra) => {
      const chunks = [new Uint8Array(MAX_RESOURCE_FILE_BYTES - 2), new Uint8Array([0xc3]), new Uint8Array([0xa9])]
      if (extra) chunks.push(new Uint8Array(1), new Uint8Array(20))
      let cancelled = false
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          const chunk = chunks.shift()
          if (chunk) controller.enqueue(chunk)
          else controller.close()
        },
        cancel() { cancelled = true },
      }, { highWaterMark: 0 })
      const response = new Response(stream, { headers: length ? { 'Content-Length': length } : {} })
      const { api } = fakeApi([json({ id: 'file-1', name: 'orders.json', version: '7', trashed: false }), response])
      const result = await readDriveFile(api, 'file-1')
      if (extra) {
        expect(result).toEqual({ ok: false, problem: 'large' })
        expect(cancelled).toBe(true)
        expect(chunks).toHaveLength(1)
      } else {
        expect(result.ok && result.text.endsWith('é')).toBe(true)
        expect(cancelled).toBe(false)
      }
    })
  })

  it('returns offline when fetch throws TypeError', async () => {
    const { api } = fakeApi([
      () => {
        throw new TypeError('Failed to fetch')
      },
    ])

    expect(await readDriveFile(api, 'file-1')).toEqual({ ok: false, problem: 'offline' })
  })

  it('returns denied without sending a request when token gives null', async () => {
    const { api, requests } = fakeApi([], { token: async () => null })

    expect(await readDriveFile(api, 'file-1')).toEqual({ ok: false, problem: 'denied' })
    expect(await createDriveFile(api, 'orders.json', '{}')).toEqual({ ok: false, problem: 'denied' })
    expect(
      await updateDriveFile(api, { provider: 'drive', id: 'file-1', name: 'orders.json', version: '1' }, '{}'),
    ).toEqual({ ok: false, problem: 'denied' })
    expect(requests).toHaveLength(0)
  })

  it('maps Drive 403 rate-limit reasons to offline and leaves other 403s as forbidden', async () => {
    const userLimit = fakeApi([json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, 403)])
    expect(await readDriveFile(userLimit.api, 'file-1')).toEqual({ ok: false, problem: 'offline' })

    const rateLimit = fakeApi([json({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }, 403)])
    expect(await readDriveFile(rateLimit.api, 'file-1')).toEqual({ ok: false, problem: 'offline' })

    const forbidden = fakeApi([json({ error: { errors: [{ reason: 'insufficientFilePermissions' }] } }, 403)])
    expect(await readDriveFile(forbidden.api, 'file-1')).toEqual({ ok: false, problem: 'forbidden' })
  })
})
