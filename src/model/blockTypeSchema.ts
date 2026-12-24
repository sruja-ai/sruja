import type { SchemaObject } from 'ajv/dist/2020.js'

/** The schema of one block type a diagram defines, in its `blocks`. A block library uses the same fields and asks for more of them. */
export const blockTypeSchema = {
  type: 'object',
  // Only the id is asked of the file itself: a block that is not well formed is left out when
  // it is opened, with a word about which, and the drawing goes on loading.
  required: ['type'],
  properties: {
    type: { type: 'string', minLength: 1, description: 'The id of the block type, made from its name. Two kinds of block cannot share one.' },
    label: { type: 'string', minLength: 1, maxLength: 40, description: 'What the block is called in the panel and on the canvas.' },
    icon: { type: 'string', description: 'The key of an icon the canvas knows how to draw. Left out when the block uses the icon of the kind it extends.' },
    colour: { type: 'string', description: 'One of the twelve colours the blocks use.' },
    category: { type: 'string', description: 'Where it sits in the blocks panel. A new name makes a category, after the core\'s.' },
    extends: { type: 'string', description: 'The core kind this type extends. Use "general-concept" for a concept that has no built-in questions about its type.' },
    defaults: { type: 'object', description: 'The properties it starts with, by key.' },
    props: {
      type: 'array',
      maxItems: 8,
      description: 'The properties of its own, up to eight. The key is made from the label.',
      items: {
        type: 'object',
        required: ['key', 'label', 'type'],
        properties: {
          key: { type: 'string', minLength: 1 },
          label: { type: 'string', minLength: 1 },
          type: { type: 'string', enum: ['number', 'boolean', 'enum', 'text'] },
          nullable: { type: 'boolean' },
          options: {
            type: 'array',
            maxItems: 8,
            items: { type: 'object', required: ['value', 'label'], properties: { value: { type: 'string' }, label: { type: 'string' } }, additionalProperties: false },
          },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
} satisfies SchemaObject
