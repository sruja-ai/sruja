import type { ErrorObject } from 'ajv/dist/2020.js'

/** Returns a schema error as one line: where it is, then what is wrong. `root` names the whole file. */
export function describeSchemaError(error: ErrorObject, root: string): string {
  const where = location(error.instancePath, root)
  const { keyword, message, params } = error

  switch (keyword) {
    case 'required':
      return `${where}: is missing "${params.missingProperty}"`
    case 'type': {
      // A property that may be one of several kinds, such as a number or null, lists them with "or".
      const kinds: string[] = Array.isArray(params.type) ? params.type : [String(params.type)]
      return `${where}: must be ${kinds.join(' or ')}`
    }
    case 'enum':
      return `${where}: must be one of ${(params.allowedValues as string[]).map((value) => JSON.stringify(value)).join(', ')}`
    case 'const':
      return `${where}: must be ${JSON.stringify(params.allowedValue)}`
    case 'minimum':
      return `${where}: must be at least ${params.limit}`
    case 'maximum':
      return `${where}: must be at most ${params.limit}`
    case 'additionalProperties':
      return `${where}: has "${params.additionalProperty}", which is not a known field`
    default:
      return `${where}: ${message}`
  }
}

/** Turns Ajv's "/nodes/0/props" into "nodes[0].props". */
function location(pointer: string, root: string): string {
  if (pointer === '') return root
  return pointer
    .split('/')
    .slice(1)
    .map((part) => (/^\d+$/.test(part) ? `[${part}]` : part.replace(/~1/g, '/').replace(/~0/g, '~')))
    .reduce((path, part) => (part.startsWith('[') || path === '' ? path + part : `${path}.${part}`), '')
}
