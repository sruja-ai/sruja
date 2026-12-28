import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { connect, type Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openSocket } from '../../test/liveWorld.ts'
import { refuseUpgrade, upgradeWebSocket, type LiveTransport, type TransportEvents, type TransportOptions } from './ws.ts'

/*
 * The socket itself, as RFC 6455 has it: the handshake, text frames masked by the client, control frames, and the
 * refusals. Raw sockets send what a browser never would; Node's own client sends what it would.
 */

const KEY = 'c3J1amEtaXMtbGl2ZQ=='
const ORIGIN = 'https://app.example'
const OPTIONS: TransportOptions = { maxPayload: 1024, maxFragments: 8, pingMs: 40, idleMs: 150, closeGraceMs: 80 }

/** Resolves once `ready` holds, asking for a moment rather than sleeping a fixed time: a slow machine is not a failure. */
async function waitFor(ready: () => boolean, ms = 2000): Promise<void> {
  const until = Date.now() + ms
  while (!ready()) {
    if (Date.now() > until) throw new Error('not ready in time')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

type Frame = { opcode: number; payload: Buffer }
type Raw = { socket: Socket; data: Buffer; cursor: number; pending: Frame[]; closed: Promise<void>; send(...parts: Buffer[]): void; next(kind?: 'any' | 'not-ping'): Promise<Frame> }

/** A masked client frame: a text frame unless told otherwise. */
function mask(text: string | Buffer, opcode = 1, fin = true): Buffer {
  const payload = Buffer.from(text)
  const key = Buffer.from([1, 2, 3, 4])
  const head = Buffer.alloc(payload.length < 126 ? 2 : 4)
  head[0] = (fin ? 0x80 : 0) | opcode
  head[1] = 0x80 | (payload.length < 126 ? payload.length : 126)
  if (payload.length >= 126) head.writeUInt16BE(payload.length, 2)
  return Buffer.concat([head, key, Buffer.from(payload.map((byte, at) => byte ^ key[at & 3]!))])
}

/** A masked close frame with a code, as a browser sends when its page calls `close`. */
const closeFrame = (code = 1000) => mask(Buffer.from([code >> 8, code & 255]), 8)

/** Reads the whole server frames in a raw client's bytes from its cursor, and moves the cursor past them. */
function take(raw: Raw) {
  const frames: Frame[] = []
  let at = raw.cursor
  while (at + 2 <= raw.data.length) {
    let length = raw.data[at + 1]! & 0x7f
    let offset = at + 2
    if (length === 126) {
      if (raw.data.length < offset + 2) break
      length = raw.data.readUInt16BE(offset)
      offset += 2
    }
    if (raw.data.length < offset + length) break
    frames.push({ opcode: raw.data[at]! & 0x0f, payload: Buffer.from(raw.data.subarray(offset, offset + length)) })
    at = offset + length
  }
  raw.cursor = at
  raw.pending.push(...frames)
}

const collect = (raw: Raw, chunk: Buffer) => {
  raw.data = Buffer.concat([raw.data, chunk])
  take(raw)
}

/** A raw client that has done the handshake, or the status line it got instead. */
async function handshake(port: number, headers: Record<string, string> = {}): Promise<Raw | string> {
  const lines = { Host: 'share.example', Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': KEY, 'Sec-WebSocket-Version': '13', Origin: ORIGIN, ...headers }
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(`GET /s/live000000000001/live HTTP/1.1\r\n${Object.entries(lines).map(([name, value]) => `${name}: ${value}`).join('\r\n')}\r\n\r\n`))
    const got: Buffer[] = []
    let settled = false
    socket.on('data', (data: Buffer) => {
      got.push(data)
      if (settled) return
      const text = Buffer.concat(got).toString('latin1')
      const end = text.indexOf('\r\n\r\n')
      if (end === -1) return
      settled = true
      const status = text.split('\r\n')[0]!
      const rest = Buffer.concat(got).subarray(end + 4)
      if (status !== 'HTTP/1.1 101 Switching Protocols') {
        socket.destroy()
        resolve(status)
        return
      }
      const raw: Raw = {
        socket, data: rest, cursor: 0, pending: [], closed: new Promise((one) => socket.on('close', one)), send: (...parts) => socket.write(Buffer.concat(parts)),
        next: (kind: 'any' | 'not-ping' = 'not-ping') => new Promise((one, none) => {
          const look = () => {
            take(raw)
            const at = raw.pending.findIndex((frame) => kind === 'any' || frame.opcode !== 9)
            if (at === -1) return false
            clearTimeout(timer)
            socket.removeListener('data', look)
            one(raw.pending.splice(at, 1)[0]!)
            return true
          }
          const timer = setTimeout(() => {
            socket.removeListener('data', look)
            none(new Error(`no frame: ${raw.data.toString('hex')}`))
          }, 2000)
          if (!look()) socket.on('data', look)
        }),
      }
      take(raw)
      socket.on('data', (chunk: Buffer) => collect(raw, chunk))
      resolve(raw)
    })
    socket.on('error', () => {})
    setTimeout(() => (settled ? undefined : reject(new Error('no answer to the handshake'))), 2000).unref()
  })
}

describe('the WebSocket transport', () => {
  let server: ReturnType<typeof createServer>
  let port: number
  let events: TransportEvents
  let transport: LiveTransport | number | undefined
  const messages: string[] = []
  const closed: number[] = []
  beforeEach(async () => {
    messages.length = 0
    closed.length = 0
    events = { onMessage: (text) => messages.push(text), onClose: () => closed.push(1) }
    server = createServer()
    server.on('upgrade', (req, socket, head) => {
      transport = upgradeWebSocket(req, socket as Duplex, head, events, OPTIONS)
      if (typeof transport === 'number') refuseUpgrade(socket as Duplex, transport)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  })
  afterEach(async () => {
    if (transport && typeof transport !== 'number') transport.destroy()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('answers a good handshake, and refuses one without what it needs', async () => {
    expect(typeof (await handshake(port))).toBe('object')
    expect(await handshake(port, { 'Sec-WebSocket-Key': '' })).toBe('HTTP/1.1 400 Bad Request')
    expect(await handshake(port, { 'Sec-WebSocket-Version': '8' })).toBe('HTTP/1.1 400 Bad Request')
    expect(await handshake(port, { Upgrade: 'other' })).toBe('HTTP/1.1 400 Bad Request')
  })

  it('reads masked text frames and fragmented ones, answers a ping, and echoes a close', async () => {
    const raw = (await handshake(port)) as Raw
    raw.send(mask('hello'), mask('he', 1, false), mask('ll', 0, false), mask('o!', 0, true))
    // A character split across two fragments is one character once the message is whole.
    raw.send(mask(Buffer.from([0x68, 0xc3]), 1, false), mask(Buffer.from([0xa9]), 0, true))
    // A message exactly at the bound is a message.
    raw.send(mask('x'.repeat(1024)))
    // So is one cut into exactly as many fragments as are allowed.
    raw.send(mask('a', 1, false), ...Array.from({ length: 6 }, () => mask('b', 0, false)), mask('c', 0, true))
    await waitFor(() => messages.length >= 5)
    expect(messages.map((one) => one.length)).toEqual(['hello'.length, 'hello!'.length, 2, 1024, 8])
    expect(messages.slice(0, 3)).toEqual(['hello', 'hello!', 'hé'])
    expect(messages[4]).toBe('abbbbbbc')
    raw.send(mask('ping!', 9))
    expect(await raw.next()).toEqual({ opcode: 10, payload: Buffer.from('ping!') })
    raw.send(closeFrame(1000))
    expect((await raw.next()).payload.readUInt16BE(0)).toBe(1000)
    await raw.closed
    expect(closed).toEqual([1])
  })

  it('closes with the protocol codes for what a client may not send', async () => {
    const cases: [Buffer[], number][] = [
      [[Buffer.from([0x81, 0x02, 0x68, 0x69])], 1002], // unmasked
      [[Buffer.from([0xc1, 0x80, 1, 2, 3, 4])], 1002], // a reserved bit: an extension this service did not agree to
      [[Buffer.from([0x09, 0x80, 1, 2, 3, 4])], 1002], // a fragmented control frame
      [[Buffer.from([0x83, 0x80, 1, 2, 3, 4])], 1002], // a reserved opcode
      [[Buffer.from([0x80, 0x80, 1, 2, 3, 4])], 1002], // a continuation with nothing to continue
      [[mask('a', 1, true), mask('b', 0, true)], 1002], // the same
      [[mask('a', 1, false), mask('b', 1, true)], 1002], // a new text frame inside a fragmented one
      [[Buffer.from([0x82, 0x81, 1, 2, 3, 4, 0x68])], 1003], // binary
      [[Buffer.from([0x81, 0x82, 1, 2, 3, 4, 0xff ^ 1, 0xfe ^ 2])], 1007], // not UTF-8
      [[Buffer.from([0x81, 0x82, 1, 2, 3, 4, 0xc2, 0x2a])], 1007], // a two-byte character cut short
      [[mask(Buffer.from([0x68, 0xc3]), 1, false), mask(Buffer.from([0x28]), 0, true)], 1007], // the same, across fragments
      [[mask('x'.repeat(1025))], 1009], // a payload past the bound
      [[mask('x'.repeat(600), 1, false), mask('x'.repeat(600), 0, true)], 1009], // a fragmented message past the bound
      [[mask('x'.repeat(400), 1, false), mask('x'.repeat(400), 0, false), mask('x'.repeat(400), 0, true)], 1009], // the same, found as the length runs before any joining
      [[...Array.from({ length: 9 }, () => mask('x', 0, false)), mask('y', 0, true)].map((one, at) => (at === 0 ? mask('x', 1, false) : one)), 1009], // more fragments than are allowed
      [[Buffer.from([0x81, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 2, 3, 4])], 1009], // a length no one can hold
      [[Buffer.from([0x88, 0x81, 1, 2, 3, 4, 0])], 1002], // a close frame with one payload byte
      [[mask(Buffer.from([0x03, 0xed]), 8)], 1002], // a close code the protocol keeps for itself (1005)
      [[mask(Buffer.from([0x03, 0xe7]), 8)], 1002], // a close code below the range (999)
      [[mask(Buffer.from([0x13, 0x88]), 8)], 1002], // a close code above the range (5000)
      [[mask(Buffer.from([0x03, 0xe8]), 8)], 1000], // 1000 is echoed
      [[Buffer.from([0x88, 0x83, 1, 2, 3, 4, 0x03 ^ 1, 0xe8 ^ 2, 0xfc ^ 3])], 1007], // a close reason that is not UTF-8
    ]
    for (const [index, [parts, code]] of cases.entries()) {
      const raw = (await handshake(port)) as Raw
      raw.send(...parts)
      const named = parts.map((one) => one.toString('hex')).join(' ')
      const close = await raw.next().catch((error: Error) => { throw new Error(`case ${index} (${named}): ${error.message}`) })
      expect(close.opcode, named).toBe(8)
      expect(close.payload.readUInt16BE(0), named).toBe(code)
      await raw.closed
    }
  })

  it('closes from its side with the code and reason given, ending the socket once answered or after a moment', async () => {
    const answers = (await handshake(port)) as Raw
    const t = transport as LiveTransport
    t.close(4000, 'ended')
    const close = await answers.next()
    expect(close.opcode).toBe(8)
    expect(close.payload.readUInt16BE(0)).toBe(4000)
    expect(close.payload.subarray(2).toString()).toBe('ended')
    answers.send(closeFrame(4000))
    await answers.closed
    expect(closed).toEqual([1])

    const silent = (await handshake(port)) as Raw
    const t2 = transport as LiveTransport
    t2.close(4001)
    await silent.closed
    expect(closed).toEqual([1, 1])
    expect(t2.pending()).toBe(0)
    t2.close(4002)
    t2.send('nothing')
    expect(t2.pending()).toBe(0)
  })

  it('ends a socket that goes silent past the idle time, and keeps one that answers pings', async () => {
    const silent = (await handshake(port)) as Raw
    await silent.closed
    expect(closed).toEqual([1])

    const alert = (await handshake(port)) as Raw
    for (let i = 0; i < 5; i++) {
      const ping = await alert.next('any')
      expect(ping.opcode).toBe(9)
      alert.send(mask(ping.payload, 10))
    }
    expect(closed).toEqual([1])
    expect(messages).toEqual([])
  })

  it('talks with Node’s own client: messages both ways, then a close with its code and reason', async () => {
    const ws = openSocket(`ws://127.0.0.1:${port}/s/live000000000001/live`, ORIGIN)
    const got: string[] = []
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve()
      ws.onerror = () => reject(new Error('refused'))
    })
    ws.onmessage = (event) => got.push(String(event.data))
    ws.send('{"type":"start"}')
    ws.send('x'.repeat(700))
    ws.send('y'.repeat(700))
    await waitFor(() => messages.length >= 3)
    expect(messages.map((one) => one.length)).toEqual([16, 700, 700])
    ;(transport as LiveTransport).send('{"type":"started"}')
    await waitFor(() => got.length >= 1)
    expect(got).toEqual(['{"type":"started"}'])
    const end = new Promise<{ code: number; reason: string }>((resolve) => { ws.onclose = (event) => resolve({ code: event.code, reason: event.reason }) })
    ;(transport as LiveTransport).close(4000, 'ended')
    expect(await end).toEqual({ code: 4000, reason: 'ended' })
    expect(closed).toEqual([1])
  })
})
