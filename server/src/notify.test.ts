import { createServer } from 'node:http'
import type { RequestListener, Server } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import { chatPoster } from './notify.ts'
import type { Post } from './notify.ts'

/*
 * The poster behind `NOTIFY`, tried with a stand-in for `fetch`, and with two servers on this machine: a channel that
 * answers a post by sending it somewhere else, and the somewhere else.
 */

const listen = (answer: RequestListener) =>
  new Promise<Server>((resolve) => {
    const server = createServer(answer)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
const where = (server: Server) => `http://127.0.0.1:${(server.address() as { port: number }).port}/`
const close = (server: Server) => new Promise((resolve) => server.close(resolve))

describe('the poster that tells a chat channel', () => {
  it('posts the text as JSON, does not go on from the answer, and gives up after a time', async () => {
    const post = vi.fn<Post>(async () => new Response(null, { status: 204 }))

    expect(await chatPoster(post).post('https://hooks.slack.com/services/A/B', 'Checkout v2')).toBe(true)

    const [url, options] = post.mock.calls[0]!
    expect(url).toBe('https://hooks.slack.com/services/A/B')
    expect(options.method).toBe('POST')
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(options.body).toBe(JSON.stringify({ text: 'Checkout v2' }))
    expect(options.redirect).toBe('manual')
    expect(options.signal).toBeInstanceOf(AbortSignal)
  })

  it('counts anything but a 2xx, and a request that fails, as a channel that did not hear', async () => {
    const asking = (answer: () => Promise<Response>) => chatPoster(vi.fn<Post>(answer)).post('https://channel.example/', 'text')

    expect(await asking(async () => new Response(null, { status: 302 }))).toBe(false)
    expect(await asking(async () => new Response(null, { status: 500 }))).toBe(false)
    expect(await asking(async () => { throw new Error('no answer') })).toBe(false)
  })

  it('is not sent on to where a channel says to go', async () => {
    let elsewhere = 0
    const other = await listen((_request, response) => {
      elsewhere++
      response.end('you are here')
    })
    const channel = await listen((_request, response) => {
      response.writeHead(302, { Location: where(other) })
      response.end()
    })
    try {
      expect(await chatPoster().post(where(channel), 'text')).toBe(false)
      expect(elsewhere).toBe(0)
    } finally {
      await close(channel)
      await close(other)
    }
  })
})
