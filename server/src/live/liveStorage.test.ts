import { describe, expect, it } from 'vitest'
import { LIVE_DATABASE, liveStorage } from './liveStorage.ts'

/* Where live sessions may be kept: never in the database the links and their daily backups are in. */

describe('where live sessions may be kept', () => {
  it('has them off unless the switch is on, whatever else is set', () => {
    expect(liveStorage({})).toEqual({ enabled: false, trouble: '' })
    expect(liveStorage({ LIVE_SESSIONS: 'false', [LIVE_DATABASE]: 'live-sessions' })).toEqual({ enabled: false, trouble: '' })
    expect(liveStorage({ LIVE_SESSIONS: 'TRUE', [LIVE_DATABASE]: 'live-sessions' })).toEqual({ enabled: false, trouble: '' })
  })

  it('keeps them off, and says why, when the switch is on but no database of their own is named', () => {
    const none = liveStorage({ LIVE_SESSIONS: 'true' })
    if (none.enabled) throw new Error('live sessions enabled with no database of their own')
    expect(none.trouble).toContain(LIVE_DATABASE)
    // The default database is the one that is backed up: naming it is naming none.
    const backed = liveStorage({ LIVE_SESSIONS: 'true', [LIVE_DATABASE]: '(default)' })
    if (backed.enabled) throw new Error('live sessions enabled on the default database')
    expect(backed.trouble).toContain('backup')
    expect(liveStorage({ LIVE_SESSIONS: 'true', [LIVE_DATABASE]: '   ' })).toEqual(none)
  })

  it('runs them in the database of their own that is named', () => {
    expect(liveStorage({ LIVE_SESSIONS: 'true', [LIVE_DATABASE]: 'live-sessions' })).toEqual({ enabled: true, database: 'live-sessions' })
    expect(liveStorage({ LIVE_SESSIONS: 'true', [LIVE_DATABASE]: ' team-live ' })).toEqual({ enabled: true, database: 'team-live' })
  })
})
