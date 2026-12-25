import { describe, expect, it, vi } from 'vitest'
import { formatChecked, formatCheckedDate, isCheckedStale } from './checked.ts'
import { parseModel } from './validate.ts'
import { core } from '../packs/core/manifest.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { model, node } from '../testing/fixtures.ts'

describe('diagram checked status (spec 19, N.5)', () => {
  it('formats dates as "3 Dec" in the current year and includes the year otherwise', () => {
    const now = new Date('2026-12-15T00:00:00Z')
    expect(formatCheckedDate('2026-12-03', now)).toBe('3 Dec')
    expect(formatCheckedDate('2025-12-03', now)).toBe('3 Dec 2025')
    expect(formatChecked({ by: 'Asha', at: '2026-12-03' }, now)).toBe('Checked by Asha, 3 Dec')
  })

  it('marks diagrams checked 90 or more days ago as stale', () => {
    const now = Date.parse('2026-12-15T00:00:00Z')
    expect(isCheckedStale(undefined, now)).toBe(false)
    expect(isCheckedStale({ by: 'Asha', at: '2026-12-03' }, now)).toBe(false)
    expect(isCheckedStale({ by: 'Asha', at: '2026-09-01' }, now)).toBe(true)
  })

  it('records checked metadata via markChecked and round-trips through parseModel', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useDiagram.getState().markChecked('Asha', '2026-12-03')
    expect(useDiagram.getState().model.checked).toEqual({ by: 'Asha', at: '2026-12-03' })

    const parsed = await parseModel(useDiagram.getState().model, [core])
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.model.checked).toEqual({ by: 'Asha', at: '2026-12-03' })
  })

  it('dates a check by the local calendar, not by UTC', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 25, 0, 30) })
    try {
      useDiagram.setState(createInitialState(), true)
      await useDiagram.getState().open(model([node('svc1', 'service')]))
      useDiagram.getState().markChecked('Asha')
      expect(useDiagram.getState().model.checked?.at).toBe('2026-12-25')
      expect(useDiagram.getState().model.reviewBaseline?.at).toBe('2026-12-25')
    } finally {
      vi.useRealTimers()
    }
  })
})
