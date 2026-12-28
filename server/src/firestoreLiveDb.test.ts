import type { Firestore } from '@google-cloud/firestore'
import { describe, expect, it } from 'vitest'
import { firestoreLiveDb } from './firestoreLiveDb.ts'

/* The live sessions' face of Firestore: a listener's fault reaches the sessions, as a watch lost for good, instead of leaving them with what they last heard. */

describe('the Firestore live db', () => {
  it('passes a listener’s fault on as the watch lost, and returns Firestore’s own stop', () => {
    let shown: ((snapshot: unknown) => void) | undefined
    let failed: ((error: unknown) => void) | undefined
    let stopped = 0
    const db = {
      collection: () => ({
        doc: () => ({
          onSnapshot: (next: (snapshot: unknown) => void, fault: (error: unknown) => void) => {
            shown = next
            failed = fault
            return () => {
              stopped++
            }
          },
        }),
      }),
    } as unknown as Firestore
    const live = firestoreLiveDb(db)
    const heard: unknown[] = []
    const versions: string[] = []
    const lost: unknown[] = []
    const stop = live.watch('shares', 'live000000000001', (data, version) => {
      heard.push(data)
      versions.push(version)
    }, (error) => lost.push(error))
    expect(typeof shown).toBe('function')
    expect(typeof failed).toBe('function')
    // What Firestore has confirmed is passed on as it is, with the version it holds; a document that is not there is
    // null, in the version of the read that found none.
    const stamp = { seconds: 7, nanoseconds: 1, toDate: () => new Date(7000) }
    shown!({ exists: true, data: () => ({ ownerUid: 'ana' }), updateTime: stamp, readTime: stamp })
    shown!({ exists: false, data: () => undefined, readTime: stamp })
    expect(heard).toEqual([{ ownerUid: 'ana' }, null])
    expect(versions).toEqual(['000000000007.000000001', '000000000007.000000001'])
    // A fault is final for the listener: it is handed to the sessions, which end what relied on it.
    const error = new Error('listener failed')
    failed!(error)
    expect(lost).toEqual([error])
    stop()
    expect(stopped).toBe(1)
  })
})
