import { createHash } from 'node:crypto'
import { access, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isRecord } from '../../../src/model/guards.ts'
import { InputError } from '../readInput.ts'

/*
 * The editor the link serves: the standalone build as the packed command carries it, beside the
 * command itself. It is read once, whole, into memory from a list made at packaging time, so a
 * request never names a file on disk: what is not on the list is simply not served.
 */

/** The folder holding the editor beside the command, and the list of its files made when it was packaged. */
export const EDITOR_FOLDER = 'editor'
export const EDITOR_LIST = 'files.json'

/** The mark the served page carries. The page code acts on a pairing code only when it finds this, so the hosted site never does. */
export const LOCAL_LINK_META = '<meta name="sruja-local-link" content="" />'

export type EditorFile = { bytes: Buffer; type: string }

export type EditorFiles = {
  /** Every file by the path it is asked for, without its leading slash. */
  files: Map<string, EditorFile>
  /** The page as it is served, with the link's mark in its head. */
  page: string
  /** The Content-Security-Policy every answer carries, with hashes for the page's own inline script. */
  policy: string
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.wasm': 'application/wasm',
}

/** Whether a list entry is a plain path inside the packaged folder: no root, no parent, no other drive. */
const insideFolder = (path: string): boolean =>
  path !== '' && !path.startsWith('/') && !path.includes('\\') && !path.includes('\0') && !path.includes(':') && !path.split('/').includes('..')

/** The list made at packaging time, or an InputError saying there is none beside this command. */
async function readList(folder: string): Promise<string[]> {
  let raw: string
  try {
    raw = await readFile(join(folder, EDITOR_LIST), 'utf8')
  } catch {
    throw new InputError(`no editor is packaged beside this command (${EDITOR_FOLDER}/${EDITOR_LIST} is missing): use the packed command`)
  }
  const parsed: unknown = JSON.parse(raw)
  const files = isRecord(parsed) ? parsed.files : undefined
  if (!Array.isArray(files) || !files.every((path) => typeof path === 'string')) throw new InputError(`${EDITOR_LIST}: does not list the editor's files`)
  for (const path of files) {
    if (!insideFolder(path)) throw new InputError(`${EDITOR_LIST}: names a path outside the packaged folder`)
  }
  return [...new Set(files as string[])].sort()
}

/** Reads the packaged editor in `folder` whole. Throws InputError when the list is missing, names a path outside the folder, or a file is missing. */
export async function loadEditorFiles(folder: string): Promise<EditorFiles> {
  const files = new Map<string, EditorFile>()
  for (const path of await readList(folder)) {
    const bytes = await readFile(join(folder, path)).catch(() => {
      throw new InputError(`the packaged editor is incomplete: ${path} cannot be read`)
    })
    files.set(path, { bytes, type: TYPES[extname(path)] ?? 'application/octet-stream' })
  }
  const page = files.get('index.html')
  if (page === undefined) throw new InputError('the packaged editor has no index.html')
  const html = new TextDecoder('utf-8', { fatal: true }).decode(page.bytes)
  if (!html.includes('<head>')) throw new InputError('the packaged editor page has no <head> to carry the link mark')
  const marked = html.replace('<head>', `<head>\n    ${LOCAL_LINK_META}`)
  files.set('index.html', { bytes: Buffer.from(marked, 'utf8'), type: page.type })
  return { files, page: marked, policy: contentSecurityPolicy(marked) }
}

/**
 * The policy every answer of the link carries. Scripts load only from the page's own files and
 * from inline blocks named by hash, so text from a diagram cannot run as one; eval is allowed,
 * because the editor compiles its schema validators at run time and would not start without it.
 * Styles may be inline, since the canvas sets them at run time. Nothing is fetched from another
 * address, nothing is framed, and the page is framed by nobody.
 */
export function contentSecurityPolicy(html: string): string {
  const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
  // An end tag is `</script` followed by whitespace, a slash or `>`, as the HTML tokenizer reads it: whitespace and even attributes may come before the `>`,
  // while `</scripting>` is text inside the script and does not end it.
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script(?:[\s/][^>]*>|>)/gi)]
    .filter(([, attrs]) => !/\bsrc\s*=/i.test(attrs ?? ''))
    .map(([, , body]) => hash(body ?? ''))
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-eval'${scripts.length > 0 ? ` ${scripts.join(' ')}` : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The editor packaged beside the command that runs. Throws InputError from a checkout, which holds the command as source and packages no editor. */
export async function packagedEditor(base: URL = new URL(import.meta.url)): Promise<EditorFiles> {
  return await loadEditorFiles(fileURLToPath(new URL(`./${EDITOR_FOLDER}/`, base)))
}

/** Whether an editor is packaged beside the command that runs, which a checkout does not have. */
export const hasPackagedEditor = (base: URL = new URL(import.meta.url)): Promise<boolean> =>
  access(new URL(`./${EDITOR_FOLDER}/`, base)).then(() => true, () => false)
