import type { SchemaObject } from 'ajv/dist/2020.js'
import { BLOCK_SHAPES } from './blockShapes.ts'
import { blockTypeSchema } from './blockTypeSchema.ts'
import { CUSTOM_BLOCK_LIMIT } from './defaults.ts'

/** The format version of a block library file that this app reads and writes. */
export const BLOCK_LIBRARY_FORMAT = 1

const FILLED = '\\S'

/**
 * The JSON Schema of a block library file. `src/model/block-library.schema.json` is this schema, published for editors
 * and assistants. A block type has the fields it has in a diagram, but every required one must be there: a diagram can
 * leave out one malformed type and open, while a library is refused whole.
 */
export function buildBlockLibrarySchema(): SchemaObject {
  const { properties } = blockTypeSchema
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Block library',
    description: 'Block types a team defines once and adds to many diagrams. Data only: nothing in it is run or fetched.',
    type: 'object',
    additionalProperties: false,
    required: ['schemaVersion', 'id', 'name', 'version', 'blocks'],
    properties: {
      schemaVersion: { const: BLOCK_LIBRARY_FORMAT, description: 'The format version. Only 1 exists.' },
      id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]*$', maxLength: 80, description: 'What the library is known by. It stays the same in every version.' },
      name: { type: 'string', pattern: FILLED, maxLength: 80 },
      version: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9.+_-]*$', maxLength: 40, description: 'The version of this content, such as "1.2.0". Change it when the block types change.' },
      maintainer: { type: 'string', maxLength: 80, description: 'The team that looks after it.' },
      description: { type: 'string', maxLength: 400 },
      blocks: {
        type: 'array',
        minItems: 1,
        maxItems: CUSTOM_BLOCK_LIMIT,
        items: {
          ...blockTypeSchema,
          required: ['type', 'label', 'colour', 'category', 'extends'],
          properties: {
            ...properties,
            shape: { enum: BLOCK_SHAPES, description: 'The outline of the block type. The default card is omitted.' },
            type: { ...properties.type, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$' },
            label: { ...properties.label, pattern: FILLED },
            // The colour is written into a style, so only a plain colour is taken and never an address to fetch.
            colour: { ...properties.colour, pattern: '^#[0-9A-Fa-f]{6}$' },
            category: { ...properties.category, pattern: FILLED },
          },
        },
      },
    },
  }
}
