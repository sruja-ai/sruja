import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinkAccess } from '../io/linkAccess.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { Followed } from './followForAccount.ts'

const accessState = vi.hoisted((): { value: Followed<LinkAccess>; refresh: ReturnType<typeof vi.fn> } => ({
  value: { status: 'loading', heard: null, refusal: null },
  refresh: vi.fn(),
}))
const copyTextMock = vi.hoisted(() => vi.fn(async () => true))

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots(), { ref: true }) }))
vi.mock('../io/systemClipboard.ts', () => ({ copyText: copyTextMock }))
vi.mock('./useFollowing.ts', () => ({ useFollowing: () => ({ ...accessState.value, refresh: accessState.refresh }) }))

import { VersionReviewHandoff } from './VersionReviewHandoff.tsx'

const SHARE = 'abcdefghijklmnop'
const MADE = '2026-12-20T10:00:00.000Z'
const EXPECTED_URL = `https://app.sruja.ai/#s=${SHARE}&v=2&m=${encodeURIComponent(MADE)}`
const panel = panelTest(() => renderToStaticMarkup(<VersionReviewHandoff share={SHARE} linkMadeAt={MADE} version={2} reviewers={[]} />), {
  nameOf: (props) => renderToStaticMarkup(<>{props.children}</>).split(/<[^>]+>/).join('').trim(),
})
const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

beforeEach(() => {
  panel.reset()
  copyTextMock.mockReset()
  copyTextMock.mockResolvedValue(true)
  accessState.refresh.mockReset()
  vi.stubGlobal('window', { location: { href: 'https://app.sruja.ai/?token=secret#old' }, open: vi.fn(() => ({ opener: {} })) })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('VersionReviewHandoff', () => {
  it('explains audience and privacy with previews off when ready', () => {
    accessState.value = {
      status: 'ready',
      refusal: null,
      heard: { part: 'owner', owned: { audience: 'named', readers: [], publishers: [], changes: [] } },
    }
    const html = textOf(panel.draw())
    expect(html).toContain('Only the owner, accepted publishers and named readers can open this link.')
    expect(html).toContain('no diagram data, notes, or email addresses')
    expect(html).toContain('Previews are turned off in Teams.')
    expect(panel.button('Share to Teams')).toBeDefined()
    expect(panel.button('Copy review message')).toBeDefined()
    expect(panel.button('Copy link')).toBeDefined()
    // Nothing is said yet, and the status stays on the page empty for a screen reader: the sheet takes it out of the flow while it is.
    expect(panel.draw()).toContain('role="status"></p>')
  })

  it('copies the exact pinned minimal review message and link without implying delivery, and handles failures', async () => {
    accessState.value = { status: 'ready', refusal: null, heard: { part: 'publisher', audience: 'workspace' } }
    panel.draw()

    panel.click('Copy review message')
    await Promise.resolve()
    await Promise.resolve()
    expect(copyTextMock).toHaveBeenCalledWith(`Please review version 2 in Sruja: ${EXPECTED_URL}`)
    expect(textOf(panel.draw())).toContain('Nothing was sent')

    copyTextMock.mockResolvedValueOnce(false)
    panel.click('Copy link')
    await Promise.resolve()
    await Promise.resolve()
    expect(copyTextMock).toHaveBeenLastCalledWith(EXPECTED_URL)
    expect(textOf(panel.draw())).toContain('Could not copy the link. Your review request is still saved.')
  })

  it('handles Teams share open and blocked popups with the pinned link and without implying a post was sent', () => {
    accessState.value = { status: 'ready', refusal: null, heard: { part: 'publisher', audience: 'workspace' } }
    const popup = { opener: {} as unknown }
    const openSpy = vi.fn((_url: string): typeof popup | null => popup)
    vi.stubGlobal('window', { location: { href: 'https://app.sruja.ai/' }, open: openSpy })

    panel.draw()
    panel.click('Share to Teams')
    expect(openSpy).toHaveBeenCalledOnce()
    const [openedUrl] = openSpy.mock.calls[0]!
    const parsed = new URL(openedUrl)
    expect(parsed.searchParams.get('preview')).toBe('false')
    expect(parsed.searchParams.get('href')).toBe(EXPECTED_URL)
    expect(popup.opener).toBeNull()
    expect(textOf(panel.draw())).toContain('Nothing is posted until you send it there.')

    openSpy.mockReturnValueOnce(null)
    panel.click('Share to Teams')
    expect(textOf(panel.draw())).toContain('Your browser blocked the Teams window. Your review request is still saved.')
  })

  it('hides sharing actions when linkMadeAt is invalid', () => {
    accessState.value = { status: 'ready', refusal: null, heard: { part: 'publisher', audience: 'workspace' } }
    const html = textOf(renderToStaticMarkup(<VersionReviewHandoff share={SHARE} linkMadeAt="invalid" version={2} reviewers={[]} />))
    expect(html).toContain('Could not build a verified link to version 2')
    expect(html).not.toContain('Share to Teams')
  })

  it('hides sharing actions when access is denied, expired, or sign-in is stale, and offers Check again', () => {
    for (const [refusal, expected] of [
      ['restricted', 'no longer open this link'],
      ['none', 'expired or been stopped'],
      ['word', 'sign-in is too old'],
      ['no-answer', 'Could not check who can open this link'],
    ] as const) {
      accessState.value = { status: 'refused', heard: null, refusal }
      const html = textOf(panel.draw())
      expect(html).toContain(expected)
      expect(() => panel.button('Share to Teams')).toThrow()
      expect(() => panel.button('Copy review message')).toThrow()
      expect(() => panel.button('Copy link')).toThrow()
      panel.click('Check again')
    }
    expect(accessState.refresh).toHaveBeenCalledTimes(4)
  })

  it('says a refusal that comes after a copy over the copy, as a warning, and keeps the copy through a check', async () => {
    accessState.value = { status: 'ready', refusal: null, heard: { part: 'publisher', audience: 'workspace' } }
    panel.draw()
    panel.click('Copy link')
    await Promise.resolve()
    await Promise.resolve()
    expect(textOf(panel.draw())).toContain('Version link copied. Nothing was sent.')

    // A check that starts on its own, as after the account changes, must not take the copy's answer away.
    accessState.value = { status: 'loading', heard: null, refusal: null }
    const checking = panel.draw()
    expect(textOf(checking)).toContain('Version link copied. Nothing was sent.')
    expect(checking).not.toContain('share__note is-warning')
    // The sharing actions wait for the answer with their buttons kept, for the focus, and marked as not pressable.
    expect(checking).toContain('aria-disabled="true"')

    // But a refusal says who can open the link, which matters more than what became of the clipboard.
    for (const [refusal, expected] of [
      ['restricted', 'You can no longer open this link, so sharing is turned off.'],
      ['no-answer', 'Could not check who can open this link. Try again before sharing.'],
    ] as const) {
      accessState.value = { status: 'refused', heard: null, refusal }
      const html = panel.draw()
      expect(textOf(html)).toContain(expected)
      expect(textOf(html)).not.toContain('Version link copied')
      expect(html).toContain(`share__note is-warning" role="status">${expected}`)
      expect(() => panel.button('Copy link')).toThrow()
      expect(panel.button('Check again')).toBeDefined()
    }

    // Returning to the tab triggers a new check; the cleared copy notice must not come back.
    accessState.value = { status: 'loading', heard: null, refusal: null }
    const afterRefusalCheck = textOf(panel.draw())
    expect(afterRefusalCheck).not.toContain('Version link copied')
    expect(afterRefusalCheck).toContain('Checking who can open this link')
  })

  it('drops a clipboard result that finishes after a refusal lands, even during a later check', async () => {
    let finishCopy!: (ok: boolean) => void
    copyTextMock.mockReturnValueOnce(new Promise<boolean>((resolve) => { finishCopy = resolve }))
    accessState.value = { status: 'ready', refusal: null, heard: { part: 'publisher', audience: 'workspace' } }
    panel.draw()
    panel.click('Copy link')

    accessState.value = { status: 'refused', heard: null, refusal: 'restricted' }
    expect(textOf(panel.draw())).toContain('You can no longer open this link')

    accessState.value = { status: 'loading', heard: null, refusal: null }
    panel.draw()

    finishCopy(true)
    await Promise.resolve()
    await Promise.resolve()
    const html = textOf(panel.draw())
    expect(html).not.toContain('Version link copied')
    expect(html).toContain('Checking who can open this link')
  })
})
