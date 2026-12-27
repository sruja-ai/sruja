import { afterEach, describe, expect, it } from 'vitest'
import type { StorageLike } from '../io/storage.ts'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { ORIGINS_KEY, ORIGIN_MADE_KEY, TEAM_LINKS_KEY, bindOriginTo, forgetOrigin, originMadeAtOf, originOf, ownedRecordOf, setOrigin, setTeamLinkRecord, teamLinkRecordOf } from './teamLinks.ts'
import type { Origin, TeamLinkRecord } from './teamLinks.ts'

/*
 * What this browser remembers of the team links it is on, kept where the links this browser made
 * are kept (io/shareRecords.ts): a map under one key, read back without being trusted, so what a
 * stray hand or an older release left there reads as nothing instead of breaking the sheet.
 */

function fakeStorage(): StorageLike & { entries: Map<string, string> } {
  const entries = new Map<string, string>()
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const origin: Origin = { share: 'abcdefghijklmnop', version: 3 }
const record: TeamLinkRecord = {
  version: 2,
  note: 'Add a queue before the store',
  summary: '+ queue (queue)\n1 settled · 0 new',
  diagramJson: '{"diagrams":[{"id":"d1","name":"Orders","model":{"version":1,"nodes":[],"edges":[]}}]}',
  publishedAt: '2026-12-15T09:30:00.000Z',
  title: 'Orders platform',
  days: 90,
}

/** A signed-in stand-in, as the head's tests keep one. */
const auth = (uid: string | null): AuthApi => ({
  available: true,
  signInWithGithub: async () => null,
  async signInWithGoogle() {
    return null
  },
  async signOut() {},
  current: () => (uid === null ? null : { uid, email: 'a@example.com', hd: 'example.com' }),
  async idToken() {
    return uid === null ? null : 'a-token'
  },
  whenChanged: () => () => {},
})

afterEach(() => {
  firebaseAuthIs({ available: false, signInWithGithub: async () => null, async signInWithGoogle() { return null }, async signOut() {}, current: () => null, async idToken() { return null }, whenChanged: () => () => {} })
})

describe('where a diagram’s team link is remembered', () => {
  it('remembers the team link a diagram came from, and reads it back', () => {
    const storage = fakeStorage()

    setOrigin('d1', origin, storage)

    expect(originOf('d1', storage)).toEqual(origin)
    // Under the key of its own, beside the diagrams and apart from them.
    expect(JSON.parse(storage.entries.get(ORIGINS_KEY) ?? '')).toEqual({ d1: origin })
  })

  it('says there was none where nothing was kept, or another diagram was asked of', () => {
    const storage = fakeStorage()
    setOrigin('d1', origin, storage)

    expect(originOf('d2', storage)).toBeNull()
    expect(originOf('d1', fakeStorage())).toBeNull()
  })

  it('takes the place of the one a diagram had before', () => {
    const storage = fakeStorage()
    setOrigin('d1', origin, storage)
    const later: Origin = { share: 'abcdefghijklmnop', version: 5 }

    setOrigin('d1', later, storage)

    expect(originOf('d1', storage)).toEqual(later)
  })

  it('forgets one diagram’s link without touching the rest', () => {
    const storage = fakeStorage()
    setOrigin('d1', origin, storage)
    setOrigin('d2', { share: 'qrstuvwxyz123456', version: 1 }, storage)

    forgetOrigin('d1', storage)

    expect(originOf('d1', storage)).toBeNull()
    expect(originOf('d2', storage)?.share).toBe('qrstuvwxyz123456')
    // Forgetting where there was nothing is no trouble.
    expect(() => forgetOrigin('d3', storage)).not.toThrow()
  })
})

describe('the link instance a diagram’s team link was, which the name alone does not say', () => {
  const made = '2026-12-20T10:00:00.000Z'

  it('binds a diagram to the link instance it came from, and reads it back; the origin itself is as it was', () => {
    const storage = fakeStorage()
    setOrigin('d1', origin, storage)

    expect(originMadeAtOf('d1', storage)).toBeNull()
    bindOriginTo('d1', made, storage)

    expect(originMadeAtOf('d1', storage)).toBe(made)
    expect(originMadeAtOf('d2', storage)).toBeNull()
    // Under a key of its own: what reads the origin reads what it always did.
    expect(originOf('d1', storage)).toEqual(origin)
    expect(JSON.parse(storage.entries.get(ORIGINS_KEY) ?? '')).toEqual({ d1: origin })
    expect(JSON.parse(storage.entries.get(ORIGIN_MADE_KEY) ?? '')).toEqual({ d1: { linkMadeAt: made } })
  })

  it('clears only the replaced share binding and keeps it across versions of the same share', () => {
    const storage = fakeStorage()
    for (const id of ['other', 'copy']) {
      setOrigin(id, origin, storage)
      bindOriginTo(id, made, storage)
    }
    setOrigin('copy', { ...origin, version: 4 }, storage)
    expect(originMadeAtOf('copy', storage)).toBe(made)
    setOrigin('copy', { share: 'qrstuvwxyz123456', version: 1 }, storage)
    expect(originMadeAtOf('copy', storage)).toBeNull()
    expect(originMadeAtOf('other', storage)).toBe(made)
    bindOriginTo('copy', '2026-12-21T10:00:00.000Z', storage)
    expect(originMadeAtOf('other', storage)).toBe(made)
    forgetOrigin('copy', storage)
    expect(originMadeAtOf('other', storage)).toBe(made)
  })

  it('binds nothing that is not a linkMadeAt, and forgets the binding with the origin', () => {
    const storage = fakeStorage()
    bindOriginTo('d1', made, storage)

    bindOriginTo('d1', 'yesterday', storage)
    expect(originMadeAtOf('d1', storage)).toBe(made)

    bindOriginTo('d1', '2026-12-21T10:00:00.000Z', storage)
    expect(originMadeAtOf('d1', storage)).toBe('2026-12-21T10:00:00.000Z')

    forgetOrigin('d1', storage)
    expect(originMadeAtOf('d1', storage)).toBeNull()
  })

  it('reads what a stray hand left as nothing there, entry by entry', () => {
    const storage = fakeStorage()
    storage.entries.set(ORIGIN_MADE_KEY, JSON.stringify({ d1: { linkMadeAt: made }, d2: { linkMadeAt: 'not-a-time' }, d3: '2026-12-20T10:00:00.000Z', d4: 7 }))
    expect(originMadeAtOf('d1', storage)).toBe(made)
    expect(originMadeAtOf('d2', storage)).toBeNull()
    expect(originMadeAtOf('d3', storage)).toBeNull()
    expect(originMadeAtOf('d4', storage)).toBeNull()
    storage.entries.set(ORIGIN_MADE_KEY, '{not json')
    expect(originMadeAtOf('d1', storage)).toBeNull()
  })
})

describe('what a link’s last publish was, as this browser made it', () => {
  it('remembers the record of a publish, and reads it back', () => {
    const storage = fakeStorage()

    setTeamLinkRecord('abcdefghijklmnop', record, storage)

    expect(teamLinkRecordOf('abcdefghijklmnop', storage)).toEqual(record)
    expect(JSON.parse(storage.entries.get(TEAM_LINKS_KEY) ?? '')).toEqual({ abcdefghijklmnop: record })
  })

  it('says there was none where nothing was kept, or another link was asked of', () => {
    const storage = fakeStorage()
    setTeamLinkRecord('abcdefghijklmnop', record, storage)

    expect(teamLinkRecordOf('qrstuvwxyz123456', storage)).toBeNull()
    expect(teamLinkRecordOf('abcdefghijklmnop', fakeStorage())).toBeNull()
  })

  it('takes the place of the record a link had before', () => {
    const storage = fakeStorage()
    setTeamLinkRecord('abcdefghijklmnop', record, storage)
    const again: TeamLinkRecord = { ...record, version: 3, note: 'Right the sizing' }

    setTeamLinkRecord('abcdefghijklmnop', again, storage)

    expect(teamLinkRecordOf('abcdefghijklmnop', storage)).toEqual(again)
  })

  // A record kept by an older release, before a publish remembered its title and lifetime, still reads: the sheet
  // republishes under no title of its own (the service keeps the link's) and the usual 90 days.
  it('fills the title and lifetime an older record left out with what the sheet would send', () => {
    const storage = fakeStorage()
    storage.setItem(
      TEAM_LINKS_KEY,
      JSON.stringify({
        abcdefghijklmnop: { version: 2, note: '', summary: '', diagramJson: record.diagramJson, publishedAt: '2026-12-15T09:30:00.000Z' },
        abcdefghijklm1: { ...record, title: 'Kept title', days: 365 },
        abcdefghijklm2: { ...record, days: 45 },
      }),
    )

    expect(teamLinkRecordOf('abcdefghijklmnop', storage)).toMatchObject({ title: '', days: 90 })
    expect(teamLinkRecordOf('abcdefghijklm1', storage)).toMatchObject({ title: 'Kept title', days: 365 })
    // A lifetime that is not one of the three is the usual 90, not junk.
    expect(teamLinkRecordOf('abcdefghijklm2', storage)).toMatchObject({ days: 90 })
  })
})

describe('what a stray hand left in the storage', () => {
  it('keeps whether the publish included evidence, and leaves it unknown when the record does not say', () => {
    const storage = fakeStorage()
    storage.setItem(
      TEAM_LINKS_KEY,
      JSON.stringify({ abcdefghijklm1: { ...record, includesEvidence: false }, abcdefghijklm2: { ...record, includesEvidence: true }, abcdefghijklm3: record, abcdefghijklm4: { ...record, includesEvidence: 'no' } }),
    )
    const kept = ['1', '2', '3', '4'].map((end) => teamLinkRecordOf(`abcdefghijklm${end}`, storage)?.includesEvidence)

    expect(kept).toEqual([false, true, undefined, undefined])
  })

  it('reads as nothing where it is not a map at all', () => {
    const storage = fakeStorage()
    storage.setItem(ORIGINS_KEY, 'not json')
    storage.setItem(TEAM_LINKS_KEY, '[1,2,3]')

    expect(originOf('d1', storage)).toBeNull()
    expect(teamLinkRecordOf('abcdefghijklmnop', storage)).toBeNull()
    // And a write starts the map anew, leaving the junk behind.
    setOrigin('d1', origin, storage)
    expect(originOf('d1', storage)).toEqual(origin)
  })

  it('reads one entry that is not whole as nothing, and keeps the rest', () => {
    const storage = fakeStorage()
    storage.setItem(
      ORIGINS_KEY,
      JSON.stringify({
        d1: { share: 'abcdefghijklmnop' },
        d2: { share: 'not a share name', version: 2 },
        d3: { share: 'qrstuvwxyz123456', version: 'two' },
        d4: { share: 'zyxwvutsrqponmlk', version: 0 },
        d5: { share: 'abcdefghijklmnop', version: 7 },
      }),
    )
    storage.setItem(
      TEAM_LINKS_KEY,
      JSON.stringify({
        abcdefghijklmnop: { version: 2, note: '', summary: '', publishedAt: '2026-12-15T09:30:00.000Z' },
        abcdefghijklm1: { version: 'two', note: '', summary: '', diagramJson: '{}', publishedAt: '2026-12-15T09:30:00.000Z' },
        abcdefghijklm2: record,
      }),
    )

    expect(originOf('d1', storage)).toBeNull()
    expect(originOf('d2', storage)).toBeNull()
    expect(originOf('d3', storage)).toBeNull()
    expect(originOf('d4', storage)).toBeNull()
    expect(originOf('d5', storage)).toEqual({ share: 'abcdefghijklmnop', version: 7 })
    expect(teamLinkRecordOf('abcdefghijklmnop', storage)).toBeNull()
    expect(teamLinkRecordOf('abcdefghijklm1', storage)).toBeNull()
    expect(teamLinkRecordOf('abcdefghijklm2', storage)).toEqual(record)
  })

  it('reads a record whose drawing cannot be read as no record, so nothing publishes against it', () => {
    const storage = fakeStorage()
    storage.setItem(
      TEAM_LINKS_KEY,
      JSON.stringify({
        // What an older release or a stray hand could have left: text that is no drawing at all.
        abcdefghijklmnop: { ...record, diagramJson: 'not json' },
        abcdefghijklm1: { ...record, diagramJson: '{broken' },
        abcdefghijklm2: record,
      }),
    )

    expect(teamLinkRecordOf('abcdefghijklmnop', storage)).toBeNull()
    expect(teamLinkRecordOf('abcdefghijklm1', storage)).toBeNull()
    expect(teamLinkRecordOf('abcdefghijklm2', storage)).toEqual(record)
  })
})

describe('who a link’s record belongs to', () => {
  it('is the signed-in publisher’s, and nobody else’s', () => {
    const storage = fakeStorage()
    setTeamLinkRecord('abcdefghijklmnop', { ...record, publisherUid: 'user-1' }, storage)

    firebaseAuthIs(auth('user-1'))
    expect(ownedRecordOf('abcdefghijklmnop', storage)).toEqual({ ...record, publisherUid: 'user-1' })

    firebaseAuthIs(auth('user-2'))
    expect(ownedRecordOf('abcdefghijklmnop', storage)).toBeNull()
  })

  it('says nothing where nobody is signed in', () => {
    const storage = fakeStorage()
    setTeamLinkRecord('abcdefghijklmnop', { ...record, publisherUid: 'user-1' }, storage)

    firebaseAuthIs(auth(null))
    expect(ownedRecordOf('abcdefghijklmnop', storage)).toBeNull()
  })

  it('a record an older release left, with no uid in it, stays this browser’s own', () => {
    const storage = fakeStorage()
    setTeamLinkRecord('abcdefghijklmnop', record, storage)

    firebaseAuthIs(auth('user-1'))
    expect(ownedRecordOf('abcdefghijklmnop', storage)).toEqual(record)
  })
})
