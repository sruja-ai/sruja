import { drawingProblems } from '../../src/io/drawingLimits.ts'
import { InputError } from './readInput.ts'

/** Apply headless limits to the whole bundle before resolving packs or following diagram links. */
export function drawingValue(text: string, command = 'context'): unknown {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new InputError(command + ' requires a JSON drawing')
  }
  const problems = drawingProblems(raw, command)
  if (problems.length) throw new InputError(problems.join('\n'))
  return raw
}
