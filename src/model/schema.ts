import { RESOURCE_MATCH_LIMIT, RESOURCE_SCOPE_TEXT_LIMIT, RESOURCE_ID_LIMIT, RESOURCE_NAME_LIMIT, RESOURCE_OBSERVED_AT_LIMIT } from './resourceMatches.ts'
import { RESPONSIBILITY_LIMIT, RESPONSIBILITY_TEXT_LIMIT } from './responsibilities.ts'
import type { SchemaObject } from 'ajv/dist/2020.js'
import { BLOCK_SHAPES } from './blockShapes.ts'
import { STEP_TYPES } from './flows.ts'
import { DIAGRAM_LEVELS } from './levels.ts'
import { LAYER_ORIENTATIONS } from './layers.ts'
import { LINE_STYLES } from './lines.ts'
import { fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import type { PackManifest } from '../packs/types.ts'
import { blockTypeSchema } from './blockTypeSchema.ts'
import { propsSchema } from './propSchema.ts'
import { concernsSchema, evidenceSchema, externalLinksSchema } from './schemaElementMetadata.ts'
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
      version: { const: SUPPORTED_DIAGRAM_VERSION, description: 'The format version. Only 1 exists.' },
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
        items: blockTypeSchema,
      },
      blockSources: {
        description: 'The block library each of the types in "blocks" came from, by the id of the type: { "library": id, "name": name, "version": version, "checksum": checksum of the type as it was added }. Written by the app when a library is added. An entry of another shape, or for a type that is not defined, is left out when the file is read.',
      },
      blockShapes: {
        description: 'The outline of each custom block type, by type id: cylinder, hexagon, pill or document. The default card is omitted. Unknown values are kept.',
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
      // The checked reader can discard an entry with a warning instead of refusing the drawing.
      responsibilities: {
        description: `Who is responsible for each aspect of the system: a list of up to ${RESPONSIBILITY_LIMIT} entries, each with an "aspect", such as security, cost, reliability, data or operations, and the person or team "responsible" for it. Each is a text of up to ${RESPONSIBILITY_TEXT_LIMIT} characters. Two entries may name one aspect. An entry that does not read is left out with a warning. It is information only: it gives nobody any rights and changes no question. Omitted when there are none.`,
        examples: [[{ aspect: 'security', responsible: 'Platform team' }, { aspect: 'cost', responsible: 'Finance' }]],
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
      // The checked reader can discard an entry with a warning instead of refusing the drawing.
      resourceMatches: {
        description: `Confirmed inventory resource matches. Up to ${RESOURCE_MATCH_LIMIT} entries, each with source, environment, resourceId, block, name, observedAt (with time zone) and optional revision. Source, environment and revision have up to ${RESOURCE_SCOPE_TEXT_LIMIT} characters, resourceId and block up to ${RESOURCE_ID_LIMIT}, name up to ${RESOURCE_NAME_LIMIT}, observedAt up to ${RESOURCE_OBSERVED_AT_LIMIT}. A repeated source, environment and resourceId leaves out all entries with that identity. No inventory attributes are kept.`,
        examples: [[{ source: 'registry', environment: 'production', resourceId: 'ledger/007', block: 'orders', name: 'Orders ledger', observedAt: '2026-12-24T08:00:00Z' }]],
      },
      // Checked by `cleanLinkedSystems`, so a wrong entry is left out with a warning and does not refuse the diagram.
      linkedSystems: {
        description: 'Blocks that stand for a system another team published: a list of { "block": the id of the block, "link": the 16-character id of the team link }. An optional target names a block by block ID and, for a bundle, diagram ID. One link for each block, and none for a group or a note. Never the name or the team of that system. A share link and the file offered while sharing leave the list out. An entry that does not fit is left out with a warning.',
        examples: [[{ block: 'payments', link: 'abcdefghijklmnop' }]],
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
      concerns: { $ref: '#/$defs/concerns' },
      externalLinks: { $ref: '#/$defs/externalLinks' },
      enabledRules: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        description: 'Optional rules (off by default) switched on for this diagram.',
      },
      policies: {
        description: 'The policies applied to this diagram: a list of policy files, each kept whole. Their questions are part of the review. One that does not read is left out with a warning.',
      },
      // Not checked here, so a record that is written wrong is kept with a warning and does not refuse the diagram.
      policyRecords: {
        description:
          'Evidence and decisions about the checks of policies. Each record has an id, the policy, the check and the one block or connection it is about ("target"), when it was written ("at"), who wrote it ("by") and a checksum of the check and of the type, properties and connections of the target as they were ("about"). Evidence "says" supports, contradicts or does not apply, with "words" and an optional "link" and "goodUntil" date. Restricted evidence has "ask" instead, and never the content. Evidence from an agent has { "agent": name, "revision": the revision of the file it read } in "by" and is a proposal. A decision is accepted, exception or change needed, by a person, with a "reason". An exception needs an "until" date. Texts have up to 500 characters. A record that does not read is kept and not used, with a warning. Records are design review guidance and change no question.',
        examples: [[
          { id: 'r1', kind: 'evidence', policy: 'access-review', check: 'ledger-readers', target: 'ledger', by: 'Asha', at: '2026-12-01', says: 'supports', words: 'The access list of November.', about: { check: '5d3f0a11-164', type: '0c9b7e52-21', properties: '7be21f04-31', connections: '811c9dc5-2' } },
          { id: 'd1', kind: 'decision', policy: 'access-review', check: 'ledger-readers', target: 'ledger', by: 'Ravi', at: '2026-12-02', decision: 'exception', reason: 'The old readers go in January.', until: '2027-01-31', about: { check: '5d3f0a11-164', type: '0c9b7e52-21', properties: '7be21f04-31', connections: '811c9dc5-2' } },
        ]],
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
          outline: { enum: BLOCK_SHAPES, description: 'The outline of this block only. Review rules still follow its type.' },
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
          concerns: { $ref: '#/$defs/concerns' },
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
      evidence: evidenceSchema,
      concerns: concernsSchema,
      externalLinks: externalLinksSchema,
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

const SUPPORTED_DIAGRAM_VERSION = 1

function stripControlChars(text: string): string {
  let out = ''
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    out += code < 0x20 || (code >= 0x7f && code <= 0x9f) ? ' ' : ch
  }
  return out
}

function describeDetectedVersion(value: unknown): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'not a finite number'
  if (typeof value === 'string') {
    const clean = stripControlChars(value.slice(0, 41))
    return JSON.stringify(clean.length > 40 ? `${clean.slice(0, 40)}…` : clean)
  }
  if (typeof value === 'boolean' || value === null) return JSON.stringify(value)
  if (Array.isArray(value)) return 'an array'
  if (typeof value === 'object') return 'an object'
  return String(value)
}

export function unsupportedVersionError(version: unknown): string {
  const detected = describeDetectedVersion(version)
  const recovery =
    typeof version === 'number' && Number.isInteger(version) && version > SUPPORTED_DIAGRAM_VERSION
      ? `Upgrade Sruja to a release that supports version ${detected}, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
      : typeof version === 'number' && Number.isInteger(version) && version < SUPPORTED_DIAGRAM_VERSION
        ? `Open it in a release that supports version ${detected} to upgrade a copy, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
        : `Check that it is a diagram file, upgrade Sruja if it came from a newer release, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
  return [
    `version: unsupported diagram version ${detected} (supported: ${SUPPORTED_DIAGRAM_VERSION}).`,
    `Keep the original file unchanged. ${recovery}`,
  ].join('\n')
}
