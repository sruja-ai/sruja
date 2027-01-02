import { describe, expect, it } from 'vitest'
import { leftUnsure, noteUnsure } from './accountClaims.ts'
import { canUseTeamLinks, ownerOf, sealsWithSignIn } from './firebaseAuth.ts'
import type { StorageLike } from './storage.ts'

/*
 * A sign-in whose confirm of the Workspace did not go through leaves a note where the browser keeps
 * its notes, so a reload — and every later word of the sign-in — tells the same doubt, and a doubtful
 * account does not look like a personal one. The note is left for the one it was about: another
 * person signing in here afterwards is not told of a doubt that was never theirs.
 */

const notes = (): StorageLike => {
  const kept = new Map<string, string>()
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  }
}

describe('the note of a sign-in left unconfirmed', () => {
  it('is not there until a sign-in leaves it', () => {
    const storage = notes()
    expect(leftUnsure(storage, 'user-1')).toBe(false)

    noteUnsure(storage, 'user-1', true)
    expect(leftUnsure(storage, 'user-1')).toBe(true)
  })

  it('is read back where the browser keeps no notes at all', () => {
    expect(leftUnsure(notes(), 'user-1')).toBe(false)
  })

  it('is not read for another person than the one it was left for', () => {
    const storage = notes()
    noteUnsure(storage, 'user-1', true)

    expect(leftUnsure(storage, 'user-2')).toBe(false)
    expect(leftUnsure(storage, 'user-1')).toBe(true)
  })

  it('is taken away when a sign-in is confirmed, or the person signs out', () => {
    const storage = notes()
    noteUnsure(storage, 'user-1', true)
    noteUnsure(storage, 'user-1', false)
    expect(leftUnsure(storage, 'user-1')).toBe(false)
  })

  // Where the note is written and read is asked of the module itself: the sign-in notes it before it
  // says who is in, the confirmed sign-in and the sign-out take it away, and a user whose claims say
  // nothing of a Workspace reads the note back. None of that is done in a page, so the source is read.
  it('is written at the sign-in for who is in, and read wherever the claims say nothing of a Workspace', () => {
    const [claims, signIn, auth] = Object.values(import.meta.glob<string>(['./accountClaims.ts', './confirmSignIn.ts', './firebaseAuth.ts'], { eager: true, query: '?raw', import: 'default' }))

    expect(signIn).toMatch(/noteUnsure\(pageStorage\(\), user\.uid, !session\.ok && !isRefused\)/)
    expect(auth).toMatch(/noteUnsure\(pageStorage\(\), who\?\.uid \?\? '', false\)/)
    expect(claims).toMatch(/leftUnsure\(pageStorage\(\), user\.uid\)/)
  })
})

it('names Google and GitHub sign-ins of one account differently, and counts both as able to use team links', () => {
  const google = { uid: 'one', email: null, hd: null, personalGoogle: true } as const
  const github = { uid: 'one', email: null, hd: null, provider: 'github', personalGithub: true } as const
  expect(ownerOf(github)).not.toBe(ownerOf(google))
  expect([google, github, null, { uid: 'one', email: null, hd: null, provider: 'github', sessionFailed: true } as const].map(canUseTeamLinks)).toEqual([true, true, false, false])
})

describe('sealsWithSignIn', () => {
  it.each([
    ['nobody', null, false],
    ['a Google sign-in', {}, true],
    ['a GitHub sign-in the service has confirmed', { provider: 'github' as const, personalGithub: true as const }, true],
    ['a GitHub sign-in without its confirm', { provider: 'github' as const }, false],
    ['a sign-in whose provider cannot be read', { provider: 'unknown' as const }, false],
  ] as [string, Parameters<typeof sealsWithSignIn>[0], boolean][])('says whether the service takes %s', (_label, who, wanted) => {
    expect(sealsWithSignIn(who)).toBe(wanted)
  })
})
