import { afterEach, describe, expect, it } from 'vitest'
import { useUi } from './ui.ts'
import { editingLocked, viewOnlyChrome } from './editingLock.ts'

describe('the editing lock', () => {
  afterEach(() => {
    useUi.setState({ previewLock: false, viewOnly: false, viewOnlyChosen: false })
  })

  // First in the file: its first store read must see the store as created, before any cleanup runs.
  it('previewLock starts false and setPreviewLock changes only it', () => {
    expect(useUi.getState().previewLock).toBe(false)
    const before = useUi.getState().viewOnly
    useUi.getState().setPreviewLock(true)
    expect(useUi.getState().previewLock).toBe(true)
    expect(useUi.getState().viewOnly).toBe(before)
    useUi.getState().setPreviewLock(false)
    expect(useUi.getState().previewLock).toBe(false)
    expect(useUi.getState().viewOnly).toBe(before)
  })
  it('editingLocked is false when neither fact holds and true for either or both', () => {
    expect(editingLocked({ viewOnly: false, previewLock: false })).toBe(false)
    expect(editingLocked({ viewOnly: true, previewLock: false })).toBe(true)
    expect(editingLocked({ viewOnly: false, previewLock: true })).toBe(true)
    expect(editingLocked({ viewOnly: true, previewLock: true })).toBe(true)
  })
  it('the preview never sets or clears viewOnly when it is already true (the phone case)', () => {
    useUi.getState().toggleViewOnly()
    expect(useUi.getState().viewOnly).toBe(true)
    useUi.getState().setPreviewLock(true)
    expect(useUi.getState().viewOnly).toBe(true)
    useUi.getState().setPreviewLock(false)
    expect(useUi.getState().viewOnly).toBe(true)
  })
  it('viewOnlyChrome follows viewOnly alone', () => {
    expect(viewOnlyChrome({ viewOnly: true })).toBe(true)
    expect(viewOnlyChrome({ viewOnly: false })).toBe(false)
  })
})
