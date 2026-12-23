import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'

const zoomState = vi.hoisted(() => ({ zoom: 0.71 }))
const zoomTo = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
const cameraTime = vi.hoisted(() => vi.fn((ms: number) => ms))

vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()),
  useViewport: () => ({ x: 0, y: 0, zoom: zoomState.zoom }),
  useReactFlow: () => ({ zoomTo }),
}))

vi.mock('../state/playback.ts', () => ({ cameraTime }))

import { ZoomReadout } from './ZoomReadout.tsx'

describe('ZoomReadout', () => {
  beforeEach(() => {
    zoomState.zoom = 0.71
    zoomTo.mockClear()
    cameraTime.mockClear()
    cameraTime.mockImplementation((ms: number) => ms)
  })

  it('shows the rounded zoom percentage with an accessible reset label', () => {
    const html = renderToStaticMarkup(<ZoomReadout onReset={() => undefined} />)

    expect(html).toContain('>71%<')
    expect(html).toContain('aria-label="Zoom 71%. Reset to 100%"')
    expect(html).toContain('title="Reset zoom to 100%"')
    expect(html).toContain('canvas__zoom-readout')
  })

  it('leaves whole-diagram follow mode and zooms to 100% respecting reduced motion', () => {
    const onReset = vi.fn()
    cameraTime.mockReturnValue(0)
    const element = ZoomReadout({ onReset }) as ReactElement<{ onClick: () => void }>

    element.props.onClick()

    expect(onReset).toHaveBeenCalledTimes(1)
    expect(cameraTime).toHaveBeenCalledWith(200)
    expect(zoomTo).toHaveBeenCalledWith(1, { duration: 0 })
  })
})
