import { describe, expect, it } from 'vitest'
import { askClientOf, askTurnOf, MAX_TURN_ANSWER_CHARS, MAX_TURN_PROGRESS_LINES } from './agentAsk.ts'

describe('what the link says of a client and of a turn', () => {
  const turn = { requestId: 'ask-1', baseRevision: `sha256:${'a'.repeat(64)}`, state: 'answered', progress: ['Running: ls'], answer: 'Through an event.', reason: null, usage: { inputTokens: 1, outputTokens: 2 } }

  it('reads a client by its name and what it may reach, and refuses one that is not whole', () => {
    expect(askClientOf({ name: 'Codex', access: 'Codex runs in /p, read-only.' })).toEqual({ name: 'Codex', access: 'Codex runs in /p, read-only.' })
    for (const value of [null, undefined, 'Codex', {}, { name: 1, access: 'x' }, { name: '', access: 'x' }, { name: 'C', access: '' }, { name: 'C'.repeat(300), access: 'x' }, { name: 'C', access: 'x'.repeat(1000) }]) {
      expect(askClientOf(value), JSON.stringify(value)).toBeNull()
    }
    // The line that says what the client may reach names a folder, which can be long.
    expect(askClientOf({ name: 'Codex', access: `Codex runs in /${'a-long-folder/'.repeat(20)}, read-only.` })).not.toBeNull()
  })

  it('reads a turn whole, and refuses one of a state it does not know, or not whole, or too long to show', () => {
    expect(askTurnOf(turn)).toEqual(turn)
    expect(askTurnOf({ ...turn, state: 'running', answer: null, usage: null })).toEqual({ ...turn, state: 'running', answer: null, usage: null })
    expect(askTurnOf(null)).toBeNull()
    for (const value of [{}, { ...turn, state: 'other' }, { ...turn, requestId: 1 }, { ...turn, requestId: '' }, { ...turn, baseRevision: 'abc' }, { ...turn, answer: 5 }, { ...turn, reason: 5 }, { ...turn, progress: 'a' }, { ...turn, progress: [5] }, { ...turn, usage: { inputTokens: 'a' } }, { ...turn, answer: 'x'.repeat(MAX_TURN_ANSWER_CHARS + 1) }]) {
      expect(askTurnOf(value), JSON.stringify(value).slice(0, 80)).toBeNull()
    }
  })

  it('keeps the last lines of what the turn did, each cut short, rather than refuse a long one', () => {
    const many = Array.from({ length: MAX_TURN_PROGRESS_LINES + 5 }, (_, at) => `step ${at}`)
    expect(askTurnOf({ ...turn, progress: many })?.progress).toEqual(many.slice(-MAX_TURN_PROGRESS_LINES))
    expect(askTurnOf({ ...turn, progress: ['x'.repeat(1000)] })?.progress).toEqual(['x'.repeat(200)])
  })
})
