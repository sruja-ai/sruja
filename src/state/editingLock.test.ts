import { afterEach, describe, expect, it } from 'vitest'
import { useUi } from './ui.ts'
import { editingLocked, viewOnlyChrome } from './editingLock.ts'

describe('the editing lock', () => {
  afterEach(() => useUi.setState({ previewLock: false }))

  it('editingLocked is false when neither fact holds and true for either or both', () => {
    expect(editingLocked({ viewOnly: false, previewLock: false })).toBe(false)
    expect(editingLocked({ viewOnly: true, previewLock: false })).toBe(true)
    expect(editingLocked({ viewOnly: false, previewLock: true })).toBe(true)
    expect(editingLocked({ viewOnly: true, previewLock: true })).toBe(true)
  })
  it('previewLock starts false and setPreviewLock changes only it', () => {
    const before = useUi.getState().viewOnly
    useUi.getState().setPreviewLock(true)
    expect(useUi.getState().previewLock).toBe(true)
    expect(useUi.getState().viewOnly).toBe(before)
    useUi.getState().setPreviewLock(false)
    expect(useUi.getState().previewLock).toBe(false)
  })
  it('viewOnlyChrome follows viewOnly alone', () => {
    expect(viewOnlyChrome({ viewOnly: true })).toBe(true)
    expect(viewOnlyChrome({ viewOnly: false })).toBe(false)
  })
})
