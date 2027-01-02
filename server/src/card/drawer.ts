import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bareCardPng } from './stock.ts'
import type { CardAnswer, CardDrawing, CardRequest } from './worker.ts'

/*
 * The service's side of drawing a card. It never draws itself and never loads the rasteriser: it
 * runs the worker as a child, one at a time on an instance, under a time limit and a memory limit,
 * with a line of at most `maxWaiting` callers behind the one running. When a drawing goes wrong
 * the caller gets the stock card, drawn the same way; when that goes wrong too, the brand's own
 * picture. So a caller always gets a picture, and a fault in drawing never reaches the service.
 */

/** A card as the caller gets it: the PNG, and which of the three pictures it is. */
export type DrawnCard = { png: Buffer; drawn: 'diagram' | 'stock' | 'bare'; peakRssBytes: number }

/** The limits a card is drawn under. */
export type CardDrawerOptions = {
  /** How long one child may take, in milliseconds. */
  timeMs?: number
  /** How long a caller may wait in the queue before getting the bare card, in milliseconds. */
  queueWaitMs?: number
  /** The most memory one child may hold, in bytes, as the system counts it. Where that cannot be read, the heap limit alone holds. */
  memoryBytes?: number
  /** The most memory an animated preview's child may hold, in bytes: its twenty-four frames peak above a card. */
  previewMemoryBytes?: number
  /** The most JavaScript heap the child may hold, in MiB: the limit it is started with. */
  heapMiB?: number
  /** The most output read from a child before it is stopped, in bytes. */
  outputCapBytes?: number
  /** The most bytes allowed in a stored card PNG before falling back to stock or bare. */
  maxPngBytes?: number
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
 * --cpus=1 and --cpus=0.5, --memory=256m --memory-swap=256m) image after clipping connection
 * segments to the drawing area, bounding V8 old space to 48 MiB, and setting MALLOC_ARENA_MAX=2.
 * Peak RSS stayed 101.4-130.0 MiB under the 160 MiB cap. Under the #1541 recheck, slowest draws
 * were ~2.0 s at 1 CPU and ~4.4 s at 0.5 CPU, so timeMs (6,000 ms) gives roughly 3x margin at
 * 1 CPU (not 10x). An animated Slack preview's twenty-four frames peak above a card, so
 * previewMemoryBytes gives that child its own allowance below the 256 MiB container.
 */
export const CARD_LIMITS = { timeMs: 6_000, memoryBytes: 160 * 1024 * 1024, heapMiB: 48, previewMemoryBytes: 224 * 1024 * 1024 } as const

/** Maximum PNG byte size stored for a showcase card; larger renders fall back to stock or bare. */
export const CARD_MAX_PNG_BYTES = 300_000
/** Maximum time a caller waits behind the running child before falling back to bare. */
export const CARD_QUEUE_WAIT_MS = 12_000

const OUTPUT_CAP_BYTES = 4 * 1024 * 1024
const MAX_WAITING = 8
const POLL_MS = 50
const WORKER = fileURLToPath(new URL('./worker.ts', import.meta.url))

type Fault = 'time' | 'memory' | 'output' | 'start' | 'crash' | 'refused' | 'aborted'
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
function runChild(request: CardRequest, options: Resolved, signal?: AbortSignal): Promise<Outcome> {
  if (signal?.aborted) return Promise.resolve({ ok: false, fault: 'aborted' })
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
    const onAbort = () => stop('aborted')
    const finish = (outcome: Outcome) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (poll !== undefined) clearInterval(poll)
      signal?.removeEventListener('abort', onAbort)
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
      signal?.addEventListener('abort', onAbort, { once: true })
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

/** A preview as the caller gets it: the PNG, and the most memory the child that drew it held. */
export type DrawnPreview = { png: Buffer; peakRssBytes: number }

/**
 * A drawer for one instance. `draw` runs the worker for a card request and always answers with a picture.
 * `preview` runs it for a Slack preview on the same line, so cards and previews never run two children at
 * once, and answers with the picture or nothing: a preview has no stand-in.
 */
export type CardDrawer = {
  draw(request: CardDrawing, callOptions?: { signal?: AbortSignal }): Promise<DrawnCard>
  preview(diagramJson: string, callOptions?: { signal?: AbortSignal; animated?: boolean }): Promise<DrawnPreview | undefined>
}

// Bun accepts --max-old-space-size but does not enforce the V8 limit. Resolve Node
// in the parent so the worker can still start with an empty environment except MALLOC_ARENA_MAX.
declare const Bun: { which(name: string): string | null }
const cardRuntime = typeof Bun === 'undefined' ? process.execPath : Bun.which('node')

/** Draw in a separate, heap-limited process. Missing runtimes use the existing bare-card fallback. */
export function cardDrawer(options: CardDrawerOptions = {}): CardDrawer {
  const resolved: Resolved = {
    timeMs: options.timeMs ?? CARD_LIMITS.timeMs,
    queueWaitMs: options.queueWaitMs ?? CARD_QUEUE_WAIT_MS,
    memoryBytes: options.memoryBytes ?? CARD_LIMITS.memoryBytes,
    previewMemoryBytes: options.previewMemoryBytes ?? CARD_LIMITS.previewMemoryBytes,
    heapMiB: options.heapMiB ?? CARD_LIMITS.heapMiB,
    outputCapBytes: options.outputCapBytes ?? OUTPUT_CAP_BYTES,
    maxPngBytes: options.maxPngBytes ?? CARD_MAX_PNG_BYTES,
    maxWaiting: options.maxWaiting ?? MAX_WAITING,
    pollMs: options.pollMs ?? POLL_MS,
    worker: options.worker ?? WORKER,
    execPath: options.execPath ?? cardRuntime ?? '',
    rssOf: options.rssOf ?? residentOfLinux,
  }
  type Waiter = { start: () => void }
  let running = false
  const queue: Waiter[] = []
  const bare = (): DrawnCard => ({ png: bareCardPng(), drawn: 'bare', peakRssBytes: 0 })
  const withinCap = (png: Buffer) => png.byteLength > 0 && png.byteLength <= resolved.maxPngBytes

  const acquireSlot = (signal?: AbortSignal): Promise<boolean> => {
    if (signal?.aborted) return Promise.resolve(false)
    if (!running) {
      running = true
      return Promise.resolve(true)
    }
    if (queue.length >= resolved.maxWaiting) return Promise.resolve(false)
    return new Promise<boolean>((resolve) => {
      let settled = false
      const waiter: Waiter = {
        start: () => {
          if (settled) return
          settled = true
          clearTimeout(waitTimer)
          signal?.removeEventListener('abort', onCancel)
          resolve(true)
        },
      }
      const onCancel = () => {
        if (settled) return
        settled = true
        clearTimeout(waitTimer)
        signal?.removeEventListener('abort', onCancel)
        const at = queue.indexOf(waiter)
        if (at !== -1) queue.splice(at, 1)
        resolve(false)
      }
      const waitTimer = setTimeout(onCancel, resolved.queueWaitMs)
      signal?.addEventListener('abort', onCancel, { once: true })
      queue.push(waiter)
    })
  }

  const releaseSlot = () => {
    const next = queue.shift()
    if (next) next.start()
    else running = false
  }

  return {
    async draw(request, callOptions) {
      const signal = callOptions?.signal
      const gotSlot = await acquireSlot(signal)
      if (!gotSlot) return bare()
      try {
        const drawn = await runChild(request, resolved, signal)
        if (drawn.ok && withinCap(drawn.png)) {
          return { png: drawn.png, drawn: request.stock ? 'stock' : 'diagram', peakRssBytes: drawn.peakRssBytes }
        }
        if (signal?.aborted) return bare()
        const stock = await runChild({ stock: true, diagram: request.diagram, author: request.author }, resolved, signal)
        return stock.ok && withinCap(stock.png) ? { png: stock.png, drawn: 'stock', peakRssBytes: stock.peakRssBytes } : bare()
      } finally {
        releaseSlot()
      }
    },
    async preview(diagramJson, callOptions) {
      const signal = callOptions?.signal
      if (!(await acquireSlot(signal))) return undefined
      try {
        // Not held to a card's picture size cap: a preview keeps the size it had before the worker drew it. An
        // animated preview's twenty-four frames peak above a card's draw, so its child holds its own allowance.
        const limits = callOptions?.animated === true ? { ...resolved, memoryBytes: resolved.previewMemoryBytes } : resolved
        const drawn = await runChild({ kind: 'slack-preview', diagramJson, animated: callOptions?.animated === true }, limits, signal)
        return drawn.ok && drawn.png.byteLength > 0 ? { png: drawn.png, peakRssBytes: drawn.peakRssBytes } : undefined
      } finally {
        releaseSlot()
      }
    },
  }
}
