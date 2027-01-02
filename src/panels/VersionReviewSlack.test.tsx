import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SlackConnection, SlackNotice } from '../io/linkSlack.ts'
import type { ReviewerView } from '../io/linkReview.ts'
import type { Refusal } from '../io/shareRequest.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import type { Followed } from './followForAccount.ts'

const connectionState = vi.hoisted((): { value: Followed<SlackConnection>; refresh: ReturnType<typeof vi.fn> } => ({
  value: { status: 'loading', heard: null, refusal: null },
  refresh: vi.fn(),
}))
const io = vi.hoisted(() => ({
  notifyReviewerInSlack: vi.fn(),
  startSlackConnect: vi.fn(),
  attachSlackWorkspace: vi.fn(),
  disconnectSlack: vi.fn(),
  tellSendSettled: vi.fn(),
  withToken: vi.fn(async (ask: (token: string) => unknown) => ask('token')),
}))

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots(), { ref: true }) }))
vi.mock('./useFollowing.ts', () => ({ useFollowing: () => ({ ...connectionState.value, refresh: connectionState.refresh }) }))
vi.mock('../io/linkSlack.ts', () => io)
vi.mock('../io/withToken.ts', () => ({ withToken: io.withToken }))
vi.mock('./discussionSends.ts', () => ({ tellSendSettled: io.tellSendSettled }))

import { VersionReviewSlack } from './VersionReviewSlack.tsx'

const SHARE = 'abcdefghijklmnop'
const MADE = '2026-12-24T00:00:00.000Z'
const BEN = 'ben@acme.example'
const CY = 'cy@acme.example'
const DEE = 'dee@acme.example'
const connected: SlackConnection = { connected: true, workspace: { id: 'T1', name: 'Acme', at: MADE } }
const reviewer = (by: string, over: Partial<ReviewerView> = {}): ReviewerView => ({
  by, decision: null, canOpen: true, ...over,
})
const reviewers = [reviewer(BEN), reviewer(CY, { notified: { state: 'sent', at: MADE } }), reviewer(DEE, { canOpen: false }), { ...reviewer('zed@acme.example'), decision: { by: 'zed@acme.example', at: MADE, outcome: 'approve', reason: '' } } as ReviewerView]
const panel = panelTest(() => renderToStaticMarkup(<VersionReviewSlack share={SHARE} linkMadeAt={MADE} version={2} reviewers={reviewers} owner />), {
  nameOf: (props) => renderToStaticMarkup(<>{props.children}</>).split(/<[^>]+>/).join('').trim(),
})
const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
/** Lets a send, its token and its answer all settle, as the handoff's own tests do for the clipboard. */
const settled = () => new Promise((done) => setTimeout(done, 0))
const ready = (connection: SlackConnection) => {
  connectionState.value = { status: 'ready', heard: connection, refusal: null }
}

beforeEach(() => {
  panel.reset()
  connectionState.value = { status: 'loading', heard: null, refusal: null }
  connectionState.refresh.mockReset()
  for (const one of [io.notifyReviewerInSlack, io.startSlackConnect, io.attachSlackWorkspace, io.disconnectSlack, io.tellSendSettled]) one.mockReset()
  io.withToken.mockImplementation(async (ask: (token: string) => unknown) => ask('token'))
  vi.stubGlobal('window', { location: { href: 'https://app.sruja.ai/' }, open: vi.fn(() => ({ opener: {}, location: 'about:blank', close: vi.fn() })) })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('VersionReviewSlack', () => {
  it('shows nothing where the service says nothing useful, and only a heading while the workspace is checked', () => {
    for (const refusal of ['setup', 'unknown', 'none', 'restricted'] as const) {
      connectionState.value = { status: 'refused', heard: connected, refusal }
      expect(panel.draw()).toBe('')
    }
    connectionState.value = { status: 'signed-out', heard: null, refusal: null }
    expect(panel.draw()).toBe('')
    connectionState.value = { status: 'loading', heard: connected, refusal: null }
    expect(textOf(panel.draw())).toBe('Private Slack notification')
  })

  it('checks membership without opening Slack or sending a message for an existing installation', async () => {
    ready({ connected: false, available: 'Acme' })
    expect(textOf(panel.draw())).toContain('Sruja is installed in Acme')
    io.attachSlackWorkspace.mockResolvedValue({ ok: true, value: { workspace: 'Acme' } })
    panel.click('Use workspace')
    await settled()
    expect(io.attachSlackWorkspace).toHaveBeenCalledWith(SHARE, 'token')
    expect(window.open).not.toHaveBeenCalled()
    expect(io.notifyReviewerInSlack).not.toHaveBeenCalled()
    expect(connectionState.refresh).toHaveBeenCalledOnce()
  })

  it('lets the owner connect: the window opens inside the press and goes to Slack once the service names its page', async () => {
    ready({ connected: false })
    const html = textOf(panel.draw())
    expect(html).toContain('Connect this link to your Slack workspace')
    expect(html).not.toContain('Notify in Slack')
    io.startSlackConnect.mockResolvedValue({ ok: true, value: { url: 'https://slack.com/oauth/v2/authorize?state=s1' } })

    panel.click('Connect Slack')
    const open = vi.mocked(window.open)
    expect(open).toHaveBeenCalledWith('', '_blank', 'popup,width=600,height=700')
    await settled()
    expect(io.startSlackConnect).toHaveBeenCalledWith(SHARE, 'token')
    const popup = open.mock.results[0]!.value
    expect(popup.location).toBe('https://slack.com/oauth/v2/authorize?state=s1')
    expect(popup.opener).toBeNull()
    expect(textOf(panel.draw())).toContain('Finish in the Slack window')
    panel.click('Check again')
    expect(connectionState.refresh).toHaveBeenCalledOnce()
    expect(() => panel.button('Check again')).toThrow()
  })

  it('rechecks the workspace on the popup signal without trusting its contents or sending a message', async () => {
    const close = vi.fn()
    const channel = { onmessage: vi.fn(), close }
    window.BroadcastChannel = vi.fn(function () { return channel }) as unknown as typeof BroadcastChannel
    ready({ connected: false })
    io.startSlackConnect.mockResolvedValue({ ok: true, value: { url: 'https://slack.com/oauth/v2/authorize?state=s1' } })
    panel.draw()
    panel.click('Connect Slack')
    await settled()
    panel.draw()
    expect(window.BroadcastChannel).toHaveBeenCalledWith('sruja-slack-' + SHARE)
    channel.onmessage({ data: { connected: true } })
    expect(connectionState.refresh).not.toHaveBeenCalled()
    channel.onmessage({ data: 'refresh' })
    expect(connectionState.refresh).toHaveBeenCalledOnce()
    expect(textOf(panel.draw())).toContain('Check again')
    expect(textOf(panel.draw())).not.toContain('Notify in Slack')
    ready(connected)
    const html = textOf(panel.draw())
    expect(html).toContain('Notify in Slack')
    expect(html).not.toContain('Finish in the Slack window')
    expect(html).not.toContain('Check again')
    panel.draw()
    expect(close).toHaveBeenCalledOnce()
    expect(connectionState.refresh).toHaveBeenCalledOnce()
    expect(io.notifyReviewerInSlack).not.toHaveBeenCalled()
  })

  it('opens one window and starts one connect while a connect is under way, and takes no disconnect then', async () => {
    ready({ connected: false, revoked: true })
    const page = promiseGate()
    io.startSlackConnect.mockImplementation(() => page.promise.then(() => ({ ok: true, value: { url: 'https://slack.com/oauth/v2/authorize?state=s1' } })))
    panel.draw()
    const html = panel.click('Connect Slack')
    expect(html).toContain('Connecting…')
    const open = vi.mocked(window.open)
    expect(open).toHaveBeenCalledOnce()
    // `aria-disabled` and not `disabled`, so the focus stays: the press still arrives, and is turned away here.
    panel.click('Connecting…')
    expect(open).toHaveBeenCalledOnce()
    expect(io.startSlackConnect).toHaveBeenCalledOnce()
    panel.click('Disconnect Slack')
    expect(io.disconnectSlack).not.toHaveBeenCalled()
    page.resolve()
    await settled()
    expect(textOf(panel.draw())).toContain('Finish in the Slack window')
  })

  it('closes the window it opened when the card is taken away before the service names its page', async () => {
    ready({ connected: false })
    const popup = { opener: {}, location: 'about:blank', close: vi.fn() }
    vi.stubGlobal('window', { location: { href: 'https://app.sruja.ai/' }, open: vi.fn(() => popup) })
    const page = promiseGate()
    io.startSlackConnect.mockImplementation(() => page.promise.then(() => ({ ok: true, value: { url: 'https://slack.com/oauth/v2/authorize?state=s1' } })))
    panel.draw()
    panel.click('Connect Slack')
    expect(popup.close).not.toHaveBeenCalled()
    // The card goes before the answer comes, as when the sheet closes or the account changes.
    panel.dispose()
    page.resolve()
    await settled()
    expect(popup.close).toHaveBeenCalledOnce()
    expect(popup.location).toBe('about:blank')
  })

  it('closes the window and says so when the service has no page, or the browser blocked the window', async () => {
    ready({ connected: false })
    io.startSlackConnect.mockResolvedValue({ ok: false, reason: 'setup' as Refusal })
    panel.draw()
    panel.click('Connect Slack')
    await settled()
    expect(vi.mocked(window.open).mock.results[0]!.value.close).toHaveBeenCalledOnce()
    expect(textOf(panel.draw())).toContain('not set up completely')

    vi.stubGlobal('window', { location: { href: 'https://app.sruja.ai/' }, open: vi.fn(() => null) })
    panel.click('Connect Slack')
    expect(textOf(panel.draw())).toContain('Your browser blocked the Slack window')
    expect(io.startSlackConnect).toHaveBeenCalledOnce()

    vi.stubGlobal('window', { location: { href: 'https://app.sruja.ai/' }, open: vi.fn(() => ({ opener: {}, location: 'about:blank', close: vi.fn() })) })
    io.startSlackConnect.mockResolvedValue({ ok: true, value: { url: 'https://evil.example/x' } })
    panel.click('Connect Slack')
    await settled()
    expect(textOf(panel.draw())).toContain('Could not open Slack')
  })

  it('offers a button beside each reviewer still to decide, and only the copy fallback beside those already told or shut out', () => {
    ready(connected)
    const html = textOf(panel.draw())
    expect(html).toContain('Connected to the Slack workspace Acme (T1)')
    expect(html).toContain('nothing posted to a channel')
    expect(panel.button(`Notify ${BEN} in Slack`)).toBeDefined()
    expect(() => panel.button(`Notify ${CY} in Slack`)).toThrow()
    expect(html).toContain('Told in Slack')
    expect(html).toContain(`${DEE} Can no longer open this link`)
    expect(() => panel.button(`Notify ${DEE} in Slack`)).toThrow()
    expect(html).not.toContain('zed@acme.example')
    expect(panel.button('Disconnect Slack')).toBeDefined()
  })

  it('sends one notice on the press for the named reviewer, says what became of it, and asks for the workspace again', async () => {
    ready(connected)
    io.notifyReviewerInSlack.mockResolvedValue({ ok: true, value: { state: 'sent' } })
    panel.draw()
    panel.click(`Notify ${BEN} in Slack`)
    expect(io.notifyReviewerInSlack).toHaveBeenCalledWith(SHARE, { linkMadeAt: MADE, version: 2, reviewer: BEN }, 'token')
    await settled()
    expect(textOf(panel.draw())).toBe(`Private Slack notification Connected to the Slack workspace Acme (T1). Only the reviewers you name get a private message with the version number and a link to that version: no diagram data, notes, or email addresses, and nothing posted to a channel. ${BEN} Notify in Slack ${CY} Told in Slack ${DEE} Can no longer open this link Disconnect Slack Told ${BEN} in Slack. The private message links to this version.`)
    // The review is asked for again, since its own answer says who was told; the workspace did not change.
    expect(io.tellSendSettled).toHaveBeenCalledOnce()
    expect(connectionState.refresh).not.toHaveBeenCalled()

    const says = async (value: SlackNotice, expected: string) => {
      io.notifyReviewerInSlack.mockResolvedValue({ ok: true, value })
      panel.draw()
      panel.click(`Notify ${BEN} in Slack`)
      await settled()
      expect(textOf(panel.draw())).toContain(expected)
    }
    await says({ state: 'sent', duplicate: true }, `${BEN} was already told in Slack. Nothing was sent again.`)
    await says({ state: 'uncertain' }, 'Slack did not confirm the message')
    io.notifyReviewerInSlack.mockResolvedValue({ ok: false, reason: 'slack-unmapped' as Refusal })
    panel.draw()
    panel.click(`Notify ${BEN} in Slack`)
    await settled()
    expect(textOf(panel.draw())).toContain(`Slack has no account with the address ${BEN}`)
    expect(panel.draw()).toContain('share__note is-warning')
  })

  it('sends no second notice and takes no disconnect while a notice is on its way, and goes on once it has settled', async () => {
    ready(connected)
    io.disconnectSlack.mockResolvedValue({ ok: true, value: undefined })
    const sent = promiseGate()
    io.notifyReviewerInSlack.mockImplementation(() => sent.promise.then(() => ({ ok: true, value: { state: 'sent' } })))
    panel.draw()
    const html = panel.click(`Notify ${BEN} in Slack`)
    expect(html).toContain('Sending…')
    expect(html).toContain('aria-disabled="true"')
    // `aria-disabled` and not `disabled`, so the focus stays: the press still arrives, and is turned away here.
    panel.click(`Notify ${BEN} in Slack`)
    expect(io.notifyReviewerInSlack).toHaveBeenCalledOnce()
    panel.click('Disconnect Slack')
    expect(io.disconnectSlack).not.toHaveBeenCalled()
    sent.resolve()
    await settled()
    expect(textOf(panel.draw())).toContain(`Told ${BEN} in Slack`)
    // Nothing is pending now, so the disconnect is taken.
    panel.click('Disconnect Slack')
    expect(io.disconnectSlack).toHaveBeenCalledOnce()
    await settled()
    expect(connectionState.refresh).toHaveBeenCalledOnce()
  })

  it('says to sign in again when nobody is signed in, and never sends then', async () => {
    ready(connected)
    io.withToken.mockResolvedValue(null)
    panel.draw()
    panel.click(`Notify ${BEN} in Slack`)
    await settled()
    expect(io.notifyReviewerInSlack).not.toHaveBeenCalled()
    expect(textOf(panel.draw())).toContain('Sign in again')
  })

  it('lets a publisher notify but not connect or disconnect, and says who decided has nothing left to tell', () => {
    const publisher = panelTest(() => renderToStaticMarkup(<VersionReviewSlack share={SHARE} linkMadeAt={MADE} version={2} reviewers={reviewers} owner={false} />), {
      nameOf: (props) => renderToStaticMarkup(<>{props.children}</>).split(/<[^>]+>/).join('').trim(),
    })
    publisher.reset()
    ready({ connected: false })
    expect(textOf(publisher.draw())).toContain('The owner can connect Slack to this link')
    ready(connected)
    const html = textOf(publisher.draw())
    expect(html).not.toContain('Disconnect Slack')
    expect(publisher.button(`Notify ${BEN} in Slack`)).toBeDefined()
    // Nothing is offered or said, and both stay on the page empty for a screen reader: the sheet takes them out of the flow while they are.
    expect(publisher.draw()).toContain('version-review-slack__actions"></div>')
    expect(publisher.draw()).toContain('role="status"></p>')
    const setup = panelTest(() => renderToStaticMarkup(<VersionReviewSlack share={SHARE} linkMadeAt={MADE} version={2} reviewers={[]} owner />))
    setup.reset()
    expect(textOf(setup.draw())).not.toContain('Everyone asked has decided')
    const decided = panelTest(() => renderToStaticMarkup(<VersionReviewSlack share={SHARE} linkMadeAt={MADE} version={2} reviewers={reviewers.filter(one => one.decision)} owner />))
    decided.reset()
    expect(textOf(decided.draw())).toContain('Everyone asked has decided, so there is nobody left to tell')
  })

  it('disconnects for the owner and brings the workspace state back', async () => {
    ready(connected)
    io.disconnectSlack.mockResolvedValue({ ok: true, value: undefined })
    panel.draw()
    panel.click('Disconnect Slack')
    expect(io.disconnectSlack).toHaveBeenCalledWith(SHARE, 'token')
    await settled()
    expect(textOf(panel.draw())).toContain('Slack is disconnected from this link')
    expect(connectionState.refresh).toHaveBeenCalledOnce()
    expect(io.tellSendSettled).toHaveBeenCalledOnce()
  })

  it('offers Disconnect Slack to the owner when the connection is inactive, and hides it from non-owners', async () => {
    ready({ connected: false, revoked: true })
    const html = textOf(panel.draw())
    expect(html).toContain('This Slack connection is no longer active')
    expect(panel.button('Connect Slack')).toBeDefined()
    expect(panel.button('Disconnect Slack')).toBeDefined()
    expect(() => panel.button(`Notify ${BEN} in Slack`)).toThrow()

    const publisher = panelTest(() => renderToStaticMarkup(<VersionReviewSlack share={SHARE} linkMadeAt={MADE} version={2} reviewers={reviewers} owner={false} />), {
      nameOf: (props) => renderToStaticMarkup(<>{props.children}</>).split(/<[^>]+>/).join('').trim(),
    })
    publisher.reset()
    expect(textOf(publisher.draw())).not.toContain('Disconnect Slack')

    io.disconnectSlack.mockResolvedValue({ ok: true, value: undefined })
    panel.draw()
    panel.click('Disconnect Slack')
    expect(io.disconnectSlack).toHaveBeenCalledWith(SHARE, 'token')
    await settled()
    expect(connectionState.refresh).toHaveBeenCalledOnce()
  })
})
