import { MAX_RESOURCE_FILE_BYTES } from '../fileSize.ts'
import { isRecord, isText } from '../../model/guards.ts'
import type { FileRef, Opened, Problem, Written } from './types.ts'

/*
 * Reading and writing diagram files on Google Drive through Drive REST v3. All network calls go
 * through `DriveApi` so tests run against a fake `fetch` without Google scripts or credentials.
 */

const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files'
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

/** `token` gives the token held now, signing in if there is none; `renew` asks Google for a fresh one. Both give null when the person says no. */
export type DriveApi = {
  fetch: typeof fetch
  token: () => Promise<string | null>
  renew: () => Promise<string | null>
}

type CallResult = { ok: true; response: Response } | { ok: false; problem: Problem }

type DriveMeta = { id: string; name: string; version: string | null; trashed: boolean }

/** Reads a file's metadata and content from Google Drive. */
export async function readDriveFile(api: DriveApi, id: string): Promise<Opened> {
  const meta = await readMeta(api, id)
  if (!meta.ok) return meta
  if (meta.value.trashed) return { ok: false, problem: 'gone' }

  const content = await call(api, `${DRIVE_FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&alt=media`)
  if (!content.ok) return content
  // A missing or unparseable length reads as 0/NaN, which are both under the bound; a real one over the bound
  // is cancelled before its body is downloaded.
  const length = Number(content.response.headers.get('content-length'))
  if (length > MAX_RESOURCE_FILE_BYTES) {
    // A stream that already errored rejects the cancel; the answer stays "large" either way.
    await content.response.body?.cancel().catch(() => undefined)
    return { ok: false, problem: 'large' }
  }
  // Count the bytes delivered by fetch even if the server omits or understates the length.
  const reader = content.response.body?.getReader()
  if (!reader) return { ok: true, ref: toRef(meta.value), text: '' }
  try {
    const decoder = new TextDecoder()
    let bytes = 0
    let text = ''
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > MAX_RESOURCE_FILE_BYTES) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, problem: 'large' }
      }
      text += decoder.decode(chunk.value, { stream: true })
    }
    return { ok: true, ref: toRef(meta.value), text: text + decoder.decode() }
  } catch {
    return { ok: false, problem: 'unknown' }
  } finally {
    reader.releaseLock()
  }
}

const FOLDER_MIME = 'application/vnd.google-apps.folder'

/** Creates a new folder in My Drive, or inside `parentId` when a parent folder was chosen. */
export async function createDriveFolder(
  api: DriveApi,
  name: string,
  parentId?: string,
): Promise<{ ok: true; id: string; name: string } | { ok: false; problem: Problem }> {
  const metadata = JSON.stringify(parentId ? { name, mimeType: FOLDER_MIME, parents: [parentId] } : { name, mimeType: FOLDER_MIME })
  const created = await call(api, `${DRIVE_FILES}?supportsAllDrives=true&fields=id,name`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: metadata,
  })
  if (!created.ok) return created
  const meta = await parseMeta(created.response)
  return meta ? { ok: true, id: meta.id, name: meta.name } : { ok: false, problem: 'unknown' }
}

/** Creates a new JSON diagram file in My Drive, or inside `parentId` when a folder was chosen. */
export async function createDriveFile(api: DriveApi, name: string, text: string, parentId?: string): Promise<Written> {
  const metadata = JSON.stringify(
    parentId ? { name, mimeType: 'application/json', parents: [parentId] } : { name, mimeType: 'application/json' },
  )
  const boundary = uniqueBoundary(metadata, text)
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n' +
    '\r\n' +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n' +
    '\r\n' +
    `${text}\r\n` +
    `--${boundary}--`

  const created = await call(api, `${DRIVE_UPLOAD}?uploadType=multipart&supportsAllDrives=true&fields=id,name,version`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  if (!created.ok) return created
  const meta = await parseMeta(created.response)
  return meta ? { ok: true, ref: toRef(meta) } : { ok: false, problem: 'unknown' }
}

/**
 * Updates an existing Google Drive file's content. Reads metadata first to see whether the file
 * was trashed or its version moved. Drive v3 cannot make the version check part of the write, so
 * a write that lands between this read and the PATCH is not caught.
 */
export async function updateDriveFile(api: DriveApi, ref: FileRef, text: string, force = false): Promise<Written> {
  const meta = await readMeta(api, ref.id)
  if (!meta.ok) return meta
  if (meta.value.trashed) return { ok: false, problem: 'gone' }
  if (!force && ref.version !== null && meta.value.version !== ref.version) {
    return { ok: false, problem: 'conflict' }
  }

  const updated = await call(
    api,
    `${DRIVE_UPLOAD}/${encodeURIComponent(ref.id)}?uploadType=media&supportsAllDrives=true&fields=id,name,version`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: text,
    },
  )
  if (!updated.ok) return updated
  const next = await parseMeta(updated.response)
  return next ? { ok: true, ref: toRef(next) } : { ok: false, problem: 'unknown' }
}

async function readMeta(api: DriveApi, id: string): Promise<{ ok: true; value: DriveMeta } | { ok: false; problem: Problem }> {
  const res = await call(api, `${DRIVE_FILES}/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,name,version,trashed`)
  if (!res.ok) return res
  const meta = await parseMeta(res.response)
  return meta ? { ok: true, value: meta } : { ok: false, problem: 'unknown' }
}

async function call(api: DriveApi, url: string, init?: RequestInit): Promise<CallResult> {
  const token = await api.token()
  if (token === null) return { ok: false, problem: 'denied' }

  const first = await send(api.fetch, url, init, token)
  if (!first.ok) return first

  if (first.response.status === 401) {
    const fresh = await api.renew()
    if (fresh === null) return { ok: false, problem: 'denied' }
    const retried = await send(api.fetch, url, init, fresh)
    if (!retried.ok) return retried
    return mapStatus(retried.response)
  }

  return mapStatus(first.response)
}

async function send(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit | undefined,
  token: string,
): Promise<{ ok: true; response: Response } | { ok: false; problem: Problem }> {
  const headers = new Headers(init?.headers)
  headers.set('Authorization', `Bearer ${token}`)
  try {
    const response = await fetcher(url, { ...init, headers })
    return { ok: true, response }
  } catch (error) {
    if (error instanceof TypeError) return { ok: false, problem: 'offline' }
    return { ok: false, problem: 'unknown' }
  }
}

const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded'])

async function mapStatus(response: Response): Promise<CallResult> {
  if (response.ok) return { ok: true, response }
  if (response.status === 401) return { ok: false, problem: 'denied' }
  if (response.status === 403) {
    const reason = await errorReason(response)
    return { ok: false, problem: reason && RATE_LIMIT_REASONS.has(reason) ? 'offline' : 'forbidden' }
  }
  if (response.status === 404) return { ok: false, problem: 'notFound' }
  return { ok: false, problem: 'unknown' }
}

async function errorReason(response: Response): Promise<string | null> {
  let parsed: unknown
  try {
    parsed = await response.json()
  } catch {
    return null
  }
  if (!isRecord(parsed) || !isRecord(parsed.error) || !Array.isArray(parsed.error.errors)) return null
  const first: unknown = parsed.error.errors[0]
  return isRecord(first) && isText(first.reason) ? first.reason : null
}

async function parseMeta(response: Response): Promise<DriveMeta | null> {
  let parsed: unknown
  try {
    parsed = await response.json()
  } catch {
    return null
  }
  if (!isRecord(parsed) || !isText(parsed.id) || !isText(parsed.name)) return null
  const version = isText(parsed.version) ? parsed.version : typeof parsed.version === 'number' ? String(parsed.version) : null
  return { id: parsed.id, name: parsed.name, version, trashed: parsed.trashed === true }
}

function toRef(meta: DriveMeta): FileRef {
  return { provider: 'drive', id: meta.id, name: meta.name, version: meta.version }
}

function uniqueBoundary(metadata: string, text: string): string {
  let candidate = `sruja-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  while (metadata.includes(candidate) || text.includes(candidate)) {
    candidate += Math.random().toString(36).slice(2, 6)
  }
  return candidate
}
