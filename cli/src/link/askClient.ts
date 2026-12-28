import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { isRecord } from '../../../src/model/guards.ts'
import { CANCEL_GRACE_MS, MAX_ASK_MESSAGE_BYTES, MAX_PROGRESS_CHARS } from './limits.ts'

/*
 * A client the link runs for an Ask: one bounded turn, from a prompt and a JSON schema to one
 * reply of that shape. The contract is provider-neutral, so a second client can take the same
 * request. The one client here is Codex in its documented non-interactive mode, `codex exec`:
 * one process per turn, JSON Lines on stdout, read-only by default, and ending the process ends
 * the turn. See docs/security/mcp.md for what leaves the machine.
 */

/** What a turn is given: the prompt, and the JSON Schema its final message must satisfy. */
export type AskRequest = { prompt: string; schema: Record<string, unknown> }

/** The reply of a turn. A proposal is not trusted: whoever asked checks its patch before holding it. */
export type AskReply = { kind: 'answer' | 'proposal' | 'refused'; answer?: string; proposal?: unknown; reason?: string }

/** What a turn says while it runs: a line of what the client did, and the tokens a completed turn used. */
export type AskEvent = { type: 'progress'; text: string } | { type: 'usage'; inputTokens: number; outputTokens: number }

export type AskRun = {
  /** The reply when the turn completes. Rejects with AskFailed, AskMalformed, AskOversized or AskCancelled. */
  reply: Promise<AskReply>
  /** Ends the turn now. The reply is rejected as cancelled, whatever the process prints afterwards. */
  cancel(): void
}

export type AskClient = {
  /** The client's name, as the page shows it before the person sends. */
  readonly name: string
  /** What the client may reach beyond what the prompt carries: where it runs and under what sandbox. */
  readonly access: string
  run(request: AskRequest, onEvent: (event: AskEvent) => void): AskRun
  /** Ends any running turn and removes what the client wrote. */
  close(): void
}

/** The turn ended without a reply: the client failed, or is not signed in. The message may quote the client's stderr. */
export class AskFailed extends Error {
  override name = 'AskFailed'
}
/** The client's final message was not the reply shape. Nothing of it is passed on. */
export class AskMalformed extends Error {
  override name = 'AskMalformed'
}
/** The client's final message was over the cap, so it was not read whole. */
export class AskOversized extends Error {
  override name = 'AskOversized'
}
/** The turn was cancelled, by the person or by a stop, before it replied. */
export class AskCancelled extends Error {
  override name = 'AskCancelled'
}

/** The least of a spawned process the client needs, so a test can stand one in. */
export type Spawned = {
  stdin: { write(chunk: string): boolean; end(): void; on?(event: 'error', listener: (err: Error) => void): unknown }
  stdout: AsyncIterable<Buffer | string>
  stderr?: AsyncIterable<Buffer | string>
  on(event: 'error', listener: (err: Error) => void): unknown
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown
  kill(signal?: NodeJS.Signals): boolean
}

export type Spawner = (command: string, args: readonly string[], options: { cwd: string }) => Spawned

const spawnProcess: Spawner = (command, args, options) => spawn(command, [...args], { cwd: options.cwd, stdio: ['pipe', 'pipe', 'pipe'] })

/** The reply in a final message, or a refusal of it. Nothing of a message that is not the shape is kept. */
export function askReplyOf(text: string): AskReply {
  if (Buffer.byteLength(text) > MAX_ASK_MESSAGE_BYTES) throw new AskOversized('the client\u2019s answer was over the limit, so it was not read')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new AskMalformed('the client\u2019s answer was not JSON')
  }
  if (!isRecord(parsed)) throw new AskMalformed('the client\u2019s answer was not one JSON object')
  const { kind, answer, proposal, reason } = parsed
  if (kind !== 'answer' && kind !== 'proposal' && kind !== 'refused') throw new AskMalformed('the client\u2019s answer did not say what it is')
  if (kind === 'answer' && typeof answer !== 'string') throw new AskMalformed('an answer carried no text')
  if (kind === 'proposal' && !isRecord(proposal)) throw new AskMalformed('a proposal carried no patch')
  // The strict reply shape says null for what is not there: that is taken as absent.
  if (answer !== undefined && answer !== null && typeof answer !== 'string') throw new AskMalformed('the answer text was not text')
  if (reason !== undefined && reason !== null && typeof reason !== 'string') throw new AskMalformed('the reason was not text')
  if (proposal !== undefined && proposal !== null && !isRecord(proposal)) throw new AskMalformed('the proposal was not one JSON object')
  return { kind, ...(typeof answer === 'string' ? { answer } : {}), ...(isRecord(proposal) ? { proposal } : {}), ...(typeof reason === 'string' ? { reason } : {}) }
}

/** One line of what the client is doing, from an item it started, or null for one that says nothing to the person. */
function progressOf(item: unknown): string | null {
  if (!isRecord(item)) return null
  const words = (value: unknown) => (typeof value === 'string' ? value.slice(0, MAX_PROGRESS_CHARS) : '')
  switch (item.type) {
    case 'command_execution':
      return `Running: ${words(item.command)}`
    case 'mcp_tool_call':
      return `Calling ${words(item.server)}.${words(item.tool)}`
    case 'web_search':
      return `Searching: ${words(item.query)}`
    case 'file_change':
      return 'Changing files'
    default:
      return null
  }
}

/**
 * The Codex client: `codex exec` once per turn, with the prompt on stdin so no process argument
 * carries the diagram, the session not kept, and a read-only sandbox. `spawner` stands in for the
 * process in a test.
 */
export function codexExecClient({ cwd, spawner = spawnProcess }: { cwd: string; spawner?: Spawner }): AskClient {
  // The schema is written once per turn, to a folder only this user can read.
  const folder = mkdtempSync(join(tmpdir(), 'sruja-ask-'))
  const schemaPath = join(folder, 'schema.json')
  const running = new Set<() => void>()
  let isClosed = false

  return {
    name: 'Codex',
    access: `Codex runs in ${cwd}, in a read-only sandbox, with your Codex sign-in. It may read files there, and each turn is billed to your account.`,
    run({ prompt, schema }, onEvent) {
      if (isClosed) throw new AskCancelled('the client was closed')
      writeFileSync(schemaPath, JSON.stringify(schema), { mode: 0o600 })
      const child = spawner('codex', ['exec', '--ignore-user-config', '--json', '--ephemeral', '--sandbox', 'read-only', '--skip-git-repo-check', '-C', cwd, '--output-schema', schemaPath, '-'], { cwd })
      const turn = { exited: false, stdoutDone: false, code: null as number | null, settled: false, lastMessage: null as string | null, failure: null as string | null, stderr: '' }
      let resolveReply!: (reply: AskReply) => void
      let rejectReply!: (error: Error) => void
      const reply = new Promise<AskReply>((resolve, reject) => {
        resolveReply = resolve
        rejectReply = reject
      })
      const refuse = (error: Error): void => {
        turn.settled = true
        running.delete(cancel)
        rejectReply(error)
      }
      // Settled once the process is gone and its output is read whole, so the last message is the last one printed.
      const settle = (): void => {
        if (turn.settled || !turn.exited || !turn.stdoutDone) return
        turn.settled = true
        running.delete(cancel)
        if (turn.failure !== null) return refuse(new AskFailed(turn.failure))
        if (turn.code !== 0) return refuse(new AskFailed(`codex exec ended with ${turn.code === null ? 'a signal' : `code ${turn.code}`}${turn.stderr === '' ? '' : `: ${turn.stderr}`}`))
        if (turn.lastMessage === null) return refuse(new AskFailed('codex exec ended without an answer'))
        try {
          resolveReply(askReplyOf(turn.lastMessage))
        } catch (error) {
          rejectReply(error instanceof Error ? error : new AskMalformed('the client\u2019s answer could not be read'))
        }
      }
      const cancel = (): void => {
        if (turn.settled) return
        refuse(new AskCancelled('the turn was cancelled'))
        child.kill('SIGTERM')
        const kill = setTimeout(() => { if (!turn.exited) child.kill('SIGKILL') }, CANCEL_GRACE_MS)
        kill.unref()
      }
      running.add(cancel)
      child.on('error', () => {
        if (!turn.settled) refuse(new AskFailed('Could not start Codex. Check that the CLI is installed.'))
      })
      child.stdin.on?.('error', () => {
        if (turn.settled) return
        refuse(new AskFailed('The Codex input stream closed.'))
        child.kill('SIGTERM')
      })

      void (async () => {
        const decoder = new StringDecoder('utf8')
        let rest = ''
        try {
          for await (const chunk of child.stdout) {
            if (turn.settled) break
            if (Buffer.byteLength(rest) + Buffer.byteLength(chunk) > MAX_ASK_MESSAGE_BYTES * 4) {
              refuse(new AskOversized('The client emitted an oversized event.'))
              child.kill('SIGTERM')
              break
            }
            rest += typeof chunk === 'string' ? chunk : decoder.write(chunk)
            let at = rest.indexOf('\n')
            while (at >= 0) {
              const line = rest.slice(0, at)
              rest = rest.slice(at + 1)
              at = rest.indexOf('\n')
              let event: unknown
              try {
                event = JSON.parse(line)
              } catch {
                continue
              }
              if (!isRecord(event)) continue
              if (event.type === 'item.completed' && isRecord(event.item) && event.item.type === 'agent_message' && typeof event.item.text === 'string') turn.lastMessage = event.item.text
              else if (event.type === 'item.started') {
                const text = progressOf(event.item)
                if (text !== null) onEvent({ type: 'progress', text })
              } else if (event.type === 'turn.completed' && isRecord(event.usage)) {
                onEvent({ type: 'usage', inputTokens: whole(event.usage.input_tokens), outputTokens: whole(event.usage.output_tokens) })
              } else if (event.type === 'turn.failed') turn.failure = isRecord(event.error) && typeof event.error.message === 'string' ? event.error.message : 'the turn failed'
              else if (event.type === 'error') turn.failure = typeof event.message === 'string' ? event.message : 'the turn failed'
            }
          }
        } catch {
          // A stream that broke off ends the turn by the process's exit, which says how.
        }
        turn.stdoutDone = true
        settle()
      })()
      void (async () => {
        if (child.stderr === undefined) return
        const decoder = new StringDecoder('utf8')
        try {
          for await (const chunk of child.stderr) turn.stderr = (turn.stderr + (typeof chunk === 'string' ? chunk : decoder.write(chunk))).slice(-500)
        } catch {
          // Diagnostics are a courtesy: without them the exit code still says it failed.
        }
      })()
      child.on('exit', (code) => {
        turn.exited = true
        turn.code = code
        settle()
      })
      child.stdin.write(prompt)
      child.stdin.end()
      return { reply, cancel }
    },
    close() {
      if (isClosed) return
      isClosed = true
      for (const cancel of [...running]) cancel()
      rmSync(folder, { recursive: true, force: true })
    },
  }
}

function whole(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}
