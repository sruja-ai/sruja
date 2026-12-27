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
  send: (url: string, body: string) => void
}

const HOSTED_SITES = new Set(['sruja.ai', 'app.sruja.ai'])
const MAX_REPORTS_PER_PAGE = 5
const MAX_FRAMES = 30

/** An error's name can be set to any text, so only the built-in ones are sent. */
const KNOWN_ERROR_TYPES = new Set(['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError'])

/** Returns the positions in Sruja's own built files that an error's stack names, oldest call first. */
export function stackFramesIn(error: unknown, origin: string): StackFrame[] {
  if (!(error instanceof Error) || typeof error.stack !== 'string') return []
  // Chrome starts the stack with the message, whose lines could look like stack lines.
  const messageAt = error.message ? error.stack.indexOf(error.message) : -1
  const calls = messageAt < 0 ? error.stack : error.stack.slice(messageAt + error.message.length)
  const frames: StackFrame[] = []
  for (const line of calls.split('\n')) {
    const address = /(?:^|[\s(@])(https?:\/\/[^\s()@]+):(\d+):(\d+)\)?$/.exec(line)
    if (!address) continue
    const [, filename = '', lineno, colno] = address
    if (!filename.startsWith(`${origin}/assets/`) || !/^[\w.-]+\.js$/.test(filename.slice(`${origin}/assets/`.length))) continue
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
export function createErrorReporter({ dsn, release, hostname, origin, send }: ReporterSettings): (code: ErrorCode, error: unknown) => void {
  const url = HOSTED_SITES.has(hostname) ? envelopeUrl(dsn) : null
  const reported = new Set<string>()
  return (code, error) => {
    if (!url || reported.size >= MAX_REPORTS_PER_PAGE) return
    try {
      const frames = stackFramesIn(error, origin)
      // Browser extensions throw into the page too. Their errors name none of Sruja's files.
      if (code === 'uncaught' && frames.length === 0) return
      const type = error instanceof Error && KNOWN_ERROR_TYPES.has(error.name) ? error.name : 'Error'
      const newest = frames.at(-1)
      const key = `${code} ${type} ${newest ? `${newest.filename}:${newest.lineno}:${newest.colno}` : ''}`
      if (reported.has(key)) return
      reported.add(key)
      const eventId = crypto.randomUUID().replaceAll('-', '')
      const event = {
        event_id: eventId,
        timestamp: Date.now() / 1000,
        platform: 'javascript',
        level: 'error',
        release,
        environment: hostname,
        tags: { code },
        fingerprint: ['{{ default }}', code],
        exception: { values: [{ type, value: code, ...(frames.length > 0 && { stacktrace: { frames } }) }] },
      }
      send(url, [{ event_id: eventId }, { type: 'event' }, event].map((part) => JSON.stringify(part)).join('\n'))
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
  send: sendReport,
})

/** Reports errors that nothing else on the page caught. */
export function reportUncaughtErrors(target: Window): void {
  target.addEventListener('error', (event) => reportAppError('uncaught', event.error))
  target.addEventListener('unhandledrejection', (event) => reportAppError('uncaught', event.reason))
}
