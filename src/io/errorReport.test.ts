import { describe, expect, it, vi } from 'vitest'
import { createErrorReporter, stackFramesIn } from './errorReport.ts'

const DSN = 'https://publickey@o1.ingest.us.sentry.io/42'
const LOADED = new Set(['index-Ab_1-x', 'index-a', 'a', 'b'].map((name) => `https://sruja.ai/assets/${name}.js`))
const isLoaded = (url: string) => LOADED.has(url)
const SECRET = 'Payroll-Migration-Secret'

function reporterOn(hostname: string, dsn: string | undefined = DSN) {
  const send = vi.fn<(url: string, body: string) => void>()
  const origin = `https://${hostname}`
  return { send, report: createErrorReporter({ dsn, release: 'abc123', hostname, origin, isLoaded, send }) }
}

function errorWith(message: string, stack: string, name = 'Error'): Error {
  const error = new Error(message)
  error.name = name
  error.stack = stack
  return error
}

const FRAME = '    at save (https://sruja.ai/assets/index-Ab_1-x.js:10:200)'

describe('createErrorReporter', () => {
  it('sends the code, error type, release and own code positions', () => {
    const { report, send } = reporterOn('sruja.ai')
    report('render-crash', errorWith('x is undefined', `TypeError: x is undefined\n${FRAME}`, 'TypeError'))
    const [url, body] = send.mock.calls[0]!
    expect(url).toBe('https://o1.ingest.us.sentry.io/api/42/envelope/?sentry_key=publickey&sentry_version=7')
    const event = JSON.parse(body.split('\n')[2]!)
    expect(Object.keys(event).sort()).toEqual(['environment', 'exception', 'level', 'platform', 'release', 'tags', 'timestamp'])
    expect(event).toMatchObject({ release: 'abc123', environment: 'sruja.ai', tags: { code: 'render-crash' } })
    expect(event.exception.values).toEqual([
      {
        type: 'TypeError',
        value: 'render-crash',
        stacktrace: { frames: [{ filename: 'https://sruja.ai/assets/index-Ab_1-x.js', lineno: 10, colno: 200, in_app: true }] },
      },
    ])
  })

  it('never sends the message, a custom error name, a function name or a page address', () => {
    const { report, send } = reporterOn('sruja.ai')
    const message = `"${SECRET}" failed\n    at https://sruja.ai/assets/${SECRET}.js:1:1`
    const stack = [
      `${SECRET}: ${message}`,
      `    at ${SECRET} (https://sruja.ai/assets/index-a.js:1:2)`,
      `    at https://sruja.ai/#s=abc&k=${SECRET}:3:4`,
      `    at https://sruja.ai/assets/index-a.js?${SECRET}:5:6`,
    ].join('\n')
    const error = errorWith(message, stack, SECRET)
    Object.assign(error, { cause: new Error(SECRET), diagram: SECRET })
    report('uncaught', error)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]!.join('\n')).not.toContain(SECRET)
  })

  it('sends no file name taken from a message that changed after the stack was made', () => {
    const { report, send } = reporterOn('sruja.ai')
    const error = new Error(`bad\n    at https://sruja.ai/assets/${SECRET}.js:1:2`)
    void error.stack
    error.message = 'redacted'
    report('uncaught', error)
    expect(send).not.toHaveBeenCalled()
  })

  it('sends only a known error type when the name changes between reads', () => {
    const { report, send } = reporterOn('sruja.ai')
    const error = errorWith('x', '')
    let reads = 0
    Object.defineProperty(error, 'name', { get: () => ((reads += 1) === 1 ? 'TypeError' : SECRET) })
    report('render-crash', error)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]![1]).not.toContain(SECRET)
  })

  it.each(['localhost', 'sruja-ai.github.io', 'sruja.example.com', 'evil-sruja.ai'])('sends nothing from %s', (hostname) => {
    const { report, send } = reporterOn(hostname)
    report('render-crash', new Error('broken'))
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['', 'not a url', 'https://o1.ingest.us.sentry.io/42'])('sends nothing when the DSN is %j', (dsn) => {
    const { report, send } = reporterOn('sruja.ai', dsn)
    report('render-crash', new Error('broken'))
    expect(send).not.toHaveBeenCalled()
  })

  it('ignores an uncaught error with no Sruja code in its stack, such as one from a browser extension', () => {
    const { report, send } = reporterOn('sruja.ai')
    report('uncaught', errorWith('x', 'Error: x\n    at chrome-extension://abc/assets/index.js:1:2'))
    report('uncaught', 'just text')
    expect(send).not.toHaveBeenCalled()
  })

  it('reports a crash that has no stack', () => {
    const { report, send } = reporterOn('app.sruja.ai')
    report('startup-stopped', null)
    expect(JSON.parse(send.mock.calls[0]![1].split('\n')[2]!).exception.values).toEqual([{ type: 'Error', value: 'startup-stopped' }])
  })

  it('sends a repeated error once and stops after five in one page load', () => {
    const { report, send } = reporterOn('sruja.ai')
    for (let line = 1; line <= 8; line += 1) {
      const error = errorWith('x', `Error: x\n    at https://sruja.ai/assets/index-a.js:${line}:1`)
      report('uncaught', error)
      report('uncaught', error)
    }
    expect(send).toHaveBeenCalledTimes(5)
  })

  it('never throws, even when sending does or the error is hostile', () => {
    const { report, send } = reporterOn('sruja.ai')
    send.mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => report('render-crash', new Error('broken'))).not.toThrow()
    const hostile = new Error('x')
    Object.defineProperty(hostile, 'stack', { get: () => { throw new Error('no stack') } })
    expect(() => report('startup-stopped', hostile)).not.toThrow()
  })
})

describe('stackFramesIn', () => {
  it('reads Firefox and Safari stacks, oldest call first', () => {
    const error = errorWith('x', 'save@https://sruja.ai/assets/a.js:1:2\n@https://sruja.ai/assets/b.js:3:4\n')
    expect(stackFramesIn(error, 'https://sruja.ai', isLoaded).map((frame) => [frame.lineno, frame.colno])).toEqual([[3, 4], [1, 2]])
  })
})
