import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import { addressOf, toRequest, writeResponse } from './nodeAdapter.ts'

/*
 * The adapter is tried out on a real HTTP server on this machine: what a caller sends becomes a web Request, and a web
 * Response is written back the way a browser expects.
 */

async function speaking(serve: (req: IncomingMessage, res: ServerResponse) => Promise<void> | void): Promise<{
  ask(path: string, init?: RequestInit): Promise<Response>
  stop: () => Promise<void>
}> {
  const server = createServer((req, res) => {
    void Promise.resolve(serve(req, res)).catch(() => {
      res.statusCode = 500
      res.end()
    })
  })
  server.listen(0)
  await once(server, 'listening')
  const { port } = server.address() as { port: number }
  return {
    ask: (path, init) => fetch(`http://127.0.0.1:${port}${path}`, init),
    stop: async () => {
      server.close()
      await once(server, 'close')
    },
  }
}

describe('turning a Node request into a web one', () => {
  it('carries the method, the path and the headers', async () => {
    const line = await speaking(async (req, res) => {
      const request = toRequest(req)
      await writeResponse(
        res,
        new Response(JSON.stringify({ method: request.method, path: new URL(request.url).pathname, edit: request.headers.get('X-Sruja-Edit') }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    })

    const back = await line.ask('/s/abcdefghijklmnop', { method: 'PUT', headers: { 'X-Sruja-Edit': 'w'.repeat(43) } })
    expect(await back.json()).toEqual({ method: 'PUT', path: '/s/abcdefghijklmnop', edit: 'w'.repeat(43) })
    await line.stop()
  })

  it('reads a body that is sent, in one piece or as it streams', async () => {
    const line = await speaking(async (req, res) => {
      const request = toRequest(req)
      const bytes = new Uint8Array(await request.arrayBuffer())
      await writeResponse(res, new Response(JSON.stringify({ length: bytes.length, first: bytes[0] })))
    })

    const one = await line.ask('/s/abcdefghijklmnop', { method: 'PUT', body: new Uint8Array([1, 2, 3, 4]) })
    expect(await one.json()).toEqual({ length: 4, first: 1 })

    const many = await line.ask('/s/abcdefghijklmnop', {
      method: 'PUT',
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([9]))
          controller.enqueue(new Uint8Array([8, 7]))
          controller.close()
        },
      }),
      duplex: 'half',
    } as RequestInit)
    expect(await many.json()).toEqual({ length: 3, first: 9 })
    await line.stop()
  })

  it('gives nothing to read for a get or an options', async () => {
    const line = await speaking(async (req, res) => {
      const request = toRequest(req)
      await writeResponse(res, new Response(JSON.stringify({ body: request.body === null })))
    })

    expect(await (await line.ask('/config')).json()).toEqual({ body: true })
    expect(await (await line.ask('/config', { method: 'OPTIONS' })).json()).toEqual({ body: true })
    await line.stop()
  })

  it('writes a body, and the status and headers, back to the caller', async () => {
    const line = await speaking(async (_req, res) => {
      await writeResponse(
        res,
        new Response(JSON.stringify({ error: 'word' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
        }),
      )
    })

    const back = await line.ask('/s/abcdefghijklmnop', { method: 'PUT', body: 'hi' })
    expect(back.status).toBe(403)
    expect(back.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await back.json()).toEqual({ error: 'word' })
    await line.stop()
  })

  it('writes a body that is streamed', async () => {
    const line = await speaking(async (_req, res) => {
      await writeResponse(
        res,
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('seal'))
              controller.close()
            },
          }),
          { headers: { 'Content-Type': 'application/octet-stream' } },
        ),
      )
    })

    expect(await (await line.ask('/s/abcdefghijklmnop')).text()).toBe('seal')
    await line.stop()
  })

  it('writes nothing at all when the response has no body', async () => {
    const line = await speaking(async (_req, res) => {
      await writeResponse(res, new Response(null, { status: 204 }))
    })

    const back = await line.ask('/s/abcdefghijklmnop', { method: 'DELETE' })
    expect(back.status).toBe(204)
    expect(await back.text()).toBe('')
    await line.stop()
  })

  it('keeps signal unaborted for normal requests and aborts when a client disconnects mid-handler', async () => {
    let normalAborted: boolean | undefined
    let abortedPromise!: Promise<boolean>
    let releaseHandler!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseHandler = resolve
    })

    const server = createServer((req, res) => {
      const webReq = toRequest(req, res)
      if (req.url === '/normal') {
        void webReq.text().then(async () => {
          normalAborted = webReq.signal.aborted
          await writeResponse(res, new Response('ok'))
        })
        return
      }
      abortedPromise = new Promise<boolean>((resolve) => {
        webReq.signal.addEventListener('abort', () => resolve(true), { once: true })
        setTimeout(() => resolve(webReq.signal.aborted), 1500)
      })
      void gate.then(() => {
        if (!res.writableEnded) res.end()
      })
    })
    server.listen(0)
    await once(server, 'listening')
    const { port } = server.address() as { port: number }

    try {
      const normalRes = await fetch(`http://127.0.0.1:${port}/normal`, { method: 'POST', body: '{"hello":true}' })
      expect(await normalRes.text()).toBe('ok')
      expect(normalAborted).toBe(false)

      await new Promise<void>((resolve) => {
        const req = httpRequest({ host: '127.0.0.1', port, path: '/disconnect', method: 'POST' })
        req.on('error', () => {})
        req.write('{"partial":true}')
        req.end()
        setTimeout(() => {
          req.destroy()
          resolve()
        }, 40)
      })

      expect(await abortedPromise).toBe(true)
    } finally {
      releaseHandler()
      server.close()
      await once(server, 'close')
    }
  })
})

describe('where a request came from', () => {
  const asking = (headers: Record<string, string>): IncomingMessage => ({ headers }) as IncomingMessage

  it('takes the right-most name in X-Forwarded-For, which is the one Google’s front end adds', () => {
    expect(addressOf(asking({ 'x-forwarded-for': '198.51.100.1, 203.0.113.7' }))).toBe('203.0.113.7')
  })

  it('takes a single name when that is all there is', () => {
    expect(addressOf(asking({ 'x-forwarded-for': '203.0.113.7' }))).toBe('203.0.113.7')
  })

  it('says nothing when nothing was forwarded', () => {
    expect(addressOf(asking({}))).toBe('')
  })

  it('ignores what a caller named before Google’s own entry, however far the chain goes', () => {
    expect(addressOf(asking({ 'x-forwarded-for': 'spoofed, also-spoofed, 203.0.113.7' }))).toBe('203.0.113.7')
  })
})
