import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamsConnection } from '../io/linkTeams.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { Followed } from './followForAccount.ts'
import { openTeamsAuthWindow, teamsRefusalReason } from './versionReviewTeams.ts'

const connectionState = vi.hoisted((): { value: Followed<TeamsConnection>; refresh: ReturnType<typeof vi.fn> } => ({
  value: { status: 'loading', heard: null, refusal: null },
  refresh: vi.fn(),
}))
const io = vi.hoisted(() => ({
  notifyReviewerInTeams: vi.fn(),
  startTeamsConnect: vi.fn(),
  startTeamsBind: vi.fn(),
  unbindTeamsAccount: vi.fn(),
  disconnectTeams: vi.fn(),
  tellSendSettled: vi.fn(),
  withToken: vi.fn(async (ask: (token: string) => unknown) => ask('synthetic-token')),
}))

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))
vi.mock('./useFollowing.ts', () => ({ useFollowing: () => ({ ...connectionState.value, refresh: connectionState.refresh }) }))
vi.mock('../io/linkTeams.ts', () => io)
vi.mock('../io/withToken.ts', () => ({ withToken: io.withToken }))
vi.mock('./discussionSends.ts', () => ({ tellSendSettled: io.tellSendSettled }))

import { VersionReviewTeams } from './VersionReviewTeams.tsx'

const SHARE = 'AbCdEfGh12345678'
const TENANT = '11111111-1111-4111-8111-111111111111'
const LINK_MADE_AT = '2026-12-27T08:00:00.000Z'

const panel = panelTest(
  () =>
    renderToStaticMarkup(
      <VersionReviewTeams
        share={SHARE}
        linkMadeAt={LINK_MADE_AT}
        version={2}
        reviewers={[{ by: 'ben@example.org', canOpen: true, decision: null }]}
        owner
        canNotify
      />,
    ),
  { nameOf: (props) => renderToStaticMarkup(<>{props.children}</>).split(/<[^>]+>/).join('').trim() },
)
const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const settled = () => new Promise((done) => setTimeout(done, 0))

beforeEach(() => {
  panel.reset()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('openTeamsAuthWindow', () => {
  it('allows only login.microsoftonline.com over https and blocks untrusted URLs', () => {
    const popup = { opener: {} as unknown, location: '' as unknown, close: vi.fn() }
    const handle = openTeamsAuthWindow(() => popup)
    expect(handle).not.toBe('blocked')
    if (handle === 'blocked') return
    expect(popup.opener).toBeNull()
    expect(handle.goTo('https://evil.example/oauth')).toBe('invalid')
    expect(handle.goTo(`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize`)).toBe('gone')
  })
})

describe('VersionReviewTeams', () => {
  it('renders tenant input and connect button when disconnected with no notify button', () => {
    connectionState.value = { status: 'ready', heard: { connected: false, myBinding: { bound: false } }, refusal: null }
    const html = panel.draw()
    expect(html).toContain('Microsoft Entra tenant ID')
    expect(html).toContain('Connect Teams')
    expect(html).toContain('No channel is posted to and no automatic email is sent')
    expect(html).not.toContain('Notify in Teams')
  })

  it('refuses connecting without a valid tenant GUID', async () => {
    connectionState.value = { status: 'ready', heard: { connected: false, myBinding: { bound: false } }, refusal: null }
    panel.draw()
    panel.click('Connect Teams')
    await settled()
    expect(io.startTeamsConnect).not.toHaveBeenCalled()
    expect(textOf(panel.draw())).toContain('valid Microsoft Entra tenant ID')
  })

  it('notifies an undecided reviewer on explicit press and warns on uncertain outcome', async () => {
    connectionState.value = {
      status: 'ready',
      heard: { connected: true, installation: { id: 'i1', tenantId: TENANT, at: LINK_MADE_AT }, myBinding: { bound: true, boundAt: LINK_MADE_AT } },
      refusal: null,
    }
    io.notifyReviewerInTeams.mockResolvedValueOnce({ ok: true, value: { state: 'uncertain' } })
    panel.draw()
    panel.click('Notify ben@example.org in Teams')
    await settled()
    expect(io.notifyReviewerInTeams).toHaveBeenCalledWith(SHARE, { linkMadeAt: LINK_MADE_AT, version: 2, reviewer: 'ben@example.org' }, 'synthetic-token')
    expect(textOf(panel.draw())).toContain('did not confirm')
    expect(io.tellSendSettled).toHaveBeenCalled()
    expect(teamsRefusalReason('teams-guest', 'ben@example.org')).toContain('guest or external account')
    expect(teamsRefusalReason('pre-send-guard-failed', 'ben@example.org')).toContain('nothing was sent')
  })
})
