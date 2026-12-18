import type { SchemaObject } from 'ajv/dist/2020.js'
import type { PropField } from '../packs/types.ts'

/** The schema of a properties object: known properties are typed, unknown ones are allowed. */
export function propsSchema(fields: readonly PropField[]): SchemaObject {
  return {
    type: 'object',
    description: 'Properties of this block or connection. A missing property takes the default for its type.',
    additionalProperties: true,
    properties: Object.fromEntries(fields.map((field) => [field.key, fieldSchema(field)])),
  }
}

function fieldSchema(field: PropField): SchemaObject {
  switch (field.type) {
    case 'number': {
      // A step of one means only whole numbers make sense.
      const kind = field.step === 1 ? 'integer' : 'number'
      const schema: SchemaObject = { type: field.nullable ? [kind, 'null'] : kind }
      if (field.min !== undefined) schema.minimum = field.min
      if (field.max !== undefined) schema.maximum = field.max
      return schema
    }
    case 'boolean':
      return { type: 'boolean' }
    case 'enum':
      return { type: 'string', enum: field.options.map((option) => option.value) }
    case 'multienum':
      return { type: 'array', items: { type: 'string', enum: field.options.map((option) => option.value) } }
    case 'text':
      return { type: 'string' }
  }
}
