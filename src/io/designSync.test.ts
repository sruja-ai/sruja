import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { MissingAccountPlan, openPlan, syncPlan, type AccountPlan } from './accountPlans.ts'
import { readDesign, writeDesign, type DesignEdit } from './offlineDesigns.ts'
import { designAcknowledged, designConflict, drainedDesign, sendDesign } from './designSync.ts'

vi.mock('./accountPlans.ts', async original => ({
  ...await original<typeof import('./accountPlans.ts')>(), openPlan: vi.fn(), syncPlan: vi.fn(),
}))
vi.mock('./offlineDesigns.ts', () => ({ readDesign: vi.fn(), writeDesign: vi.fn() }))
const user = vi.hoisted(() => ({ uid: 'owner' }))
vi.mock('./firebaseAuth.ts', () => ({ firebaseAuth: () => ({ current: () => user }) }))

const info = { id: 'a', name: 'Plan', version: 'original', at: 1 }
const base = { id: 'earlier', current: 'C', target: 'T', at: 1, items: [] }
const head = { ...base, id: 'edited', target: 'new', at: 2 }
const drawing = { model: emptyModel(), name: 'Account' }
const edit: DesignEdit = {
  id: 'a', token: 'first', base: info,
  bundle: { current: { ...drawing, name: 'Stale' }, target: { ...drawing, name: 'Edited' }, history: [head, base] },
}
const remote: AccountPlan = {
  info: { ...info, version: 'next' },
  bundle: { current: drawing, target: drawing, history: [{ ...base, id: 'status', items: [{ key: 'x', item: 'Queue', status: 'Built' }] }, base] },
}

describe('queued account diagrams', () => {
  it('does not replace a restored pair with an edit from before the intervening revision', () => {
    expect(designConflict(edit, remote.bundle)).toBe(false)
    expect(designConflict(edit, { ...remote.bundle, history: [remote.bundle.history[0]!, head, base] })).toBe(true)
  })

  it('recognizes a cross-tab acknowledgement only by account plan, revision and both fingerprints', () => {
    const saved = { ...remote, bundle: { ...remote.bundle, history: [...remote.bundle.history, head] } }
    expect(designAcknowledged(edit, saved)).toBe(true)
    expect(designAcknowledged(edit, remote)).toBe(false)
    expect(designAcknowledged(edit, { ...saved, fromDevice: true })).toBe(false)
    expect(designAcknowledged(edit, { ...saved, info: { ...info, id: 'other' } })).toBe(false)
    expect(designAcknowledged(edit, { ...saved, bundle: { ...saved.bundle, history: [{ ...head, current: 'other' }] } })).toBe(false)
  })

  it('recognizes a drained undo only after checking storage, identity and uninterrupted history', async () => {
    const undo = { ...edit, bundle: { ...edit.bundle, history: [{ ...base, id: 'undo' }, base] } }
    vi.mocked(readDesign).mockResolvedValueOnce(undo).mockResolvedValue(undefined)
    expect(await drainedDesign('owner', undo, remote)).toBe(false)
    expect(await drainedDesign('owner', undo, remote)).toBe(true)
    expect(await drainedDesign('another', undo, remote)).toBe(false)
    expect(await drainedDesign('owner', edit, remote)).toBe(false)
    expect(await drainedDesign('owner', undo, { ...remote, bundle: { ...remote.bundle, history: [head, base] } })).toBe(false)
  })

  beforeEach(() => {
    vi.resetAllMocks()
    user.uid = 'owner'
    vi.mocked(openPlan).mockResolvedValue(remote)
    vi.mocked(readDesign).mockResolvedValue(edit)
    vi.mocked(writeDesign).mockResolvedValue(true)
  })

  it('keeps intervening progress and the untouched account drawing, writing against the latest version', async () => {
    expect(await sendDesign('owner', edit)).toBe('saved')
    expect(syncPlan).toHaveBeenCalledWith('owner', {
      current: drawing, target: edit.bundle.target, history: [head, ...remote.bundle.history],
      revisions: [{ id: 'status', current: drawing, target: drawing }],
    }, remote.info)
    expect(writeDesign).toHaveBeenCalledWith(expect.any(String), 'a', 'first', null)
  })

  it('restores the previewed names even when one drawing has the same model hash', async () => {
    const original = { ...head, id: 'source' }
    const restore = { ...edit, restoreId: original.id, bundle: { ...edit.bundle, history: [head, base, original] } }
    vi.mocked(readDesign).mockResolvedValue(restore)
    vi.mocked(openPlan).mockResolvedValue({ ...remote, bundle: { ...remote.bundle, history: [...remote.bundle.history, original] } })
    expect(await sendDesign('owner', restore)).toBe('saved')
    expect(syncPlan).toHaveBeenCalledWith('owner', expect.objectContaining({
      current: edit.bundle.current, target: edit.bundle.target,
      revisions: [{ id: 'status', current: drawing, target: drawing }],
    }), remote.info)
  })

  it('pauses a restore if intervening history crowds out the recovery copy', async () => {
    const restore = { ...edit, restoreId: 'source' }
    vi.mocked(readDesign).mockResolvedValue(restore)
    const large = { ...drawing, name: 'a'.repeat(360000) }
    vi.mocked(openPlan).mockResolvedValue({ ...remote, bundle: { ...remote.bundle, target: large, current: large } })
    expect(await sendDesign('owner', restore)).toBe('review')
    expect(syncPlan).not.toHaveBeenCalled()
    expect(writeDesign).not.toHaveBeenCalled()
  })

  it('acknowledges undo to the original diagrams without a write or status reset', async () => {
    const undone = { ...edit, bundle: { ...edit.bundle, history: [{ ...head, target: base.target }, base] } }
    vi.mocked(readDesign).mockResolvedValue(undone)
    expect(await sendDesign('owner', undone)).toBe('saved')
    expect(syncPlan).not.toHaveBeenCalled()
    expect(writeDesign).toHaveBeenCalledWith(expect.any(String), 'a', 'first', null)
  })

  it('keeps a queued undo when a prior write committed despite a lost reply', async () => {
    const undone = { ...edit, bundle: { ...edit.bundle, history: [{ ...base, id: 'undo' }, base] } }
    vi.mocked(readDesign).mockResolvedValue(undone)
    vi.mocked(openPlan).mockResolvedValue({ ...remote, bundle: edit.bundle })
    expect(await sendDesign('owner', undone)).toBe('review')
    expect(syncPlan).not.toHaveBeenCalled()
    expect(writeDesign).not.toHaveBeenCalled()
  })

  it('recovers a lost response even after a subsequent account revision', async () => {
    vi.mocked(openPlan).mockResolvedValue({ ...remote, bundle: { ...remote.bundle, history: [{ ...head, id: 'later', target: 'later' }, head, base] } })
    expect(await sendDesign('owner', edit)).toBe('saved')
    expect(syncPlan).not.toHaveBeenCalled()
  })

  it('keeps both versions if another device revised a diagram', async () => {
    vi.mocked(openPlan).mockResolvedValue({ ...remote, bundle: { ...remote.bundle, history: [{ ...head, id: 'other' }, base] } })
    expect(await sendDesign('owner', edit)).toBe('review')
    expect(syncPlan).not.toHaveBeenCalled()
    expect(writeDesign).not.toHaveBeenCalled()
  })

  it('does not recreate a removed plan', async () => {
    vi.mocked(openPlan).mockRejectedValue(new MissingAccountPlan())
    expect(await sendDesign('owner', edit)).toBe('review')
    expect(syncPlan).not.toHaveBeenCalled()
    expect(writeDesign).not.toHaveBeenCalled()
  })

  it('stops on a changed account or a newer device save', async () => {
    user.uid = 'other'
    expect(await sendDesign('owner', edit)).toBe('retry')
    user.uid = 'owner'
    vi.mocked(readDesign).mockResolvedValue({ ...edit, token: 'later' })
    expect(await sendDesign('owner', edit)).toBe('retry')
    expect(syncPlan).not.toHaveBeenCalled()
    expect(writeDesign).not.toHaveBeenCalled()
  })

  it('never clears an edit after a rejected conditional write', async () => {
    vi.mocked(syncPlan).mockRejectedValue(new Error('version changed'))
    expect(await sendDesign('owner', edit)).toBe('retry')
    expect(writeDesign).not.toHaveBeenCalled()
  })
})
