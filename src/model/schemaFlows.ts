import { SCENE_PURPOSES } from './types.ts'
import { STEP_TYPES } from './flows.ts'

/** Shared definitions for scenarios, variants and product briefs. */
export const flowDefinitions = {
  flow: {
    type: 'object',
    required: ['id', 'name', 'steps'],
    properties: {
      id: { type: 'string', minLength: 1, description: 'Unique across flows.' },
      name: { type: 'string', minLength: 1, description: 'What the presenter calls the scenario.' },
      steps: { type: 'array', items: { $ref: '#/$defs/step' } },
      brief: { const: true, description: 'A single-diagram product brief. Its steps carry scene details.' },
      base: { type: 'string', minLength: 1, description: 'For a variant: the id of the flow it varies. The steps of that flow up to branchAfter play first.' },
      branchAfter: { type: 'string', minLength: 1, description: 'For a variant: the id of the step of the base flow that this one branches after.' },
      // Not checked here: earlier versions accepted any value, and a wrong one must not refuse the whole file.
      externalLinks: {
        description: 'Links to records kept elsewhere: a list of the same shape as on a block. Anything else is left out when the file is read, with a warning.',
        examples: [[{ url: 'https://tracker.example.com/item/42', label: 'Retry the charge' }]],
      },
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
      scene: {
        type: 'object',
        required: ['purpose', 'heading'],
        properties: {
          purpose: { enum: SCENE_PURPOSES },
          heading: { type: 'string' },
          durationMs: { type: 'integer', minimum: 2000, maximum: 60000 },
          implementations: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Implementation step ids in this brief.' },
          open: { const: true, description: 'An explicitly open requirement.' },
          missingFocus: { const: true, description: 'A target was lost. Ask the author to choose a replacement.' },
        },
      },
      actor: { type: 'string', description: 'Who is acting.' },
      edge: { type: 'string', minLength: 1, description: 'The id of the connection the step travels along.' },
      nodes: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'The ids of the blocks lit up during the step.' },
      failedNodes: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'The ids of the blocks shown as out of action.' },
      parallel: { type: 'array', items: { $ref: '#/$defs/step' }, description: 'Steps that play at the same time as this one.' },
      diagram: { type: 'string', minLength: 1, description: 'The id of the diagram this step belongs to, when it is not the scenario\'s own.' },
      into: { type: 'boolean', description: 'The step goes into the diagram opened by a block it lights.' },
      out: { type: 'boolean', description: 'The step comes back up one level, to the diagram above.' },
    },
  },
}
