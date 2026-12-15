import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { LinkRows, MyLinks } from './MyLinks.tsx'

/*
 * My links is drawn the way the Share sheet is: once, to markup. What it says about who is signed in, and whether it is
 * there at all where Firebase is not in the build, is what is read from it.
 */

const as = (over: Partial<AuthApi> = {}): AuthApi => ({
  available: true,
  async signInWithGoogle() {
    return null
  },
  async signOut() {},
  current: () => null,
  async idToken() {
    return null
  },
  whenChanged: () => () => {},
  ...over,
})

describe('My links', () => {
  it('is not drawn at all where Firebase is not in this build', () => {
    firebaseAuthIs(as({ available: false }))
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toBe('')
  })

  it('asks for a sign-in where there is none', () => {
    firebaseAuthIs(as())
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toContain('Sign in with Google')
    expect(said).toContain('Sign in to see the links')
  })

  it('asks with the branded Google button', () => {
    firebaseAuthIs(as())
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toContain('share__google')
    expect(said).toContain('<svg')
  })

  it('draws each link as a row with its mode named', () => {
    const said = renderToStaticMarkup(
      <LinkRows
        rows={[
          { id: 's1', title: 'Deploy plan', mode: 'team', expiresAt: '2027-03-01T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' },
          { id: 's2', title: '', mode: 'link', expiresAt: '2027-04-01T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' },
        ]}
      />,
    )
    expect(said).toContain('share__list')
    expect(said).toContain('Deploy plan')
    expect(said).toContain('share__badge--team')
    expect(said).toContain('share__badge--anyone')
    expect(said).toContain('s2')
  })

  it('says who is signed in, and that team links are readable by the server', () => {
    firebaseAuthIs(
      as({
        current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
        whenChanged: (heard) => {
          heard({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' })
          return () => {}
        },
      }),
    )
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toContain('a@example.com')
    expect(said).toContain('Workspace example.com')
    expect(said).toContain('we can read those')
    expect(said).toContain('Sign out')
  })

  // A Workspace sign-in whose confirm did not go through is not a personal account, though it looks like one: it is
  // said so, with a way to try again, right where the sign-in was made.
  it('says when the Workspace could not be confirmed, and offers to try again', () => {
    const unsure = { uid: 'user-1', email: 'a@example.com', hd: null, sessionFailed: true as const }
    firebaseAuthIs(
      as({
        current: () => unsure,
        whenChanged: (heard) => {
          heard(unsure)
          return () => {}
        },
      }),
    )
    const said = renderToStaticMarkup(<MyLinks />)
    expect(said).toContain('could not confirm your Workspace')
    expect(said).toContain('Try again')
    expect(said).toContain('Sign out')

    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: null }) }))
    expect(renderToStaticMarkup(<MyLinks />)).not.toContain('could not confirm your Workspace')
  })

  // Where the claims still know the Workspace, team links work with it: no doubt is said, whatever the
  // last sign-in went through.
  it('says no doubt where the claims know the Workspace', () => {
    firebaseAuthIs(as({ current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com', sessionFailed: true }) }))
    expect(renderToStaticMarkup(<MyLinks />)).not.toContain('could not confirm your Workspace')
  })

  // Pressing the try again, and the mark the auth leaves when a session would not start, are done in a page the
  // moment it happens. A server that draws a page once has none of that, so it is read from the sources, as the
  // review's cards are.
  it('asks the sign-in once more when the try again is pressed, and the auth marks a session that would not start', () => {
    const [links] = Object.values(import.meta.glob<string>('./MyLinks.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [auth] = Object.values(import.meta.glob<string>('../io/firebaseAuth.ts', { eager: true, query: '?raw', import: 'default' }))

    // The try again signs in once more, and the links are read back for whoever is in then.
    expect(links).toMatch(/const tryAgain = async[\s\S]*?await firebaseAuth\(\)\.signInWithGoogle\(\)[\s\S]*?await load\(\)/)
    // It asks once at a time: while a try stands, the press is held.
    expect(links).toMatch(/disabled=\{trying\}/)
    expect(links).toMatch(/Trying…/)
    // A try that lands where the last one did says so, where the press was made.
    expect(links).toMatch(/setSaid\(after\?\.sessionFailed/)
    // And a sign-in whose session would not start is marked, so the sheet can say why team links stay off.
    expect(auth).toMatch(/sessionFailed: true/)
  })
})
