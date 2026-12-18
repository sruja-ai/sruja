import { describe, expect, it } from 'vitest'
import { cleanOverview, overviewOf, setOverviewMeta } from './overview.ts'
import { model, node } from '../testing/fixtures.ts'

describe('what the overview words may say', () => {
  it('reads a purpose and journeys, and nothing else', () => {
    expect(cleanOverview({ purpose: ' Moves money between people and shops. ', journeys: [{ diagram: 'top', flow: 'f1' }] })).toEqual({
      purpose: 'Moves money between people and shops.',
      journeys: [{ diagram: 'top', flow: 'f1' }],
    })
  })

  it('leaves the badly-shaped parts out, and the whole field out when nothing well-shaped is left', () => {
    expect(cleanOverview({ purpose: '   ' })).toBeUndefined()
    expect(cleanOverview({ purpose: 5 })).toBeUndefined()
    expect(cleanOverview({ journeys: [{ diagram: 'top' }, { flow: 'f1' }, 'no', { diagram: 'top', flow: 'f1', extra: true }] })).toEqual({
      journeys: [{ diagram: 'top', flow: 'f1' }],
    })
    expect(cleanOverview('words')).toBeUndefined()
    expect(cleanOverview({})).toBeUndefined()
    expect(cleanOverview({ journeys: [{ diagram: 'a', flow: 'f' }, { diagram: 'a', flow: 'f' }] })).toEqual({ journeys: [{ diagram: 'a', flow: 'f' }] })
  })
})

describe('the words a model carries', () => {
  const drawing = model([node('api', 'service')])

  it('writes them on the model, and takes them off when the last words go', () => {
    const written = setOverviewMeta(drawing, { purpose: 'Moves money.' })
    expect(written.overview).toEqual({ purpose: 'Moves money.' })
    expect(setOverviewMeta(written, { purpose: 'Moves money.' })).toBe(written)
    expect(setOverviewMeta(written, undefined).overview).toBeUndefined()
    expect(setOverviewMeta(written, { purpose: '' })).not.toHaveProperty('overview')
    expect(setOverviewMeta(drawing, undefined)).toBe(drawing)
  })

  it('reads them back cleaned, so a badly-shaped field never reaches the screen', () => {
    const written = setOverviewMeta(drawing, { purpose: 'Moves money.', journeys: [{ diagram: 'top', flow: 'f1' }] })
    expect(overviewOf(written)).toEqual(written.overview)
    expect(overviewOf({ overview: { purpose: '  ' } as never })).toBeUndefined()
  })
})
