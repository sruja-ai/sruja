/**
 * The JSON schema for a block's named views (roadmap #199): other diagrams that say the block
 * differently — a deployment, a batch process, a request flow. The marker offers the inside first,
 * then these. They are ways in, not structure: nothing counts them as depth, and the tree rules
 * read only `parent`.
 */
export const namedViewsSchema = {
  type: 'array',
  description: 'Named views beside the inside (roadmap #199): other diagrams that say this block differently. The marker offers the inside first, then these; never counted as depth.',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['label', 'diagram'],
    properties: {
      label: { type: 'string', minLength: 1, description: 'What this view shows, in a word or three: "Deployment".' },
      diagram: { type: 'string', minLength: 1, description: 'The id of the diagram this view opens.' },
    },
  },
} as const
