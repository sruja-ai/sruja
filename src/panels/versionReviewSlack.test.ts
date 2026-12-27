import { describe, expect, it, vi } from 'vitest'
import type { SlackConnection } from '../io/linkSlack.ts'
import { openSlackWindow, slackConnectionState, slackConnectionWords, slackNoticeWords, slackNotifiedWords, slackRefusalReason } from './versionReviewSlack.ts'

const BEN = 'ben@acme.example'
const connected: SlackConnection = { connected: true, workspace: { id: 'T1', name: 'Acme', at: '2026-12-24T00:00:00.000Z' } }

describe('the Slack notification block helpers', () => {
  it('opens an empty window inside the press, severs its opener, and sends it only to a page of Slack’s own', () => {
    const popup = { opener: { secret: true }, location: 'about:blank', close: vi.fn() }
    const opener = vi.fn(() => popup)
    const window = openSlackWindow(opener)
    expect(window).not.toBe('blocked')
    expect(opener).toHaveBeenCalledWith('', '_blank', 'popup,width=600,height=700')
    expect(popup.opener).toBeNull()
    if (window === 'blocked') return
    expect(window.goTo('https://slack.com/oauth/v2/authorize?state=s')).toBe('gone')
    expect(popup.location).toBe('https://slack.com/oauth/v2/authorize?state=s')
    for (const elsewhere of ['http://slack.com/x', 'https://evil.example/x', 'https://slack.com.evil.example/x', 'not a url']) {
      expect(window.goTo(elsewhere)).toBe('invalid')
      expect(popup.location).toBe('https://slack.com/oauth/v2/authorize?state=s')
    }
    window.close()
    expect(popup.close).toHaveBeenCalledOnce()
    expect(openSlackWindow(() => null)).toBe('blocked')
    expect(openSlackWindow(() => { throw new Error('blocked') })).toBe('blocked')
    // An opener that cannot be severed still gives a window, which keeps its page to Slack's own.
    const stubborn = { get opener() { return {} }, set opener(_one: unknown) { throw new Error('read only') }, location: '', close: vi.fn() }
    expect(openSlackWindow(() => stubborn)).not.toBe('blocked')
  })

  it('shows a connection that is heard, a check while loading, and nothing when the service says nothing useful', () => {
    expect(slackConnectionState({ status: 'loading', heard: null, refusal: null })).toEqual({ kind: 'checking' })
    expect(slackConnectionState({ status: 'ready', heard: connected, refusal: null })).toEqual({ kind: 'ready', connection: connected })
    expect(slackConnectionState({ status: 'ready', heard: { connected: false, revoked: true }, refusal: null })).toEqual({ kind: 'ready', connection: { connected: false, revoked: true } })
    expect(slackConnectionState({ status: 'ready', heard: null, refusal: null })).toEqual({ kind: 'hidden' })
    expect(slackConnectionState({ status: 'signed-out', heard: null, refusal: null })).toEqual({ kind: 'hidden' })
    for (const refusal of ['setup', 'unknown', 'none', 'restricted', 'word', 'no-answer'] as const) {
      expect(slackConnectionState({ status: 'refused', heard: connected, refusal })).toEqual({ kind: 'hidden' })
    }
  })

  it('says what the workspace means for privacy, and who can connect when none is', () => {
    const words = slackConnectionWords(connected, true)
    expect(words).toContain('Acme')
    expect(words).toContain('no diagram data, notes, or email addresses')
    expect(words).toContain('nothing posted to a channel')
    expect(slackConnectionWords({ connected: false }, true)).toContain('Connect this link to your Slack workspace')
    expect(slackConnectionWords({ connected: false }, false)).toContain('The owner can connect Slack')
    expect(slackConnectionWords({ connected: false, revoked: true }, true)).toContain('Connect it again')
    expect(slackConnectionWords({ connected: false, revoked: true }, false)).toContain('The owner can connect it again')
  })

  it('never says a message was delivered where the service did not say so', () => {
    expect(slackNoticeWords({ state: 'sent' }, BEN)).toBe(`Told ${BEN} in Slack. They decide in Sruja; nothing else was sent.`)
    expect(slackNoticeWords({ state: 'sent', duplicate: true }, BEN)).toBe(`${BEN} was already told in Slack. Nothing was sent again.`)
    expect(slackNoticeWords({ state: 'sending', duplicate: true }, BEN)).toContain('already on its way')
    expect(slackNoticeWords({ state: 'uncertain' }, BEN)).toContain('Slack did not confirm the message')
    expect(slackNoticeWords({ state: 'uncertain' }, BEN)).toContain('Your review request is still saved')
    expect(slackNoticeWords({ state: 'uncertain', duplicate: true }, BEN)).toContain('Check there before trying again')
    expect(slackNotifiedWords({ state: 'sent', at: '' })).toBe('Told in Slack')
    expect(slackNotifiedWords({ state: 'sending', at: '' })).toBe('Message on its way')
    expect(slackNotifiedWords({ state: 'uncertain', at: '' })).toContain('May have been sent')
  })

  it('gives each refusal its own words, each saying nothing was sent, and leaves the rest to the service', () => {
    const said: Record<string, string> = {}
    for (const reason of ['slack-none', 'slack-revoked', 'slack-scope', 'slack-unmapped', 'slack-guest', 'slack-team', 'slack-limited', 'slack-refused', 'reviewer-gone', 'reviewer-decided', 'reviewer-shut-out'] as const) {
      said[reason] = slackRefusalReason(reason, BEN)
      expect(said[reason], reason).toContain('nothing was sent')
    }
    expect(said['slack-unmapped']).toContain(BEN)
    expect(said['slack-none']).toContain('copy the message instead')
    expect(said['slack-limited']).toContain('Try again in a minute')
    expect(said['reviewer-shut-out']).toContain('Ask the owner to add them again')
    // The words of the service's other refusals are its own, and say the request stands.
    expect(slackRefusalReason('setup', BEN)).toBe('The share service is not set up completely. Whoever runs it needs to look at it.')
    expect(slackRefusalReason('no-answer', BEN)).toContain('did not answer')
    expect(slackRefusalReason('restricted', BEN)).toBe('Ask the owner to add you as a reader of this team link.')
    expect(slackRefusalReason('none', BEN)).toContain('no share left')
  })
})
