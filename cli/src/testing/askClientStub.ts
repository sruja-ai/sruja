import { AskCancelled } from '../link/askClient.ts'
import type { AskClient, AskEvent, AskReply, AskRequest } from '../link/askClient.ts'

/*
 * A stand-in for the link's client, for a test of the link or of a turn: each run is kept, and
 * the test says what the client says and how it ends. No real Codex, and no provider call.
 */

export type StubRun = {
  request: AskRequest
  cancelled: boolean
  resolve: (reply: AskReply) => void
  reject: (error: Error) => void
  /** Says something to the turn while it runs. */
  say: (event: AskEvent) => void
}

export function askClientStub(name = 'Stub') {
  const runs: StubRun[] = []
  let closed = false
  const client: AskClient = {
    name,
    access: `${name} runs nowhere, in a test.`,
    run: (request, onEvent) => {
      let resolve!: (reply: AskReply) => void
      let reject!: (error: Error) => void
      const reply = new Promise<AskReply>((res, rej) => {
        resolve = res
        reject = rej
      })
      const run: StubRun = { request, cancelled: false, resolve, reject, say: onEvent }
      runs.push(run)
      return {
        reply,
        cancel: () => {
          run.cancelled = true
          reject(new AskCancelled('cancelled'))
        },
      }
    },
    close: () => {
      closed = true
    },
  }
  const say = (event: AskEvent) => runs.at(-1)?.say(event)
  return { client, runs, isClosed: () => closed, say }
}
