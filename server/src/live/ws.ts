import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'

/*
 * A WebSocket server for the one thing the live sessions need: short text messages both ways, within a bound. Node
 * has a WebSocket client but no server, and this is less than a library adds to the image: the handshake, the frames of
 * RFC 6455 with every client frame masked, text only, no extensions, the control frames and a close. It sits behind
 * `LiveTransport`, so a library could take its place without the sessions noticing.
 *
 * Nothing here knows a token: a message is text, and the sessions read it. A frame past the bound is refused by its
 * length before its payload is read into memory.
 */

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const OP = { continuation: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 } as const

export type LiveTransport = {
  /** Sends one text message. Nothing is sent once the socket is closing. */
  send(text: string): void
  /** Says goodbye with a code, and ends the socket once the other side answers or `closeGraceMs` passes. */
  close(code: number, reason?: string): void
  /** Ends the socket at once. */
  destroy(): void
  /** Bytes written and not yet sent. */
  pending(): number
}

export type TransportEvents = { onMessage(text: string): void; onClose(): void }

export type TransportOptions = {
  /** The most one message may hold. */
  maxPayload: number
  /** The most text frames one message may be cut into. */
  maxFragments: number
  /** How often a ping is sent, to find a socket that is gone. */
  pingMs: number
  /** Nothing heard for this long ends the socket. */
  idleMs: number
  /** How long a close waits for its answer. */
  closeGraceMs: number
}

class ProtocolError extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

type Frame = { fin: boolean; opcode: number; payload: Buffer }

/** Reads whole frames out of the bytes so far. A frame the protocol refuses throws at once. */
class FrameReader {
  private readonly maxPayload: number
  private buffer: Buffer = Buffer.alloc(0)

  constructor(maxPayload: number) {
    this.maxPayload = maxPayload
  }

  push(chunk: Buffer): Frame[] {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk])
    const frames: Frame[] = []
    for (;;) {
      const frame = this.next()
      if (!frame) return frames
      frames.push(frame)
    }
  }

  private next(): Frame | null {
    const bytes = this.buffer
    if (bytes.length < 2) return null
    const fin = (bytes[0]! & 0x80) !== 0
    const opcode = bytes[0]! & 0x0f
    // No extension was agreed to, so a reserved bit is a protocol error.
    if ((bytes[0]! & 0x70) !== 0) throw new ProtocolError(1002, 'a reserved bit is set')
    const masked = (bytes[1]! & 0x80) !== 0
    let length = bytes[1]! & 0x7f
    let offset = 2
    // A control frame is whole and short.
    if (opcode >= 8 && (!fin || length > 125)) throw new ProtocolError(1002, 'a control frame is fragmented or long')
    if (length === 126) {
      if (bytes.length < 4) return null
      length = bytes.readUInt16BE(2)
      offset = 4
    } else if (length === 127) {
      if (bytes.length < 10) return null
      const big = bytes.readBigUInt64BE(2)
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new ProtocolError(1009, 'too large')
      length = Number(big)
      offset = 10
    }
    // The length is known before the payload arrives, so nothing past the bound is ever read into memory.
    if (length > this.maxPayload) throw new ProtocolError(1009, 'too large')
    // A client masks every frame it sends and a server masks none: the other way round is a protocol error.
    if (!masked) throw new ProtocolError(1002, 'the frame is not masked')
    const start = offset + 4
    if (bytes.length < start + length) return null
    const key = bytes.subarray(offset, start)
    const payload = Buffer.from(bytes.subarray(start, start + length))
    for (let at = 0; at < payload.length; at++) payload[at] = payload[at]! ^ key[at & 3]!
    this.buffer = bytes.subarray(start + length)
    return { fin, opcode, payload }
  }
}

/** One server frame: unmasked, with the shortest length that holds it. */
function encode(opcode: number, payload: Buffer): Buffer {
  const length = payload.length
  const head = length < 126 ? Buffer.from([0x80 | opcode, length]) : length < 65536 ? Buffer.from([0x80 | opcode, 126, length >> 8, length & 255]) : Buffer.alloc(10)
  if (length >= 65536) {
    head[0] = 0x80 | opcode
    head[1] = 127
    head.writeBigUInt64BE(BigInt(length), 2)
  }
  return Buffer.concat([head, payload])
}

/** The codes a close frame may carry. 1004, 1005, 1006 and 1015 are for the ends alone, never on the wire. */
const isCloseCode = (code: number): boolean => (code >= 1000 && code <= 1003) || (code >= 1007 && code <= 1011) || (code >= 3000 && code <= 4999)

class SocketTransport implements LiveTransport {
  private readonly socket: Duplex
  private readonly events: TransportEvents
  private readonly options: TransportOptions
  private readonly reader: FrameReader
  private readonly decoder = new TextDecoder('utf-8', { fatal: true })
  private readonly ping: NodeJS.Timeout
  private grace: NodeJS.Timeout | undefined
  /** The message under way, when a client cut one into fragments: its pieces, how many, and how many bytes so far. */
  private fragments: Buffer[] = []
  private fragmentBytes = 0
  private state: 'open' | 'closing' | 'closed' = 'open'
  private lastSeen = Date.now()

  constructor(socket: Duplex, head: Buffer, events: TransportEvents, options: TransportOptions) {
    this.socket = socket
    this.events = events
    this.options = options
    this.reader = new FrameReader(options.maxPayload)
    socket.on('data', (chunk: Buffer) => this.received(chunk))
    socket.on('error', () => this.destroy())
    socket.on('end', () => this.destroy())
    socket.on('close', () => this.finish())
    this.ping = setInterval(() => this.tick(), options.pingMs)
    this.ping.unref()
    if (head.length > 0) this.received(head)
  }

  private tick(): void {
    if (this.state !== 'open') return
    if (Date.now() - this.lastSeen > this.options.idleMs) {
      this.destroy()
      return
    }
    this.socket.write(encode(OP.ping, Buffer.alloc(0)))
  }

  private received(chunk: Buffer): void {
    if (this.state === 'closed') return
    this.lastSeen = Date.now()
    try {
      for (const frame of this.reader.push(chunk)) this.handle(frame)
    } catch (error) {
      this.fail(error)
    }
  }

  /** Closes with the protocol's own word for what went wrong. */
  private fail(error: unknown): void {
    const code = error instanceof ProtocolError ? error.code : 1002
    this.close(code, error instanceof ProtocolError ? error.message : 'protocol error')
  }

  private handle(frame: Frame): void {
    switch (frame.opcode) {
      case OP.close:
        return this.closedBy(frame.payload)
      case OP.ping:
        if (this.state === 'open') this.socket.write(encode(OP.pong, frame.payload))
        return
      case OP.pong:
        return
      case OP.binary:
        throw new ProtocolError(1003, 'binary is not spoken here')
      case OP.text:
        if (this.fragments.length > 0) throw new ProtocolError(1002, 'a fragmented message is under way')
        if (frame.fin) return this.deliver(frame.payload)
        this.fragments = [frame.payload]
        this.fragmentBytes = frame.payload.length
        return
      case OP.continuation: {
        if (this.fragments.length === 0) throw new ProtocolError(1002, 'nothing to continue')
        // The length runs and the fragments are counted as they come: a message is bounded before its last piece,
        // and the pieces are joined once, at the end, not again for every piece.
        this.fragmentBytes += frame.payload.length
        if (this.fragmentBytes > this.options.maxPayload) throw new ProtocolError(1009, 'too large')
        if (this.fragments.length >= this.options.maxFragments) throw new ProtocolError(1009, 'too many fragments')
        this.fragments.push(frame.payload)
        if (!frame.fin) return
        const whole = Buffer.concat(this.fragments)
        this.fragments = []
        this.fragmentBytes = 0
        return this.deliver(whole)
      }
      default:
        throw new ProtocolError(1002, 'an opcode nobody knows')
    }
  }

  private deliver(bytes: Buffer): void {
    let text: string
    try {
      text = this.decoder.decode(bytes)
    } catch {
      throw new ProtocolError(1007, 'not UTF-8')
    }
    this.events.onMessage(text)
  }

  private closedBy(payload: Buffer): void {
    let code = 1000
    if (payload.length === 1) throw new ProtocolError(1002, 'a close code cut short')
    if (payload.length >= 2) {
      code = payload.readUInt16BE(0)
      if (!isCloseCode(code)) throw new ProtocolError(1002, 'a close code nobody may send')
      try {
        this.decoder.decode(payload.subarray(2))
      } catch {
        throw new ProtocolError(1007, 'not UTF-8')
      }
    }
    if (this.state === 'open') this.writeClose(code)
    this.destroy()
  }

  private writeClose(code: number, reason = ''): void {
    const why = Buffer.from(reason).subarray(0, 123)
    const payload = Buffer.alloc(2 + why.length)
    payload.writeUInt16BE(code, 0)
    why.copy(payload, 2)
    this.socket.write(encode(OP.close, payload))
  }

  send(text: string): void {
    if (this.state !== 'open') return
    this.socket.write(encode(OP.text, Buffer.from(text)))
  }

  close(code: number, reason = ''): void {
    if (this.state !== 'open') return
    this.state = 'closing'
    this.writeClose(code, reason)
    this.grace = setTimeout(() => this.destroy(), this.options.closeGraceMs)
    this.grace.unref()
  }

  destroy(): void {
    if (this.state === 'closed') return
    this.finish()
    this.socket.destroy()
  }

  private finish(): void {
    if (this.state === 'closed') return
    this.state = 'closed'
    clearInterval(this.ping)
    if (this.grace !== undefined) clearTimeout(this.grace)
    this.events.onClose()
  }

  pending(): number {
    return this.socket.writableLength
  }
}

/**
 * Answers an upgrade that is a WebSocket's. Returns the transport once the handshake is written, or the status to
 * refuse it with: anything but a GET with the key and version of RFC 6455.
 */
export function upgradeWebSocket(req: IncomingMessage, socket: Duplex, head: Buffer, events: TransportEvents, options: TransportOptions): LiveTransport | number {
  const key = req.headers['sec-websocket-key']
  if (req.method !== 'GET' || req.headers.upgrade?.toLowerCase() !== 'websocket' || typeof key !== 'string' || key === '' || req.headers['sec-websocket-version'] !== '13') return 400
  const accept = createHash('sha1').update(key + GUID).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  return new SocketTransport(socket, head, events, options)
}

/** Answers an upgrade with a refusal, and ends the socket: a request that is not switched has nothing more coming. */
export function refuseUpgrade(socket: Duplex, status: number): void {
  const why: Record<number, string> = { 400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found' }
  socket.end(`HTTP/1.1 ${status} ${why[status] ?? 'Refused'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
}
