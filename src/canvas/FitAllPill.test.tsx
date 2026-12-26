import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactFlowInstance } from '@xyflow/react'
import { FitAllPill } from './FitAllPill.tsx'

/*
 * The word over the canvas where a first fit stopped at the readable floor: it says what is on show, offers the whole
 * drawing, and goes away when it is used or put away.
 */

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('./focus.ts', async (original) => ({ ...(await original<typeof import('./focus.ts')>()), fitWhole: vi.fn() }))

import { fitWhole } from './focus.ts'

const flow = { fitView: vi.fn() } as unknown as ReactFlowInstance

/** An element as React drew it: the marks a reader finds it by, and the presses it answers. */
type Shown = {
  className?: string
  children?: unknown
  onClick?: (event: unknown) => void
  'aria-label'?: string
}

/** One draw of the pill, with the controls it attached. */
function draw(onPutAway: () => void = () => undefined): { markup: string; parts: Shown[] } {
  const before = vi.mocked(jsxDEV).mock.calls.length
  const markup = renderToStaticMarkup(<FitAllPill flow={flow} onPutAway={onPutAway} />)
  const parts = vi.mocked(jsxDEV).mock.calls.slice(before).map(([, props]) => props as Shown)
  return { markup, parts }
}

const wearing = (parts: Shown[], className: string): Shown => {
  const hit = parts.find((one) => (one.className ?? '').split(' ').includes(className))
  if (!hit) throw new Error(`Nothing is drawn for ${className}`)
  return hit
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('the word about a floored first fit', () => {
  it('says what is on show, and offers Fit all beside a way to put it away', () => {
    const { markup, parts } = draw()
    expect(markup).toContain('Showing part of this diagram')
    expect(wearing(parts, 'canvas-fitall__fit').children).toContain('Fit all')
    expect(wearing(parts, 'canvas-fitall__away')['aria-label']).toBe('Dismiss Fit all')
  })

  it('fits the whole drawing, past the floor, and puts itself away when Fit all is pressed', () => {
    const putAway = vi.fn()
    wearing(draw(putAway).parts, 'canvas-fitall__fit').onClick?.({})
    expect(vi.mocked(fitWhole)).toHaveBeenCalledExactlyOnceWith(flow)
    expect(putAway).toHaveBeenCalledExactlyOnceWith()
  })

  it('puts itself away without moving the view when the word is dismissed', () => {
    const putAway = vi.fn()
    wearing(draw(putAway).parts, 'canvas-fitall__away').onClick?.({})
    expect(fitWhole).not.toHaveBeenCalled()
    expect(putAway).toHaveBeenCalledExactlyOnceWith({})
  })
})
