import { afterEach, expect, it, vi } from 'vitest'
import { rememberedMarks, showMarks } from './reviewMarks.ts'
import { useUi } from './ui.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  useUi.setState(useUi.getInitialState(), true)
})

it('starts clean, remembers both choices, and stays marked while inspecting a block', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value) })
  const ui = useUi.getState()
  expect(rememberedMarks()).toBe(false)
  ui.showReview()
  expect(rememberedMarks()).toBe(true)
  ui.select({ nodes: ['api'] })
  expect(useUi.getState().tab).toBe('properties')
  expect(showMarks(useUi.getState())).toBe(true)
  ui.hideReview()
  expect(rememberedMarks()).toBe(false)
  expect(useUi.getState()).toMatchObject({ tab: 'properties', panelOpen: true, reviewMarks: false })
})

it('works for this visit when browser storage refuses reads and writes', () => {
  const blocked = () => { throw new Error('Storage blocked') }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
  expect(rememberedMarks()).toBe(false)
  const ui = useUi.getState()
  for (const enter of [ui.showReview, () => ui.showQuestions({ node: 'api' }, ['key']), () => ui.setTab('review')]) {
    enter()
    expect(useUi.getState()).toMatchObject({ tab: 'review', reviewMarks: true })
    ui.hideReview()
    expect(useUi.getState()).toMatchObject({ panelOpen: false, reviewMarks: false })
  }
})
