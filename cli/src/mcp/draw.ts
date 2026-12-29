import { Ajv2020 } from 'ajv/dist/2020.js'
import { buildDraft, type Draft } from '../../../src/model/draft.ts'
import { InputError } from '../readInput.ts'
import { drawInput } from './contract.ts'

const ajv = new Ajv2020()
const validate = ajv.compile<Draft>(drawInput)

export function drawDiagram(args: unknown) {
  if (!validate(args)) throw new InputError('Invalid draft: ' + ajv.errorsText(validate.errors))
  return buildDraft(args)
}
