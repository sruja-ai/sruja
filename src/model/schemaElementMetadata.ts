import { categories, statuses } from './concerns.ts'
import { EVIDENCE_ORIGINS } from './evidence.ts'

/** The JSON schema for where each property value of a block or connection came from. */
export const evidenceSchema = {
  type: 'object',
  description: 'Where each property value came from, by property key, and whether a person confirmed it. Left out when nothing is recorded.',
  additionalProperties: {
    type: 'object',
    additionalProperties: false,
    required: ['origin'],
    properties: {
      origin: { type: 'string', enum: EVIDENCE_ORIGINS, description: 'Who or what supplied the value.' },
      certainty: { enum: ['unknown', 'assumed', 'verified'] },
      reviewHistory: {
        type: 'array', items: {
          type: 'object', additionalProperties: false, required: ['state', 'at', 'by'],
          properties: {
            state: { enum: ['unknown', 'assumed', 'verified'] },
            count: { type: 'integer', minimum: 0 },
            note: { type: 'string', maxLength: 500 },
            source: { type: 'string', maxLength: 500 },
            at: { type: 'string' }, by: { type: 'string' },
          },
        },
      },
      actor: { type: 'string', minLength: 1, description: 'The person or agent that supplied it.' },
      tool: { type: 'string', minLength: 1, description: 'The tool that generated it, such as an importer.' },
      at: { type: 'string', minLength: 1, description: 'ISO time when it was supplied.' },
      confidence: { type: 'number', minimum: 0, maximum: 1, description: 'How sure an estimate is, from 0 to 1.' },
      confirmedBy: { type: 'string', minLength: 1, description: 'Who confirmed the value. A changed value loses its confirmation.' },
      confirmedAt: { type: 'string', minLength: 1, description: 'ISO time when it was confirmed.' },
    },
  },
} as const

/** The JSON schema for links to records kept elsewhere, on a block, a connection or the diagram. */
export const externalLinksSchema = {
  type: 'array',
  description: 'Links to records kept elsewhere, such as an issue in any tracker. Never fetched, and left out of shared copies. Omitted when there are none.',
  items: {
    type: 'object',
    required: ['url'],
    properties: {
      url: { type: 'string', description: 'An HTTP or HTTPS address without a user name or password. Any other is left out when the file is read, with a warning.' },
      label: { type: 'string', description: 'What a person calls the link.' },
    },
  },
} as const

export const concernsSchema = {
  type: 'array',
  items: {
    type: 'object', additionalProperties: false, required: ['category', 'status', 'impact'],
    properties: {
      category: { enum: categories }, status: { enum: statuses }, impact: { type: 'string', pattern: '\\S' },
      owner: { type: 'string' }, assessed: { type: 'string' }, source: { type: 'string' },
    },
  },
} as const
