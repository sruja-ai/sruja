import { createServer, request as httpRequest } from 'node:http'
import { expect, it } from 'vitest'
import { toRequest, writeResponse } from './nodeAdapter.ts'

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

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port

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
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
