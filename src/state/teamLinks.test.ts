import { describe, expect, it } from 'vitest'
import type { StorageLike } from '../io/storage.ts'
import { ORIGINS_KEY, TEAM_LINKS_KEY, forgetOrigin, originOf, setOrigin, setTeamLinkRecord, teamLinkRecordOf } from './teamLinks.ts'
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

describe('where a diagram\u2019s team link is remembered', () => {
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

  it('forgets one diagram\u2019s link without touching the rest', () => {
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

describe('what a link\u2019s last publish was, as this browser made it', () => {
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
