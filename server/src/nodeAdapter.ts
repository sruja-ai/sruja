import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

/*
 * Turns a Node request into a web Request and writes the web Response back. No framework: about the whole shape of a
 * request is already in Node's own types.
 */

export function toRequest(req: IncomingMessage, res?: ServerResponse): Request {
  const method = req.method ?? 'GET'
  const url = `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one)
  }

  let signal: AbortSignal | undefined
  if (res) {
    const controller = new AbortController()
    const onClose = () => {
      // Only abort when the response closes before finishing; req.on('close') fires as soon as the body finishes reading.
      if (!res.writableEnded) controller.abort()
    }
    res.once('close', onClose)
    res.once('finish', () => res.off('close', onClose))
    signal = controller.signal
  }

  const bodyless = method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
  return new Request(url, {
    method,
    headers,
    ...(signal ? { signal } : {}),
    ...(bodyless ? {} : { body: Readable.toWeb(req) as ReadableStream, duplex: 'half' as const }),
  })
}

export async function writeResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status
  response.headers.forEach((value, name) => {
    res.setHeader(name, value)
  })
  if (!response.body) {
    res.end()
    return
  }
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    res.write(Buffer.from(value))
  }
  res.end()
}

/**
 * Where a request came from, as Cloud Run's front end records it: the right-most entry of `X-Forwarded-For`. Google's
 * front end appends the real client address there; anything earlier can be named by the caller. This has to be checked
 * on the deployed service (Task 7) before it is trusted in production.
 */
export function addressOf(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for']
  const chain = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded ?? '').split(',')
  return chain[chain.length - 1]?.trim() ?? ''
}
