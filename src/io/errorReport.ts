/*
 * Reports app crashes from the hosted site to Sentry. An error's message can hold a diagram name and the page's
 * address can hold a share link's decryption key, so neither is ever read into a report. Sentry's own SDK collects
 * both by default, along with console output and clicks, which is why it is not used here.
 */

/** What went wrong, as a fixed code. */
export type ErrorCode = 'render-crash' | 'startup-stopped' | 'uncaught'

type StackFrame = { filename: string; lineno: number; colno: number; in_app: true }

type ReporterSettings = {
  dsn: string | undefined
  release: string
  hostname: string
  origin: string
  /** Whether this page has loaded the file at an address. */
  isLoaded: (url: string) => boolean
  send: (url: string, body: string) => void
}

const HOSTED_SITES = new Set(['sruja.ai', 'app.sruja.ai'])
const MAX_REPORTS_PER_PAGE = 5
const MAX_FRAMES = 30

/** An error's name can be set to any text, so only the common built-in ones are sent. */
const KNOWN_ERROR_TYPES = new Set(['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError'])

/**
 * Returns the positions in Sruja's own built files that an error's stack names, oldest call first. A stack can repeat
 * the error's message, whose text could look like a file, so only files this page has loaded are accepted.
 */
export function stackFramesIn(error: unknown, origin: string, isLoaded: (url: string) => boolean): StackFrame[] {
  const stack = error instanceof Error ? error.stack : undefined
  if (typeof stack !== 'string') return []
  const frames: StackFrame[] = []
  for (const line of stack.split('\n')) {
    const [, filename = '', lineno, colno] = /(?:^|[\s(@])(https?:\/\/[^\s()@]+\.js):(\d+):(\d+)\)?$/.exec(line) ?? []
    if (!filename.startsWith(`${origin}/assets/`) || !isLoaded(filename)) continue
    frames.push({ filename, lineno: Number(lineno), colno: Number(colno), in_app: true })
    if (frames.length === MAX_FRAMES) break
  }
  return frames.reverse()
}

/** Returns the address that accepts reports for a DSN, or null when the DSN is missing or malformed. */
function envelopeUrl(dsn: string | undefined): string | null {
  const parts = /^https:\/\/(\w+)@([\w.-]+)\/(\d+)$/.exec(dsn ?? '')
  return parts ? `https://${parts[2]}/api/${parts[3]}/envelope/?sentry_key=${parts[1]}&sentry_version=7` : null
}

/**
 * Returns a function that reports an error. It does nothing without a DSN or away from the hosted site, sends each
 * distinct error once, and never throws.
 */
export function createErrorReporter({ dsn, release, hostname, origin, isLoaded, send }: ReporterSettings): (code: ErrorCode, error: unknown) => void {
  const url = HOSTED_SITES.has(hostname) ? envelopeUrl(dsn) : null
  const reported = new Set<string>()
  return (code, error) => {
    if (!url || reported.size >= MAX_REPORTS_PER_PAGE) return
    try {
      const frames = stackFramesIn(error, origin, isLoaded)
      // Browser extensions throw into the page too. Their errors name none of Sruja's files.
      if (code === 'uncaught' && frames.length === 0) return
      // Read once: a getter could answer differently the second time.
      const name = error instanceof Error ? error.name : ''
      const type = KNOWN_ERROR_TYPES.has(name) ? name : 'Error'
      const newest = frames.at(-1)
      const key = `${code} ${type} ${newest ? `${newest.filename}:${newest.lineno}:${newest.colno}` : ''}`
      if (reported.has(key)) return
      reported.add(key)
      const event = {
        timestamp: Date.now() / 1000,
        platform: 'javascript',
        level: 'error',
        release,
        environment: hostname,
        tags: { code },
        exception: { values: [{ type, value: code, ...(frames.length > 0 && { stacktrace: { frames } }) }] },
      }
      send(url, [{ event_id: crypto.randomUUID().replaceAll('-', '') }, { type: 'event' }, event].map((part) => JSON.stringify(part)).join('\n'))
    } catch {
      // Reporting an error must never cause another one.
    }
  }
}

function sendReport(url: string, body: string): void {
  // keepalive lets the report finish when the reader reloads straight away.
  fetch(url, { method: 'POST', body, keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => undefined)
}

/** Reports an error from this page. */
export const reportAppError = createErrorReporter({
  dsn: import.meta.env.VITE_ERROR_REPORT_DSN as string | undefined,
  release: (import.meta.env.VITE_BUILD_COMMIT as string | undefined) || 'unknown',
  hostname: globalThis.location?.hostname ?? '',
  origin: globalThis.location?.origin ?? '',
  isLoaded: (url) => performance.getEntriesByName(url).length > 0,
  send: sendReport,
})

/** Reports errors that nothing else on the page caught. */
export function reportUncaughtErrors(target: Window): void {
  target.addEventListener('error', (event) => reportAppError('uncaught', event.error))
  target.addEventListener('unhandledrejection', (event) => reportAppError('uncaught', event.reason))
}
