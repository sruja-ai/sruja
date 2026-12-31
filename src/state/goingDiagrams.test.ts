import { afterEach, describe, expect, it } from 'vitest'
import { fileOf, noteFile } from '../io/files/links.ts'
import type { FileRef } from '../io/files/types.ts'
import { noteShare, shareOf } from '../io/shareRecords.ts'
import type { ShareRecord } from '../io/shareRecords.ts'
import type { StorageLike } from '../io/storage.ts'
import { stored } from '../testing/fixtures.ts'
import { fileWriteOf, noteFileWrite } from './fileWrites.ts'
import { endRecordingOver, forgetKeptOf } from './goingDiagrams.ts'
import { useUi } from './ui.ts'

function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const share: ShareRecord = { id: 'abcdefghijklmnop', key: 'k'.repeat(43), word: 'w'.repeat(43), expiresAt: '2027-12-12T09:30:00.000Z', of: 'abc-123' }
const file: FileRef = { provider: 'local', id: 'file-1', name: 'orders.json', version: null }

/** A browser that remembers a share, a file and a confirmed write for each of the two diagrams named. */
function remembered(): StorageLike {
  const storage = memoryStorage()
  for (const id of ['gone', 'stays']) {
    noteShare(id, share, storage)
    noteFile(id, file, storage)
    noteFileWrite(id, [stored(id, id, [])], storage)
  }
  return storage
}

describe('what goes with diagrams that are taken away', () => {
  afterEach(() => useUi.setState(useUi.getInitialState(), true))

  it("forgets the share, file and file-write records of the diagrams going, and nobody else's", () => {
    const storage = remembered()
    forgetKeptOf(['gone'], storage)
    expect(shareOf('gone', storage)).toBeNull()
    expect(fileOf('gone', storage)).toBeNull()
    expect(fileWriteOf('gone', storage)).toBeNull()
    expect(shareOf('stays', storage)).toEqual(share)
    expect(fileOf('stays', storage)).toEqual(file)
    expect(fileWriteOf('stays', storage)).not.toBeNull()
  })

  it('ends a recording that lives in one of them, and one that only runs through one', () => {
    useUi.setState({ recording: true, stepId: 'second', recordingContext: { homeId: 'gone', homeName: 'Gone', flowId: 'pay', stack: [] } })
    endRecordingOver(['gone'])
    expect(useUi.getState().recording).toBe(false)
    expect(useUi.getState().stepId).toBeNull()
    useUi.setState({ recording: true, stepId: 'third', recordingContext: { homeId: 'home', homeName: 'Home', flowId: 'pay', stack: [{ diagramId: 'gone', diagramName: 'Gone', blockId: 'api' }] } })
    endRecordingOver(['gone'])
    expect(useUi.getState().recording).toBe(false)
    expect(useUi.getState().stepId).toBeNull()
  })

  it('leaves a recording that touches none of them, and changes nothing where none is on', () => {
    useUi.setState({ recording: true, stepId: 'second', recordingContext: { homeId: 'home', homeName: 'Home', flowId: 'pay', stack: [] } })
    endRecordingOver(['gone'])
    expect(useUi.getState().recording).toBe(true)
    expect(useUi.getState().stepId).toBe('second')
    useUi.setState({ recording: false, stepId: 'kept' })
    endRecordingOver(['gone'])
    expect(useUi.getState().recording).toBe(false)
    expect(useUi.getState().stepId).toBe('kept')
  })
})
