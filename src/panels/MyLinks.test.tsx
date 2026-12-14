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
})
