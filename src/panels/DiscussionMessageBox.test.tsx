import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { FeedbackReceipt } from '../io/linkFeedback.ts'
import type { Refusal, Reply } from '../io/shareRequest.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots(), { ref: true }) }))

import { DiscussionMessageBox } from './DiscussionMessageBox.tsx'

const ORIGINAL = firebaseAuth()
const PLACE = 'link:thread'
const send = vi.fn<(text: string) => Promise<Reply<FeedbackReceipt> | null>>()
const [onSent, onCancel] = [vi.fn(), vi.fn()]
const panel = panelTest(() => renderToStaticMarkup(<DiscussionMessageBox label="Your reply" place={PLACE} sendLabel="Send reply" send={send} onSent={onSent} onCancel={onCancel} />))

/** The latest props a tag was drawn with. */
const propsOf = (tag: string) => vi.mocked(jsxDEV).mock.calls.findLast(([drawn]) => drawn === tag)![1] as Record<string, (event: unknown) => void>
const type = (text: string) => {
  propsOf('textarea').onChange!({ target: { value: text } })
  panel.draw()
}
const submit = async () => {
  propsOf('form').onSubmit!({ preventDefault: () => {} })
  panel.draw()
  await new Promise((done) => setTimeout(done, 0))
  return panel.draw()
}

beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) })
  firebaseAuthIs({ ...ORIGINAL, current: () => ({ uid: 'ana', email: null, hd: null }) })
  for (const mock of [send, onSent, onCancel]) mock.mockReset()
  panel.reset()
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
})

describe('writing a message', () => {
  it('sends the text once and forgets the draft', async () => {
    const gate = promiseGate()
    send.mockImplementation(async () => {
      await gate.promise
      return { ok: true, value: { id: 't' } }
    })
    panel.draw()
    type('  The platform team.  ')
    expect(await submit()).toContain('Sending…')
    await submit()
    expect(send.mock.calls).toEqual([['The platform team.']])
    expect(onSent).not.toHaveBeenCalled()
    gate.resolve()
    await submit()
    expect(onSent).toHaveBeenCalledOnce()
    expect(discussionDraft(PLACE)).toBe('')
  })

  it('waits for the send in progress when the form is closed and opened again', async () => {
    const gate = promiseGate()
    send.mockImplementation(async () => {
      await gate.promise
      return { ok: true, value: { id: 't' } }
    })
    panel.draw()
    type('Only once')
    await submit()
    panel.dispose()
    panel.reset()
    expect(panel.draw()).toContain('Sending…')
    await submit()
    expect(send).toHaveBeenCalledOnce()
    gate.resolve()
    await new Promise((done) => setTimeout(done, 0))
    expect(panel.draw()).not.toContain('Sending…')
    expect(onSent).toHaveBeenCalledOnce()
    expect(discussionDraft(PLACE)).toBe('')
  })

  it('still warns when a send had no clear answer while the form was closed, until the draft is cancelled', async () => {
    const gate = promiseGate()
    send.mockImplementation(async () => {
      await gate.promise
      return { ok: false, reason: 'no-answer' }
    })
    const reopen = () => {
      panel.dispose()
      panel.reset()
      return panel.draw()
    }
    panel.draw()
    type('Which team?')
    await submit()
    panel.dispose()
    gate.resolve()
    await new Promise((done) => setTimeout(done, 0))
    const html = reopen()
    expect(html).toContain('may not have been sent')
    expect(html).toContain('>Which team?</textarea>')
    panel.click('Cancel')
    expect(reopen()).not.toContain('may not have been sent')
  })

  it.each<[string, Refusal, number | undefined, string]>([
    ['the service is not reached', 'no-answer', undefined, 'may not have been sent'],
    ['the service could not keep it for certain', 'unknown', 503, 'may not have been sent'],
    ['writing is switched off', 'setup', 503, 'Nothing was sent.'],
    ['the thread is gone', 'none', 409, 'nothing was sent'],
    ['the thread is full', 'replies-full', 400, 'This thread has 20 replies.'],
    ['the person was removed', 'restricted', 403, 'Ask the owner to add you'],
    ['too many are sent', 'often', 429, 'Wait a moment'],
  ])('keeps the text and never says that it was sent when %s', async (_when, reason, status, words) => {
    send.mockResolvedValue({ ok: false, reason, status })
    panel.draw()
    type('Which team?')
    const html = await submit()
    expect(html).toContain(words)
    expect(html).toContain('>Which team?</textarea>')
    expect(onSent).not.toHaveBeenCalled()
    expect(discussionDraft(PLACE)).toBe('Which team?')
  })

  it('asks for a sign-in when the account has gone', async () => {
    send.mockResolvedValue(null)
    panel.draw()
    type('Which team?')
    expect(await submit()).toContain('Sign in again to send this.')
    expect(onSent).not.toHaveBeenCalled()
  })

  it.each([['nothing', '   '], ['more than 1,000 characters', '🙂'.repeat(1001)]])('sends no request for %s', async (_what, text) => {
    panel.draw()
    type(text)
    expect(await submit()).toContain('Write a message of 1 to 1,000 characters.')
    expect(send).not.toHaveBeenCalled()
  })

  it('takes 1,000 characters, counted as people see them', async () => {
    send.mockResolvedValue({ ok: true, value: { id: 't' } })
    panel.draw()
    type('🙂'.repeat(1000))
    await submit()
    expect(send).toHaveBeenCalledOnce()
  })

  it('starts with the draft kept before, and forgets it on Cancel', () => {
    keepDiscussionDraft(PLACE, 'Half a sentence')
    expect(panel.draw()).toContain('>Half a sentence</textarea>')
    panel.click('Cancel')
    expect(onCancel).toHaveBeenCalledOnce()
    expect(discussionDraft(PLACE)).toBe('')
  })
})
