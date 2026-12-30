import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUi } from './ui.ts'

describe('the light on the connection just made', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    useUi.setState({ flashEdge: null })
  })

  it('says which line is lit, and goes dark again by itself', () => {
    useUi.getState().setFlashEdge('e1')
    expect(useUi.getState().flashEdge).toBe('e1')
    vi.advanceTimersByTime(1200)
    expect(useUi.getState().flashEdge).toBeNull()
  })

  it('replaces one light with another, and the latest is the one that goes dark', () => {
    useUi.getState().setFlashEdge('e1')
    useUi.getState().setFlashEdge('e2')
    expect(useUi.getState().flashEdge).toBe('e2')
    vi.advanceTimersByTime(1200)
    expect(useUi.getState().flashEdge).toBeNull()
  })
})
