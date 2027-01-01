import { expect, it } from 'vitest'
import system from '../../architecture/system.json?raw'
import { parseDrawing } from '../io/parseDrawing.ts'
import type { Rect } from '../model/groups.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { core } from '../packs/core/manifest.ts'
import { routesOf } from './routing.ts'

it('keeps the steep agent and parallel service labels clear of blocks and other labels', async () => {
  const drawing = await parseDrawing(system, packRegistry)
  if (!drawing.ok) throw new Error(drawing.errors.join(', '))
  const routes = routesOf(drawing.model, new Set(), [core])
  for (const id of ['remote-read', 'assistant-question']) {
    const route = routes.get(id)!
    const label = route.label!
    const touches = (box: Rect) => label.x < box.x + box.w && box.x < label.x + label.w &&
      label.y < box.y + box.h && box.y < label.y + label.h
    expect(Object.values(drawing.model.layout).filter(touches)).toEqual([])
    for (const other of routes.values()) {
      if (other !== route && other.label) expect(touches(other.label)).toBe(false)
    }
    expect(route.lines.length).toBeGreaterThan(1)
  }
})
