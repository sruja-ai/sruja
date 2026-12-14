import type { SchemaObject } from 'ajv/dist/2020.js'
import { STEP_TYPES } from './flows.ts'
import { LAYER_ORIENTATIONS } from './layers.ts'
import { LINE_STYLES } from './lines.ts'
import { fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import type { PackManifest, PropField } from '../packs/types.ts'

/**
 * Builds the JSON Schema of the diagram file from the packs that are active. The schema of a
 * property comes from the pack field that defines it, so a new pack needs no schema of its own.
 * `src/model/schema.json` is this schema for the core pack alone, published for editors and
 * assistants. The app itself builds its schema at run time, for whichever packs are active.
 */
export function buildModelSchema(packs: readonly PackManifest[]): SchemaObject {
  const palette = packs.flatMap((pack) => pack.palette ?? [])
  const connection = propsSchema(fieldsOfEdge(packs))
  const nonNegative = { type: 'number', minimum: 0 }

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Architecture review diagram',
    description:
      'A system drawn as blocks and connections, reviewed by rules. Semantics (nodes, edges) and layout are kept apart so the diagram reloads identically.',
    type: 'object',
    // Keys this version does not know are kept, so a file from a newer one loads here.
    additionalProperties: true,
    required: ['version', 'nodes', 'edges'],
    properties: {
      version: { const: 1, description: 'The format version. Only 1 exists.' },
      nodes: { type: 'array', items: { $ref: '#/$defs/block' } },
      edges: { type: 'array', items: { $ref: '#/$defs/connection' } },
      layout: {
        type: 'object',
        description: 'Where each block sits, by block id. A block without an entry is given a position when the file loads. A block inside a group is placed relative to that group.',
        additionalProperties: { $ref: '#/$defs/position' },
      },
      dismissed: {
        type: 'array',
        items: { type: 'string' },
        description: 'Review questions the user put aside, each written "ruleId:targetId".',
      },
      challenge: {
        type: 'string',
        description: 'The id of the challenge the diagram was opened from. One this version does not know is kept as it is.',
      },
      layers: {
        type: 'array',
        description:
          'The stages or concerns of the diagram, such as ingestion, storage and processing, each drawn as a band behind the blocks. A block belongs to one through its "layer".',
        items: {
          type: 'object',
          additionalProperties: true,
          required: ['id', 'name'],
          properties: {
            id: { type: 'string', minLength: 1, description: 'Unique across layers.' },
            name: { type: 'string' },
            order: { type: 'number', description: 'Where the band comes, smallest first. Left out: its place in this list.' },
            orientation: {
              type: 'string',
              enum: [...LAYER_ORIENTATIONS],
              description: '"column" is a band that runs down the canvas, as for stages side by side; "row" runs across it. Left out: "column".',
            },
          },
        },
      },
      flows: {
        type: 'array',
        description:
          'Scenarios that walk an audience through the diagram, step by step. A step that names a block or a connection that is not in the diagram loses that name when the file is read, and it is said in a warning.',
        items: { $ref: '#/$defs/flow' },
      },
      packs: {
        type: 'array',
        description:
          'The packs the diagram was drawn with. Core is always active and comes first. A listed pack that is not installed shows its blocks as generic blocks.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id'],
          properties: { id: { type: 'string', minLength: 1 }, version: { type: 'string' } },
        },
      },
    },
    $defs: {
      flow: {
        type: 'object',
        required: ['id', 'name', 'steps'],
        properties: {
          id: { type: 'string', minLength: 1, description: 'Unique across flows.' },
          name: { type: 'string', minLength: 1, description: 'What the presenter calls the scenario.' },
          steps: { type: 'array', items: { $ref: '#/$defs/step' } },
          base: { type: 'string', minLength: 1, description: 'For a variant: the id of the flow it varies. The steps of that flow up to branchAfter play first.' },
          branchAfter: { type: 'string', minLength: 1, description: 'For a variant: the id of the step of the base flow that this one branches after.' },
        },
      },
      step: {
        type: 'object',
        required: ['id', 'type', 'caption'],
        properties: {
          id: { type: 'string', minLength: 1, description: 'Unique across every step of every flow.' },
          type: {
            type: 'string',
            description: `What kind of beat it is, which decides how it is shown. Known kinds: ${STEP_TYPES.join(', ')}. Another kind loads as a note.`,
          },
          caption: { type: 'string', description: 'What the audience reads for this step, in plain words.' },
          actor: { type: 'string', description: 'Who is acting.' },
          edge: { type: 'string', minLength: 1, description: 'The id of the connection the step travels along.' },
          nodes: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'The ids of the blocks lit up during the step.' },
          failedNodes: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'The ids of the blocks shown as out of action.' },
          parallel: { type: 'array', items: { $ref: '#/$defs/step' }, description: 'Steps that play at the same time as this one.' },
          into: { type: 'boolean', description: 'The step goes into the diagram opened by a block it lights. The step after it is back in this diagram.' },
        },
      },
      block: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'type', 'name'],
        properties: {
          id: { type: 'string', minLength: 1, description: 'Unique across blocks and connections.' },
          type: {
            type: 'string',
            description: `What kind of block this is. Known types: ${palette.map((entry) => entry.type).join(', ')}. "group" is a container for other blocks. Any other type loads as a generic block.`,
          },
          name: { type: 'string' },
          props: true,
          notes: { type: 'string' },
          parent: { type: 'string', minLength: 1, description: 'The id of the group this block sits inside. Its position is then relative to that group.' },
          layer: { type: 'string', minLength: 1, description: 'The id of a layer in the diagram\'s "layers" that this block belongs to.' },
          locked: { type: 'boolean', description: 'A locked block stays where it is when it is dragged.' },
          opens: {
            type: 'string',
            minLength: 1,
            description: 'The id of another diagram that says more about this block: what is inside it, or where it sits among its neighbours. The block carries a marker that opens that diagram.',
          },
          standIn: {
            type: 'boolean',
            description: 'This block only stands for one drawn in full in another diagram, which it opens. The rules ask nothing about it here: they ask where it is drawn in full.',
          },
        },
        allOf: palette.map((entry) => ({
          if: { required: ['type'], properties: { type: { const: entry.type } } },
          then: { properties: { props: { $ref: `#/$defs/props-${entry.type}` } } },
        })),
      },
      connection: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'from', 'to'],
        properties: {
          id: { type: 'string', minLength: 1 },
          from: { type: 'string', description: 'The id of the block at the tail of the arrow.' },
          to: { type: 'string', description: 'The id of the block the arrow points to.' },
          props: { $ref: '#/$defs/props-connection' },
          line: { type: 'string', enum: LINE_STYLES.map((style) => style.value), description: 'How the connection is drawn. One left out is "smooth".' },
          label: { type: 'string', description: 'A few words shown on the connection, such as what it carries. With none, what the connection does and how it is carried are shown instead.' },
        },
      },
      position: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y', 'w', 'h'],
        properties: { x: { type: 'number' }, y: { type: 'number' }, w: { ...nonNegative, exclusiveMinimum: 0 }, h: { ...nonNegative, exclusiveMinimum: 0 } },
      },
      'props-connection': {
        ...connection,
        // Whether the caller waits is written beside what a connection does, for a version that reads only it.
        properties: {
          call: { type: 'string', enum: ['sync', 'async'], description: 'Whether the one at the tail of the arrow waits for an answer. Follows from "interaction", and is kept beside it for older versions. A file from before "interaction" was recorded has only this: one that did not wait was sending a message.' },
          ...connection.properties,
        },
      },
      ...Object.fromEntries(palette.map((entry) => [`props-${entry.type}`, propsSchema(fieldsOfNode(packs, entry.type))])),
    },
  }
}

/** The schema of a properties object: known properties are typed, unknown ones are allowed. */
function propsSchema(fields: readonly PropField[]): SchemaObject {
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
