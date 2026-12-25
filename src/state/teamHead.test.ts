import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { A_MINUTE, headCheckDue, useTeamHead } from './teamHead.ts'

/*
 * The head of the open diagram's team link, asked for the page and shared by everything that says
 * how far the link has come. An answer belongs to the diagram it was asked for: one that lands
 * after another diagram was opened says nothing.
 */

const LINK = 'abcdefghijklmnop'
const HEAD = { version: 7, publishedAt: '2026-12-17T00:00:00.000Z', note: '' }

/** A signed-in page: the ask wants a token, and gets one at once. */
const auth: AuthApi = {
  available: true,
  async signInWithGoogle() {
    return null
  },
  async signOut() {},
  current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
  async idToken() {
    return 'a-token'
  },
  whenChanged: () => () => {},
}

/** Waits until something has happened, or gives up saying so. */
const until = async (is: () => boolean) => {
  for (let at = 0; at < 200 && !is(); at += 1) await new Promise((resolve) => setTimeout(resolve, 5))
}

beforeEach(() => {
  useTeamHead.setState({ head: null })
  useTeamHead.getState().clear()
  firebaseAuthIs(auth)
  shareServiceIs('https://share.example')
})

afterEach(() => {
  firebaseAuthIs({ available: false, async signInWithGoogle() { return null }, async signOut() {}, current: () => null, async idToken() { return null }, whenChanged: () => () => {} })
  shareFetchIs(fetch)
  shareServiceIs(null)
})

describe('the head of the open diagram\u2019s link', () => {
  it('says what the link answers while its diagram stays open', async () => {
    shareFetchIs((async (url: string | URL | Request) => {
      if (String(url).endsWith(`/s/${LINK}/head`)) {
        return new Response(JSON.stringify(HEAD), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await useTeamHead.getState().ask('d1', LINK)

    expect(useTeamHead.getState().head?.version).toBe(7)
  })

  it('holds a delayed answer back when another diagram was opened meanwhile', async () => {
    const letThrough: Array<() => void> = []
    shareFetchIs((async (url: string | URL | Request) => {
      const held = String(url).endsWith('/head')
        ? new Promise<Response>((through) => {
            letThrough.push(() => through(new Response(JSON.stringify(HEAD), { status: 200 }))
            )
          })
        : new Response(JSON.stringify({ error: 'none' }), { status: 404 })
      return held
    }) as unknown as typeof fetch)

    void useTeamHead.getState().ask('d1', LINK)
    await until(() => letThrough.length >= 1)
    // The ask is on its way when another diagram with its own link is opened: the ask it makes
    // turns the known head over to that link's business.
    void useTeamHead.getState().ask('d2', 'bbbbbbbbbbbbbbbbbbb')
    await until(() => letThrough.length >= 2)
    letThrough[0]!()
    await new Promise((resolve) => setTimeout(resolve, 20))

    // The first ask's answer says nothing here: it belongs to a diagram that is no longer open.
    expect(useTeamHead.getState().head).toBeNull()
    letThrough[1]!()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(useTeamHead.getState().head?.version).toBe(7)
  })

  it('holds a delayed answer back when the diagram that was open is no longer open at all', async () => {
    let letHeadThrough: (() => void) | null = null
    shareFetchIs((async (url: string | URL | Request) => {
      if (String(url).endsWith(`/s/${LINK}/head`)) {
        return new Promise<Response>((through) => {
          letHeadThrough = () => through(new Response(JSON.stringify(HEAD), { status: 200 }))
        })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    void useTeamHead.getState().ask('d1', LINK)
    await until(() => letHeadThrough !== null)
    // A diagram with no link: the bar clears what was known.
    useTeamHead.getState().clear()
    letHeadThrough!()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(useTeamHead.getState().head).toBeNull()
  })

  it('says the version just published, and lets no older answer that was on its way replace it', async () => {
    let answerHead: ((version: number) => void) | null = null
    shareFetchIs((async () => new Promise<Response>((through) => {
      answerHead = (version) => through(new Response(JSON.stringify({ ...HEAD, version }), { status: 200 }))
    })) as unknown as typeof fetch)
    const published = { version: 8, publishedAt: '2026-12-18T00:00:00.000Z', note: '' }

    const older = useTeamHead.getState().ask('d1', LINK)
    await until(() => answerHead !== null)
    useTeamHead.getState().noteTeamPublish('d1', LINK, published)
    answerHead!(7)
    await older
    expect(useTeamHead.getState().head).toEqual(published)

    // Somebody else published after this page did, while the ask was on its way: that is news.
    useTeamHead.getState().clear()
    answerHead = null
    const newer = useTeamHead.getState().ask('d1', LINK)
    await until(() => answerHead !== null)
    useTeamHead.getState().noteTeamPublish('d1', LINK, published)
    answerHead!(9)
    await newer
    expect(useTeamHead.getState().head?.version).toBe(9)
  })

  it('asks again at once when the open diagram gets another link', async () => {
    const other = 'bbbbbbbbbbbbbbbb'
    shareFetchIs((async (url: string | URL | Request) =>
      new Response(JSON.stringify({ ...HEAD, version: String(url).includes(other) ? 1 : 7 }), { status: 200 })) as unknown as typeof fetch)

    await useTeamHead.getState().ask('d1', LINK)
    await useTeamHead.getState().ask('d1', other)

    expect(useTeamHead.getState().head?.version).toBe(1)
  })

  it('asks at most once a minute for the page', () => {
    expect(headCheckDue(null, 1_000)).toBe(true)
    expect(headCheckDue(1_000, 1_000 + A_MINUTE - 1)).toBe(false)
    expect(headCheckDue(1_000, 1_000 + A_MINUTE)).toBe(true)
  })
})
