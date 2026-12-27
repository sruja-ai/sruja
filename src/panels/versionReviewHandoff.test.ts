import { describe, expect, it, vi } from 'vitest'
import { handoffAccessState, openTeamsShare, reviewHandoffMessage, teamsShareMessage, teamsShareUrl } from './versionReviewHandoff.ts'

const ID = 'abcdefghijklmnop'
const MADE = '2026-12-20T10:00:00.000Z'
const OTHER_MADE = '2026-12-21T10:00:00.000Z'
const URL_V2 = `https://app.sruja.ai/#s=${ID}&v=2&m=${encodeURIComponent(MADE)}`

describe('version review handoff helpers', () => {
  it('builds minimal text with only the version number and exact pinned link', () => {
    expect(reviewHandoffMessage(2, URL_V2)).toBe(`Please review version 2 in Sruja: ${URL_V2}`)
    expect(teamsShareMessage(2)).toBe('Please review version 2 in Sruja.')
  })

  it('builds a Share to Teams URL with previews disabled and rejects unsafe, unpinned, or mismatched links', () => {
    const shareUrl = teamsShareUrl(URL_V2, 2, MADE)
    expect(shareUrl).not.toBeNull()
    const parsed = new URL(shareUrl!)
    expect(parsed.origin + parsed.pathname).toBe('https://teams.microsoft.com/share')
    expect(parsed.searchParams.get('href')).toBe(URL_V2)
    expect(parsed.searchParams.get('msgText')).toBe('Please review version 2 in Sruja.')
    expect(parsed.searchParams.get('preview')).toBe('false')

    expect(teamsShareUrl(URL_V2, 3, MADE)).toBeNull()
    expect(teamsShareUrl(URL_V2, 2, OTHER_MADE)).toBeNull()
    expect(teamsShareUrl(URL_V2, 2, 'bad-date')).toBeNull()
    expect(teamsShareUrl(`https://app.sruja.ai/#s=${ID}&v=2`, 2, MADE)).toBeNull()
    expect(teamsShareUrl(`https://app.sruja.ai/#s=${ID}`, 2, MADE)).toBeNull()
    expect(teamsShareUrl(`https://app.sruja.ai/#s=${ID}&k=${'k'.repeat(43)}`, 2, MADE)).toBeNull()
    expect(teamsShareUrl(`https://app.sruja.ai/?token=secret#s=${ID}&v=2&m=${encodeURIComponent(MADE)}`, 2, MADE)).toBeNull()
    expect(teamsShareUrl(`javascript:alert(1)#s=${ID}&v=2&m=${encodeURIComponent(MADE)}`, 2, MADE)).toBeNull()
    expect(teamsShareUrl('not-a-url', 2, MADE)).toBeNull()
  })

  it('opens Teams synchronously and handles blocked popups and invalid links without throwing', () => {
    const popup = { opener: { secret: true } }
    const opener = vi.fn(() => popup)
    expect(openTeamsShare(URL_V2, 2, MADE, opener)).toBe('opened')
    expect(opener).toHaveBeenCalledOnce()
    expect(popup.opener).toBeNull()

    expect(openTeamsShare(URL_V2, 2, MADE, () => null)).toBe('blocked')
    expect(openTeamsShare(URL_V2, 2, MADE, () => { throw new Error('blocked') })).toBe('blocked')
    expect(openTeamsShare(`https://app.sruja.ai/#s=${ID}&v=2`, 2, MADE, opener)).toBe('invalid')
  })

  it('maps link access states cleanly for owners, publishers, denied users, expired links, and failures', () => {
    expect(handoffAccessState({ status: 'loading', heard: null, refusal: null }).kind).toBe('checking')
    expect(handoffAccessState({ status: 'signed-out', heard: null, refusal: null }).kind).toBe('auth')
    expect(handoffAccessState({ status: 'refused', heard: null, refusal: 'restricted' }).kind).toBe('denied')
    expect(handoffAccessState({ status: 'refused', heard: null, refusal: 'team' }).kind).toBe('denied')
    expect(handoffAccessState({ status: 'refused', heard: null, refusal: 'none' }).kind).toBe('expired')
    expect(handoffAccessState({ status: 'refused', heard: null, refusal: 'word' }).kind).toBe('auth')
    expect(handoffAccessState({
      status: 'refused',
      heard: { part: 'owner', owned: { audience: 'named', readers: [], publishers: [], changes: [] } },
      refusal: 'no-answer',
    }).kind).toBe('unavailable')

    expect(handoffAccessState({
      status: 'ready',
      heard: { part: 'reader', audience: 'workspace' },
      refusal: null,
    }).kind).toBe('denied')

    expect(handoffAccessState({
      status: 'ready',
      heard: { part: 'owner', owned: { audience: 'named', readers: [], publishers: [], changes: [] } },
      refusal: null,
    })).toEqual({
      kind: 'ready',
      audience: 'named',
      audienceNote: 'Only the owner, accepted publishers and named readers can open this link.',
    })

    expect(handoffAccessState({
      status: 'ready',
      heard: { part: 'publisher', audience: 'workspace' },
      refusal: null,
    })).toEqual({
      kind: 'ready',
      audience: 'workspace',
      audienceNote: 'Everyone in your Workspace can open this link.',
    })
  })
})
