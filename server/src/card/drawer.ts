import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bareCardPng } from './stock.ts'
import type { CardAnswer, CardRequest } from './worker.ts'

/*
 * The service's side of drawing a card. It never draws itself and never loads the rasteriser: it
 * runs the worker as a child, one at a time on an instance, under a time limit and a memory limit,
 * with a line of at most `maxWaiting` callers behind the one running. When a drawing goes wrong
 * the caller gets the stock card, drawn the same way; when that goes wrong too, the brand's own
 * picture. So a caller always gets a picture, and a fault in drawing never reaches the service.
 */

/** A card as the caller gets it: the PNG, and which of the three pictures it is. */
export type DrawnCard = { png: Buffer; drawn: 'diagram' | 'stock' | 'bare'; peakRssBytes: number }

export type CardDrawerOptions = {
  /** How long one child may take, in milliseconds. */
  timeMs?: number
  /** The most memory one child may hold, in bytes, as the system counts it. Where that cannot be read, the heap limit alone holds. */
  memoryBytes?: number
  /** The most JavaScript heap the child may hold, in MiB: the limit it is started with. */
  heapMiB?: number
  /** The most output read from a child before it is stopped, in bytes. */
  outputCapBytes?: number
  /** How many callers may wait for the one running. One more gets the brand-only picture at once. */
  maxWaiting?: number
  /** How often a running child's memory is read, in milliseconds. */
  pollMs?: number
  /** The worker to run: the real one, unless a test puts another in its place. */
  worker?: string
  execPath?: string
  /** How much memory a process holds, in bytes, or null where that cannot be read. Linux reads it from /proc; a test may answer for it. */
  rssOf?: (pid: number) => number | null
}

/**
 * The limits a card is drawn under, chosen from measurements in the built node:26-slim (aarch64,
 * --cpus=1, --memory=256m --memory-swap=256m) image after clipping connection segments to the
 * drawing area, bounding V8 old space to 48 MiB, and setting MALLOC_ARENA_MAX=2. Across 20 runs
 * each of limit: bytes (light parent and with main.ts loaded) and 20 runs each of 12 blocks with
 * 300 async connections routed to +/-100,000, every run (80/80) drew the diagram: peak RSS was
 * 101.4-130.0 MiB (median 109.4-109.5 MiB on limit: bytes), leaving 30 MiB of headroom under the
 * 160 MiB cap. Slowest draw was 568 ms; timeMs is 10x that rounded up to the next 500 ms (6,000 ms).
 */
export const CARD_LIMITS = { timeMs: 6_000, memoryBytes: 160 * 1024 * 1024, heapMiB: 48 } as const

const OUTPUT_CAP_BYTES = 4 * 1024 * 1024
const MAX_WAITING = 8
const POLL_MS = 50
const WORKER = fileURLToPath(new URL('./worker.ts', import.meta.url))

type Fault = 'time' | 'memory' | 'output' | 'start' | 'crash' | 'refused'
type Outcome = { ok: true; png: Buffer; peakRssBytes: number } | { ok: false; fault: Fault }
type Resolved = Required<CardDrawerOptions>

/** The memory a process holds right now, in bytes, from where Linux keeps it; null where there is none. */
function residentOfLinux(pid: number): number | null {
  try {
    const kilobytes = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1])
    return kilobytes > 0 ? kilobytes * 1024 : null
  } catch {
    return null
  }
}

/** The worker's one line of answer, or null when it is not one. */
function readAnswer(output: string): CardAnswer | null {
  try {
    const answer = JSON.parse(output.split('\n')[0] ?? '') as CardAnswer
    if (answer.ok === true && typeof answer.png === 'string') return answer
    if (answer.ok === false && typeof answer.reason === 'string') return answer
    return null
  } catch {
    return null
  }
}

/** Runs the worker once for `request`: its picture, or the kind of fault that ended it. Never rejects. */
function runChild(request: CardRequest, options: Resolved): Promise<Outcome> {
  let payload: string
  try {
    payload = `${JSON.stringify(request)}\n`
  } catch {
    return Promise.resolve({ ok: false, fault: 'refused' })
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    let fault: Fault | null = null
    let settled = false
    let child: ReturnType<typeof spawn> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let poll: ReturnType<typeof setInterval> | undefined
    const finish = (outcome: Outcome) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (poll !== undefined) clearInterval(poll)
      resolve(outcome)
    }
    const stop = (why: Fault) => {
      fault ??= why
      try {
        child?.kill('SIGKILL')
      } catch {
        // Already exited or never started.
      }
    }
    try {
      // Minimal env prevents native SVG rendering code in the worker from seeing service secrets;
      // MALLOC_ARENA_MAX=2 bounds glibc per-thread arenas (~10 MiB lower peak RSS in Linux containers).
      child = spawn(options.execPath, [`--max-old-space-size=${options.heapMiB}`, options.worker], { stdio: ['pipe', 'pipe', 'pipe'], env: { MALLOC_ARENA_MAX: '2' } })
      // Attach error before touching any stream: on EMFILE/ENFILE Node returns a child without stdout.
      child.on('error', () => finish({ ok: false, fault: 'start' }))
      if (!child.stdout || !child.stdin) {
        stop('start')
        return finish({ ok: false, fault: 'start' })
      }
      timer = setTimeout(() => stop('time'), options.timeMs)
      poll = setInterval(() => {
        const resident = child?.pid === undefined ? null : options.rssOf(child.pid)
        if (resident !== null && resident > options.memoryBytes) stop('memory')
      }, options.pollMs)

      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > options.outputCapBytes) stop('output')
        else chunks.push(chunk)
      })
      // What the child says about itself is never shown to a caller and never reaches a log.
      child.stderr?.resume()
      // A child that went before it read its request ends by itself; that end is the fault.
      child.stdin.on('error', () => {})
      child.on('close', () => {
        if (fault !== null) return finish({ ok: false, fault })
        const answer = readAnswer(Buffer.concat(chunks).toString('utf8'))
        if (answer === null) return finish({ ok: false, fault: 'crash' })
        finish(answer.ok ? { ok: true, png: Buffer.from(answer.png, 'base64'), peakRssBytes: answer.peakRssBytes } : { ok: false, fault: 'refused' })
      })
      child.stdin.end(payload)
    } catch {
      stop('start')
      finish({ ok: false, fault: 'start' })
    }
  })
}

/** A drawer for one instance: `draw` runs the worker for a request and always answers with a picture. */
export type CardDrawer = { draw(request: CardRequest): Promise<DrawnCard> }

// Bun accepts --max-old-space-size but does not enforce the V8 limit. Resolve Node
// in the parent so the worker can still start with an empty environment except MALLOC_ARENA_MAX.
declare const Bun: { which(name: string): string | null }
const cardRuntime = typeof Bun === 'undefined' ? process.execPath : Bun.which('node')

/** Draw in a separate, heap-limited process. Missing runtimes use the existing bare-card fallback. */
export function cardDrawer(options: CardDrawerOptions = {}): CardDrawer {
  const resolved: Resolved = {
    timeMs: options.timeMs ?? CARD_LIMITS.timeMs,
    memoryBytes: options.memoryBytes ?? CARD_LIMITS.memoryBytes,
    heapMiB: options.heapMiB ?? CARD_LIMITS.heapMiB,
    outputCapBytes: options.outputCapBytes ?? OUTPUT_CAP_BYTES,
    maxWaiting: options.maxWaiting ?? MAX_WAITING,
    pollMs: options.pollMs ?? POLL_MS,
    worker: options.worker ?? WORKER,
    execPath: options.execPath ?? cardRuntime ?? '',
    rssOf: options.rssOf ?? residentOfLinux,
  }
  // The line: each caller waits for the one before it, and lets the next go when done.
  let line: Promise<void> = Promise.resolve()
  let active = 0
  const bare = (): DrawnCard => ({ png: bareCardPng(), drawn: 'bare', peakRssBytes: 0 })

  return {
    async draw(request) {
      if (active >= 1 + resolved.maxWaiting) return bare()
      active++
      let release!: () => void
      const before = line
      line = new Promise<void>((setFree) => {
        release = setFree
      })
      try {
        await before
        const drawn = await runChild(request, resolved)
        if (drawn.ok) return { png: drawn.png, drawn: request.stock ? 'stock' : 'diagram', peakRssBytes: drawn.peakRssBytes }
        const stock = await runChild({ stock: true, diagram: request.diagram, author: request.author }, resolved)
        return stock.ok ? { png: stock.png, drawn: 'stock', peakRssBytes: stock.peakRssBytes } : bare()
      } finally {
        release()
        active--
      }
    },
  }
}
