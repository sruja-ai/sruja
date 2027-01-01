import { expect, it, vi } from 'vitest'
import { CheckerUnavailableError } from '../model/validate.ts'
import { diagramFilename, importDiagram } from './importExport.ts'

const loadReader = vi.hoisted(() => vi.fn())
vi.mock('./parseDrawing.ts', () => {
  loadReader()
  throw new TypeError('The reader chunk is offline')
})

it('loads the file reader only on import and distinguishes an unavailable reader from invalid data', async () => {
  expect(diagramFilename('Order service')).toBe('order-service.json')
  expect(loadReader).not.toHaveBeenCalled()
  await expect(importDiagram('{"version":1,"nodes":[],"edges":[]}')).rejects.toBeInstanceOf(CheckerUnavailableError)
  expect(loadReader).toHaveBeenCalledOnce()
})
