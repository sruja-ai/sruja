import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { AskCancelled, AskFailed, AskMalformed, AskOversized, codexExecClient } from './askClient.ts'
import type { AskEvent, Spawned } from './askClient.ts'

/*
 * The Codex client against a stand-in for the process: the JSON Lines the documented
 * `codex exec --json` emits, with no real Codex and no provider call.
 */

/** A stand-in for one spawned process, which prints its lines once `start` is called. */
function fakeProcess(lines: readonly string[], exit: { code: number | null; signal: NodeJS.Signals | null } = { code: 0, signal: null }) {
  const stdout = new PassThrough()
  const fake = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout,
    killed: [] as NodeJS.Signals[],
    kill: (signal: NodeJS.Signals) => {
      fake.killed.push(signal)
      return true
    },
    written: '',
    start: () => {
      for (const line of lines) stdout.write(`${line}\n`)
      stdout.end()
      fake.emit('exit', exit.code, exit.signal)
      fake.emit('close', exit.code, exit.signal)
    },
  })
  fake.stdin.on('data', (chunk: Buffer) => (fake.written += chunk.toString()))
  return fake as unknown as Spawned & { killed: NodeJS.Signals[]; written: string; start: () => void }
}

/** A spawner that hands out `fake` and has it print at once, as a short turn would. */
const printing = (fake: ReturnType<typeof fakeProcess>) => {
  const calls: { command: string; args: readonly string[]; options: { cwd: string } }[] = []
  const spawner = (command: string, args: readonly string[], options: { cwd: string }) => {
    calls.push({ command, args, options })
    queueMicrotask(() => fake.start())
    return fake
  }
  return { spawner, calls }
}

const cwd = await mkdtemp(join(tmpdir(), 'sruja-ask-client-'))
afterEach(async () => {
  await rm(cwd, { recursive: true, force: true })
})

const schema = { type: 'object', properties: { kind: { type: 'string' } }, required: ['kind'] }
const message = (text: string) => JSON.stringify({ type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text } })
const completed = () => JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 24763, cached_input_tokens: 24448, output_tokens: 122, reasoning_output_tokens: 0 } })
const started = JSON.stringify({ type: 'thread.started', thread_id: '0199a213' })
const noEvents = () => undefined

describe('the Codex client', () => {
  it('runs codex exec once per turn with the schema and the prompt, read-only and without keeping the session', async () => {
    const fake = fakeProcess([started, message('{"kind":"answer","answer":"Use an event."}'), completed()])
    const { spawner, calls } = printing(fake)
    const client = codexExecClient({ cwd, spawner })

    expect(await client.run({ prompt: 'Question: how?', schema }, noEvents).reply).toEqual({ kind: 'answer', answer: 'Use an event.' })
    expect(calls).toHaveLength(1)
    const call = calls[0]!
    expect(call.command).toBe('codex')
    expect(call.options.cwd).toBe(cwd)
    const { args } = call
    expect(args[0]).toBe('exec')
    for (const flag of ['--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only']) expect(args, flag).toContain(flag)
    expect(args[args.indexOf('-C') + 1]).toBe(cwd)
    // The prompt goes in on stdin, so no process argument carries the diagram.
    expect(args.at(-1)).toBe('-')
    expect(fake.written).toBe('Question: how?')
    // The schema is written to a file, since the command takes a path, and the file goes with the client.
    const schemaPath = args[args.indexOf('--output-schema') + 1]!
    expect(JSON.parse(await readFile(schemaPath, 'utf8'))).toEqual(schema)
    client.close()
    expect(existsSync(schemaPath)).toBe(false)
  })

  it('tells the person what it is and what it may reach', () => {
    const client = codexExecClient({ cwd, spawner: printing(fakeProcess([])).spawner })
    expect(client.name).toBe('Codex')
    expect(client.access).toContain(cwd)
    expect(client.access).toContain('read-only')
    client.close()
  })

  it('reports what the turn does as progress, and the tokens it used', async () => {
    const fake = fakeProcess([
      started,
      JSON.stringify({ type: 'item.started', item: { id: 'item_1', type: 'command_execution', command: 'bash -lc ls architecture', status: 'in_progress' } }),
      JSON.stringify({ type: 'item.completed', item: { id: 'item_1', type: 'command_execution', command: 'bash -lc ls architecture', status: 'completed', exit_code: 0 } }),
      JSON.stringify({ type: 'item.completed', item: { id: 'item_2', type: 'reasoning', text: 'Thinking…' } }),
      JSON.stringify({ type: 'item.started', item: { id: 'item_3', type: 'mcp_tool_call', server: 'sruja', tool: 'review_questions', arguments: {} } }),
      message('{"kind":"answer","answer":"Done."}'),
      completed(),
    ])
    const events: AskEvent[] = []
    const client = codexExecClient({ cwd, spawner: printing(fake).spawner })
    await client.run({ prompt: 'p', schema }, (event) => events.push(event)).reply
    expect(events).toEqual([
      { type: 'progress', text: 'Running: bash -lc ls architecture' },
      { type: 'progress', text: 'Calling sruja.review_questions' },
      { type: 'usage', inputTokens: 24763, outputTokens: 122 },
    ])
    client.close()
  })

  it('keeps the last agent message, not an earlier one', async () => {
    const fake = fakeProcess([started, message('Let me look.'), message('{"kind":"answer","answer":"The last word."}'), completed()])
    const client = codexExecClient({ cwd, spawner: printing(fake).spawner })
    expect(await client.run({ prompt: 'p', schema }, noEvents).reply).toEqual({ kind: 'answer', answer: 'The last word.' })
    client.close()
  })

  it('reads the strict reply shape, where what is not there is null and a patch is a JSON string', async () => {
    const patch = { patchVersion: 1, operations: [{ op: 'update', target: 'connection', id: 'read', changes: { props: { retries: 0 } } }] }
    const fake = fakeProcess([started, message(JSON.stringify({ kind: 'proposal', answer: null, reason: null, proposal: { patch: JSON.stringify(patch), reason: 'Why', source: { file: 'a.ts', line: 12 } } })), completed()])
    const client = codexExecClient({ cwd, spawner: printing(fake).spawner })
    expect(await client.run({ prompt: 'p', schema }, noEvents).reply).toEqual({ kind: 'proposal', proposal: { patch: JSON.stringify(patch), reason: 'Why', source: { file: 'a.ts', line: 12 } } })
    client.close()
  })

  it('fails when the turn fails, and when the process ends without one', async () => {
    const failing = fakeProcess([started, JSON.stringify({ type: 'turn.failed', error: { message: 'rate limited' } })])
    const client = codexExecClient({ cwd, spawner: printing(failing).spawner })
    await expect(client.run({ prompt: 'p', schema }, noEvents).reply).rejects.toMatchObject({ name: 'AskFailed' })
    client.close()

    const silent = fakeProcess([], { code: 1, signal: null })
    const quiet = codexExecClient({ cwd, spawner: printing(silent).spawner })
    await expect(quiet.run({ prompt: 'p', schema }, noEvents).reply).rejects.toBeInstanceOf(AskFailed)
    quiet.close()
  })

  it('refuses a final message that is not the reply shape, or too large, rather than passing it on', async () => {
    for (const text of ['not json', '[]', '{"kind":"other"}', '{"kind":"answer"}', '{"kind":"refused","reason":5}']) {
      const fake = fakeProcess([started, message(text), completed()])
      const client = codexExecClient({ cwd, spawner: printing(fake).spawner })
      await expect(client.run({ prompt: 'p', schema }, noEvents).reply, text).rejects.toBeInstanceOf(AskMalformed)
      client.close()
    }
    const big = fakeProcess([started, message(JSON.stringify({ kind: 'answer', answer: 'x'.repeat(100_000) })), completed()])
    const client = codexExecClient({ cwd, spawner: printing(big).spawner })
    await expect(client.run({ prompt: 'p', schema }, noEvents).reply).rejects.toBeInstanceOf(AskOversized)
    client.close()
  })

  it('cancels by ending the process, and never answers afterwards', async () => {
    const fake = fakeProcess([started, message('{"kind":"answer","answer":"late"}'), completed()])
    const client = codexExecClient({ cwd, spawner: () => fake })
    const run = client.run({ prompt: 'p', schema }, noEvents)
    run.cancel()
    await expect(run.reply).rejects.toBeInstanceOf(AskCancelled)
    expect(fake.killed).toEqual(['SIGTERM'])
    // What the process prints after that changes nothing.
    fake.start()
    await new Promise((resolve) => setImmediate(resolve))
    await expect(run.reply).rejects.toBeInstanceOf(AskCancelled)
    client.close()
  })

  it('ends a running process when it is closed', async () => {
    const fake = fakeProcess([started])
    const client = codexExecClient({ cwd, spawner: () => fake })
    const run = client.run({ prompt: 'p', schema }, noEvents)
    client.close()
    await expect(run.reply).rejects.toBeInstanceOf(AskCancelled)
    expect(fake.killed).toEqual(['SIGTERM'])
  })

  it('ignores a line it cannot read, and an event it does not know', async () => {
    const fake = fakeProcess(['not json', JSON.stringify({ type: 'item.completed', item: { id: 'x', type: 'web_search', query: 'q' } }), message('{"kind":"refused","reason":"Not from this."}'), completed()])
    const events: AskEvent[] = []
    const client = codexExecClient({ cwd, spawner: printing(fake).spawner })
    expect(await client.run({ prompt: 'p', schema }, (event) => events.push(event)).reply).toEqual({ kind: 'refused', reason: 'Not from this.' })
    expect(events.map((event) => event.type)).toEqual(['usage'])
    client.close()
  })
})
