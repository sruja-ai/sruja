import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { githubSignInIs, signInForTeamLinksMessage } from '../io/githubSignIn.ts'
import { LinkReaders } from './LinkReaders.tsx'
import { NOTHING_ASKED } from './share.ts'
import type { ShareSheet as Sheet } from './share.ts'
import { withAuth } from './shareFlows.ts'
import { ShareSheet } from './ShareSheet.tsx'
import type { ShareActions } from './share.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const originalAuth = firebaseAuth()
const github = { hd: null, personalGithub: true } as const
const drawShare = (who: Parameters<typeof withAuth>[1], over: Partial<Sheet> = {}) =>
  renderToStaticMarkup(<ShareSheet sheet={withAuth({ ...NOTHING_ASKED, check: 'none', ready: true, personalEnabled: true, ...over }, who, true)} actions={{} as ShareActions} />)
const drawReaders = () =>
  renderToStaticMarkup(<LinkReaders owned={{ personalTeam: true, audience: 'named', readers: [], publishers: [], changes: [] }} busy={false} change={() => {}} />)

afterEach(() => {
  githubSignInIs(null)
  firebaseAuthIs(originalAuth)
})

describe('while the service has GitHub sign-in off', () => {
  it.each([null, false])('keeps every screen as it was (%s)', (answer) => {
    githubSignInIs(answer)
    const share = drawShare(null)
    expect(share).toContain('Sign in with Google to make team links.')
    expect(drawShare({ hd: null, personalGoogle: true })).toContain('Choose people by their Google account email.')
    const readers = drawReaders()
    for (const words of ['Reader’s Google account email', 'Google account emails', 'Use verified Google account addresses.']) expect(readers).toContain(words)
    expect(signInForTeamLinksMessage()).toBe('Sign in with Google to make a team link.')
    expect(share + readers).not.toContain('GitHub')
  })
})

describe('once the service has GitHub sign-in on', () => {
  it('offers both and asks for the address people sign in with', () => {
    githubSignInIs(true)
    const share = drawShare(null)
    expect(share).toContain('Sign in to make team links.')
    expect(share).toContain('Sign in with GitHub')
    expect(drawShare(github)).toContain('Choose people by the email address they sign in with.')
    expect(drawReaders()).not.toContain('Google account')
    expect(signInForTeamLinksMessage()).toBe('Sign in to make a team link.')
  })

  it('treats a confirmed GitHub account as a personal one, for named people only', () => {
    const sheet = withAuth({ ...NOTHING_ASKED, check: 'none', personalEnabled: true, teamAudience: 'workspace' }, github, true)
    expect(sheet).toMatchObject({ teamReady: true, personalTeam: true, teamAudience: 'named' })
    expect(withAuth(sheet, { hd: null, sessionFailed: true }, true).teamBlocker).toBe('check-unfinished')
  })

  it('offers only Google where the service takes Workspace accounts only', () => {
    githubSignInIs(true)
    const html = drawShare(github, { personalEnabled: false })
    expect(html).toContain('requires a Google Workspace account')
    expect(html).not.toContain('Sign in with GitHub')
  })
})
