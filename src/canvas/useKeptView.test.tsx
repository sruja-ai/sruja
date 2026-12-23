import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isPassingMove, movePassing } from './passingMove.ts'
import { useKeptView } from './useKeptView.ts'

const leaveWhole = vi.fn()
const keep = vi.fn()
const VIEW = { x: 10, y: 20, zoom: 1 }
let moves: ReturnType<typeof useKeptView>

/** Reports the end of a move as React Flow does: in a timer it sets before the move settles. */
const reportEnd = (event: MouseEvent | null) => void setTimeout(() => moves.onMoveEnd(event, VIEW), 0)

beforeEach(() => {
  vi.useFakeTimers()
  leaveWhole.mockReset()
  keep.mockReset()
  function Canvas() {
    moves = useKeptView(leaveWhole, keep)
    return null
  }
  renderToStaticMarkup(<Canvas />)
})

afterEach(() => vi.useRealTimers())

it('keeps the view a move made by code ends at', async () => {
  reportEnd(null)
  await vi.runAllTimersAsync()
  expect(keep).toHaveBeenCalledWith(VIEW)
})

it('does not keep the view of a move made only to look, and keeps the next one', async () => {
  void movePassing(async () => reportEnd(null))
  await vi.runAllTimersAsync()
  expect(keep).not.toHaveBeenCalled()
  expect(isPassingMove()).toBe(false)

  reportEnd(null)
  await vi.runAllTimersAsync()
  expect(keep).toHaveBeenCalledTimes(1)
})

it('keeps a move made by hand that stops one made only to look', async () => {
  void movePassing(async () => reportEnd({} as MouseEvent))
  await vi.runAllTimersAsync()
  expect(keep).toHaveBeenCalledTimes(1)
  expect(leaveWhole).toHaveBeenCalledTimes(1)
})

it('goes on keeping views after a move to look is refused', async () => {
  await expect(movePassing(async () => Promise.reject(new Error('gone')))).rejects.toThrow('gone')
  await vi.runAllTimersAsync()
  expect(isPassingMove()).toBe(false)
})
