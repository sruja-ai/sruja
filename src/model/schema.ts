import type { SchemaObject } from 'ajv/dist/2020.js'
import { STEP_TYPES } from './flows.ts'
import { DIAGRAM_LEVELS } from './levels.ts'
import { LAYER_ORIENTATIONS } from './layers.ts'
import { LINE_STYLES } from './lines.ts'
import { fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import type { PackManifest } from '../packs/types.ts'
import { propsSchema } from './propSchema.ts'
import { namedViewsSchema } from './schemaViews.ts'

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
      level: {
        type: 'string',
        description: `The level the diagram is drawn at, from C4: the system among the people and systems around it ("system-context"), the containers that make it up ("containers"), or the parts inside one container ("components"). Left out when it is none of them. Known levels: ${DIAGRAM_LEVELS.join(', ')}. One this version does not know is left out when the file is read, with a warning.`,
      },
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
      dismissalNotes: {
        type: 'object',
        description: 'Why each question was put aside, by the question\'s key. A question whose every target is gone may leave its reason behind, where nothing reads it.',
        additionalProperties: { type: 'string' },
      },
      blocks: {
        type: 'array',
        description: 'Block types this drawing defines, each a kind of a core type, so the rules read it as they read that type. Twenty at most.',
        items: {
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
            extends: { type: 'string', description: 'The core kind of block this is: the rules read it as they read that kind.' },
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
        },
      },
      comments: {
        type: 'array',
        description: 'Comments pinned to blocks, connections or questions, in the order they were written.',
        items: {
          type: 'object',
          required: ['id', 'target', 'author', 'at', 'text'],
          properties: {
            id: { type: 'string', minLength: 1, description: 'Unique across the diagram\'s comments.' },
            target: { type: 'string', minLength: 1, description: 'What the comment is pinned to: a block\'s id, a connection\'s id, or a question\'s key. One that names nothing still there is kept, and listed apart as belonging to nothing.' },
            author: { type: 'string', minLength: 1, description: 'Who wrote it. Nothing says an author is who they say.' },
            at: { type: 'string', description: 'When it was written, as an ISO time.' },
            text: { type: 'string', minLength: 1, maxLength: 500, description: 'What it says, in up to 500 words.' },
          },
          additionalProperties: false,
        },
      },
      challenge: {
        type: 'string',
        description: 'The id of the challenge the diagram was opened from. One this version does not know is kept as it is.',
      },
      checked: {
        type: 'object',
        additionalProperties: false,
        required: ['by', 'at'],
        description: 'Who last marked this diagram as checked and when (ISO date).',
        properties: {
          by: { type: 'string', minLength: 1, description: 'Person who marked the diagram as checked.' },
          at: { type: 'string', minLength: 1, description: 'ISO date when the diagram was checked.' },
        },
      },
      about: {
        type: 'object',
        additionalProperties: false,
        description:
          'Ownership and operational link defaults for the whole diagram: what a block that names nothing inherits, after the groups it sits inside. Omitted when empty.',
        properties: {
          owner: { type: 'string', minLength: 1, description: 'Default owner for blocks that name none.' },
          repository: { type: 'string', minLength: 1, description: 'Default repository link.' },
          docs: { type: 'string', minLength: 1, description: 'Default documentation link.' },
          api: { type: 'string', minLength: 1, description: 'Default API definition link.' },
          dashboard: { type: 'string', minLength: 1, description: 'Default operational dashboard link.' },
          runbook: { type: 'string', minLength: 1, description: 'Default operational runbook link.' },
        },
      },
      overview: {
        type: 'object',
        additionalProperties: false,
        description:
          'What the system says of itself in the overview (roadmap #206): a purpose in plain words, and the journeys chosen to stand for its outcomes, in the order they are told. Written on the system\'s top diagram. Omitted until a maintainer writes any of it.',
        properties: {
          purpose: { type: 'string', minLength: 1, description: 'The system\'s purpose, in the maintainer\'s own words.' },
          journeys: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['diagram', 'flow'],
              properties: {
                diagram: { type: 'string', minLength: 1, description: 'Id of the diagram that records the journey.' },
                flow: { type: 'string', minLength: 1, description: 'Id of the flow, in that diagram, that tells it.' },
              },
            },
            description: 'The journeys that stand for the system\'s outcomes, in the order they are told.',
          },
        },
      },
      reviewBaseline: {
        type: 'object',
        additionalProperties: false,
        required: ['at', 'by', 'snapshot'],
        description:
          'The compact baseline marking the diagram as checked recorded (roadmap #173): what the drawing meant then, as a projection with the layout left out. Kept locally, so an old checked date without one says comparison unavailable. Omitted on diagrams checked before baselines were kept.',
        properties: {
          at: { type: 'string', description: 'When the review was marked, as an ISO date.' },
          by: { type: 'string', description: 'Who marked it.' },
          snapshot: { type: 'string', description: 'The projection of the drawing as reviewed: blocks, connections, settings, questions put aside, rules switched on — layout aside.' },
        },
      },
      deployed: {
        type: 'object',
        additionalProperties: false,
        required: ['scope', 'mappings', 'ignored'],
        description:
          'What repeated imports of one deployment remember (roadmap #171): the scope, the renames confirmed in it, the differences put aside, and what the last import saw. Identifiers only — never a raw infrastructure file or a credential. Omitted until an import is confirmed.',
        properties: {
          scope: { type: 'string', minLength: 1, description: 'The scope the identifiers were confirmed in, such as "kubernetes:production".' },
          mappings: { type: 'object', additionalProperties: { type: 'string' }, description: 'Confirmed renames: a deployed identity, scope-prefixed, and the block id it is.' },
          ignored: { type: 'array', items: { type: 'string' }, description: 'Differences put aside on purpose, by identity key. The key names the block kind, so a material change to the same name is raised again.' },
          last: {
            type: 'object',
            additionalProperties: false,
            required: ['at', 'unresolved', 'partial'],
            properties: {
              at: { type: 'string', description: 'When the last reconciliation ran, as an ISO date.' },
              unresolved: { type: 'number', description: 'How many differences were left without a yes.' },
              partial: { type: 'boolean', description: 'True when the input named fewer blocks than the drawing has: such a reading cannot say the absent ones are gone.' },
            },
          },
        },
      },
      decisions: {
        type: 'array',
        description:
          'Architecture decisions kept beside what they were about (roadmap #172): one sentence, or a link to the ADR that says more, with why and the trade-offs. A decision whose block or connection is gone stays, and is listed apart. Omitted when there are none.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'target', 'statement', 'status'],
          properties: {
            id: { type: 'string', minLength: 1, description: 'Unique across the diagram\'s decisions.' },
            target: { type: 'string', minLength: 1, description: 'The id of the block or connection it was about, or the literal "diagram" for the drawing itself. A target that is gone leaves the decision discoverable.' },
            statement: { type: 'string', minLength: 1, description: 'One sentence: what was decided.' },
            context: { type: 'string', description: 'What was known when it was made.' },
            tradeoffs: { type: 'string', description: 'What the choice gives up.' },
            link: { type: 'string', description: 'A link to the ADR that says more. Restricted to http(s) links where it opens.' },
            date: { type: 'string', description: 'When it was decided, as an ISO date, when one was given.' },
            status: { type: 'string', enum: ['accepted', 'superseded'], description: 'A superseded decision is kept for its rationale.' },
            supersedes: { type: 'string', description: 'The id of the decision this one replaces.' },
          },
        },
      },
      externalLinks: { $ref: '#/$defs/externalLinks' },
      enabledRules: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        description: 'Optional rules (off by default) switched on for this diagram.',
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
          diagram: { type: 'string', minLength: 1, description: 'The id of the diagram this step belongs to, when it is not the scenario\'s own.' },
          into: { type: 'boolean', description: 'The step goes into the diagram opened by a block it lights.' },
          out: { type: 'boolean', description: 'The step comes back up one level, to the diagram above.' },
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
          views: namedViewsSchema,
          opens: {
            type: 'string',
            minLength: 1,
            description: 'The id of another diagram that says more about this block: what is inside it, or where it sits among its neighbours. The block carries a marker that opens that diagram.',
          },
          standIn: {
            anyOf: [
              {
                type: 'boolean',
                description: 'This block only stands for one drawn in full in another diagram, which it opens. The rules ask nothing about it here: they ask where it is drawn in full. `true` is the older form, which does not name the original.',
              },
              {
                type: 'object',
                additionalProperties: false,
                required: ['diagram', 'block'],
                properties: {
                  diagram: { type: 'string', minLength: 1, description: 'The id of the diagram where the original is drawn in full.' },
                  block: { type: 'string', minLength: 1, description: 'The id of the block this one stands for.' },
                },
                description: 'This block only stands for one drawn in full in another diagram, which it opens. The rules ask nothing about it here: they ask where it is drawn in full. Name and type follow that block; place, size and connections stay its own.',
              },
            ],
          },
          about: {
            type: 'object',
            additionalProperties: false,
            description: 'Who owns this block and where its repository, docs, API, dashboard and runbook live. Omitted when empty; never drawn on exported pictures.',
            properties: {
              owner: { type: 'string', minLength: 1, description: 'Team or person who owns this block.' },
              repository: { type: 'string', minLength: 1, description: 'Link to the source repository.' },
              docs: { type: 'string', minLength: 1, description: 'Link to documentation.' },
              api: { type: 'string', minLength: 1, description: 'Link to an OpenAPI or protobuf definition.' },
              dashboard: { type: 'string', minLength: 1, description: 'Link to an operational dashboard.' },
              runbook: { type: 'string', minLength: 1, description: 'Link to an operational runbook.' },
            },
          },
          evidence: { $ref: '#/$defs/evidence' },
          externalLinks: { $ref: '#/$defs/externalLinks' },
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
          evidence: { $ref: '#/$defs/evidence' },
          externalLinks: { $ref: '#/$defs/externalLinks' },
        },
      },
      evidence: {
        type: 'object',
        description: 'Where each property value came from, by property key, and whether a person confirmed it. Left out when nothing is recorded.',
        additionalProperties: {
          type: 'object',
          additionalProperties: false,
          required: ['origin'],
          properties: {
            origin: { type: 'string', enum: ['human', 'imported', 'inferred', 'generated'], description: 'Who or what supplied the value.' },
            actor: { type: 'string', minLength: 1, description: 'The person or agent that supplied it.' },
            tool: { type: 'string', minLength: 1, description: 'The tool that generated it, such as an importer.' },
            at: { type: 'string', minLength: 1, description: 'ISO time when it was supplied.' },
            confidence: { type: 'number', minimum: 0, maximum: 1, description: 'How sure an estimate is, from 0 to 1.' },
            confirmedBy: { type: 'string', minLength: 1, description: 'Who confirmed the value. A changed value loses its confirmation.' },
            confirmedAt: { type: 'string', minLength: 1, description: 'ISO time when it was confirmed.' },
          },
        },
      },
      externalLinks: {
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
