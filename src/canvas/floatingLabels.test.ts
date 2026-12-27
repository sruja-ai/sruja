import { describe, expect, it } from 'vitest'
import { placeFloatingLabels } from './floatingLabels.ts'
import type { FloatingLabelTarget, ScreenRect } from './floatingLabels.ts'

function overlaps(a: ScreenRect, b: ScreenRect): boolean {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)
}

describe('floating label placement', () => {
  const bounds = { w: 600, h: 400 }

  it('places a label just above its block when space allows', () => {
    const target: FloatingLabelTarget = { id: 'a', text: 'API gateway', rect: { x: 200, y: 150, w: 60, h: 16 }, labelW: 90, labelH: 20, primary: true }
    const [placed] = placeFloatingLabels([target], [target.rect], bounds)
    expect(placed).toBeDefined()
    expect(placed!.placed.y).toBeLessThan(target.rect.y)
    expect(overlaps(placed!.placed, target.rect)).toBe(false)
  })

  it('places below when another focused block blocks the space above', () => {
    const upper: ScreenRect = { x: 180, y: 120, w: 100, h: 24 }
    const target: FloatingLabelTarget = { id: 'b', text: 'Slot cache', rect: { x: 200, y: 150, w: 60, h: 16 }, labelW: 80, labelH: 20, primary: false }
    const [placed] = placeFloatingLabels([target], [upper, target.rect], bounds)
    expect(placed).toBeDefined()
    expect(placed!.placed.y).toBeGreaterThanOrEqual(target.rect.y + target.rect.h)
    expect(overlaps(placed!.placed, upper)).toBe(false)
    expect(overlaps(placed!.placed, target.rect)).toBe(false)
  })

  it('avoids overlapping both focused blocks and previously placed labels', () => {
    const targets: FloatingLabelTarget[] = [
      { id: 'a', text: 'Appointment service', rect: { x: 200, y: 150, w: 50, h: 16 }, labelW: 130, labelH: 20, primary: true },
      { id: 'b', text: 'Appointments DB', rect: { x: 270, y: 150, w: 50, h: 16 }, labelW: 110, labelH: 20, primary: false },
      { id: 'c', text: 'Rota service', rect: { x: 200, y: 180, w: 50, h: 16 }, labelW: 90, labelH: 20, primary: false },
    ]
    const obstacles = targets.map((t) => t.rect)
    const placed = placeFloatingLabels(targets, obstacles, bounds)

    for (let i = 0; i < placed.length; i++) {
      for (const obs of obstacles) {
        expect(overlaps(placed[i]!.placed, obs)).toBe(false)
      }
      for (let j = i + 1; j < placed.length; j++) {
        expect(overlaps(placed[i]!.placed, placed[j]!.placed)).toBe(false)
      }
    }
  })

  it('clamps floating labels inside narrow phone bounds', () => {
    const phone = { w: 390, h: 600 }
    const target: FloatingLabelTarget = { id: 'edge', text: 'Long service name here', rect: { x: 2, y: 4, w: 30, h: 12 }, labelW: 160, labelH: 20, primary: true }
    const [placed] = placeFloatingLabels([target], [target.rect], phone)
    expect(placed!.placed.x).toBeGreaterThanOrEqual(6)
    expect(placed!.placed.x + placed!.placed.w).toBeLessThanOrEqual(phone.w - 6)
    expect(placed!.placed.y).toBeGreaterThanOrEqual(6)
  })
})
