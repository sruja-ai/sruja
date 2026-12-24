import { describe, expect, it } from 'vitest'
import { differences, sameData } from '../testing/differences.ts'
import type { Difference } from '../testing/differences.ts'
import { storedDiagram } from './diagrams.ts'
import { bundleText, importDiagram } from './importExport.ts'
import type { ImportResult } from './importExport.ts'
import type { StoredDiagram } from './storage.ts'

/*
 * Every diagram file a release shipped as an example, frozen as it was, opened, saved and opened again through the
 * functions the editor uses for a file. A change that loses any part of one of them fails here, before it reaches a
 * diagram anyone kept.
 *
 * `src/testing/corpus/releases/<release>/<path>` holds each file byte for byte, under the first release that has it
 * and at the path it had there. A release that ships a new or changed file adds its copy; nothing already there is
 * edited. What a release adds is found from its tree, and copied with `git show <release>:<path>`:
 *
 *   for release in $(git tag -l 'sruja-v*' --sort=creatordate); do git ls-tree -r "$release" | grep 'examples/.*\.json$'; done
 *
 * A file added is listed in FROZEN_FILES with the blob id that listing gives, which is the file's content as git names it.
 * A release can also ship example files that are not diagrams, such as block libraries, policies and resource
 * inventories. Other readers open those, and they are not held here.
 */

const ARCHIVE = '../testing/corpus/releases/'
const archiveTexts = import.meta.glob<string>('../testing/corpus/releases/**/*.json', { eager: true, query: '?raw', import: 'default' })

const FROZEN_FILES = [
  { release: 'sruja-v0.2.0', path: 'docs/examples/checkout-retries.json', blob: '46a03b84f486ec63941a95a14250f2322d33d13b' },
  { release: 'sruja-v0.11.0', path: 'docs/examples/team-archive/diagram.json', blob: 'ebbc03e74d09ff6b53905b19c3c311dcebb14bf6' },
  { release: 'sruja-v0.2.0', path: 'examples/assistant-over-documents.json', blob: 'b6694fc1e2368e3615384830d0a92ab566765e30' },
  { release: 'sruja-v0.2.0', path: 'examples/bank-nightly-batch.json', blob: 'e46e9a5dda546578fbf2e00d8dc2fba3f02ec2bc' },
  { release: 'sruja-v0.2.0', path: 'examples/code-hosting-ci.json', blob: '0cb6d942c776a2f521d309b7ff02a16fb521db98' },
  { release: 'sruja-v0.2.0', path: 'examples/coding-agent.json', blob: 'a31f46793656d46867926a7894c2f3e464de6955' },
  { release: 'sruja-v0.2.0', path: 'examples/collaborative-editor.json', blob: 'c52d3a6545228da406550bedf00e48a0bf9645ba' },
  { release: 'sruja-v0.2.0', path: 'examples/fleet-telemetry.json', blob: 'c166ac989049cf947b99475a330272abacb7de83' },
  { release: 'sruja-v0.2.0', path: 'examples/hospital-appointments.json', blob: 'e93fb97d8cb08edd0111b278aead71164ef674fa' },
  { release: 'sruja-v0.2.0', path: 'examples/maps.json', blob: '4884e1b71a8631822d001539fb2f2c75cc36e120' },
  { release: 'sruja-v0.2.0', path: 'examples/messaging.json', blob: '22015e6f020a12597d051ad0f5d524cbeec56e1e' },
  { release: 'sruja-v0.2.0', path: 'examples/ml-platform.json', blob: '3a502e21dfe527e23f39c114583b8c7d6f28f3a0' },
  { release: 'sruja-v0.2.0', path: 'examples/multi-tenant-saas.json', blob: '9ee3e49dabae0a87811fadcf78b5739cdcc6cbc0' },
  { release: 'sruja-v0.2.0', path: 'examples/notification-fanout.json', blob: '3e0d297888da7d8c9f78a5409735f9050a6cb94c' },
  { release: 'sruja-v0.2.0', path: 'examples/online-store.json', blob: '4d38311afc6aa979e771d021d50ab723d0ccd4e3' },
  { release: 'sruja-v0.2.0', path: 'examples/order-saga.json', blob: '7f4d64687cc0745eb3cfcfd52f9bfe3d744db756' },
  { release: 'sruja-v0.2.0', path: 'examples/payments-api.json', blob: 'cfe3bc54a72dc52e9cc3bfac235f21b19b542857' },
  { release: 'sruja-v0.2.0', path: 'examples/payments-platform.json', blob: '03d926636d1417c3dbf9f54281517cb46b44f9b2' },
  { release: 'sruja-v0.2.0', path: 'examples/ride-hailing.json', blob: '3efbc9f31a4d7aae56380ffbc35430dc090c96c8' },
  { release: 'sruja-v0.2.0', path: 'examples/social-feed.json', blob: 'a3e4255cd9bb5391cecd1a996946cb405a0396d8' },
  { release: 'sruja-v0.2.0', path: 'examples/video-meeting.json', blob: 'e93bd8850d10460735b690d7ad470bd1fb977157' },
  { release: 'sruja-v0.2.0', path: 'examples/video-platform.json', blob: '691cd0cb4f6bae5e7ce7ccc9f1657581c72afc2d' },
  { release: 'sruja-v0.2.0', path: 'examples/web-search.json', blob: '92f0c217c5e9fed7ddfd89856591f84b9538b325' },
] as const

/** A difference the reader is known to make in the blocks of one diagram of one file, kept exact, and the true reason for it. */
type KnownDifference = { file: string; diagram: string; order: readonly string[]; reason: string }

/**
 * What the reader is known to change in a file, kept exact, and the true reason for each. A reading of that file must
 * show this difference and no other, so one that stops happening, or that happens in any other way, fails until this is
 * rewritten. A fix for a difference removes its entry.
 */
const KNOWN_DIFFERENCES: readonly KnownDifference[] = [
  {
    file: 'sruja-v0.2.0/examples/payments-platform.json',
    diagram: 'pay-containers',
    // The blocks that are in no group, in the order of the file, and then the three inside the group "core".
    order: [
      'browser', 'lb', 'api', 'checkout', 'sessionsDb', 'core', 'queue-events', 'ledger', 'ledgerDb', 'notify', 'hooks',
      'ext-network', 'ext-store', 'ext-email', 'ext-sms', 'n1', 'svc-payments', 'db-payments', 'vault',
    ],
    reason:
      'parentsFirst in src/model/groups.ts makes every grouped block wait until all the others are placed, although its comment says only a block whose group comes later in the file waits. So the three blocks inside "core" move to the end of the list. No field is lost. A known minor fault, to be fixed in its own pull request, which removes this entry.',
  },
]

type Opened = Extract<ImportResult, { ok: true }>

const textOf = (release: string, path: string): string => archiveTexts[`${ARCHIVE}${release}/${path}`]!
const knownOf = (file: string): readonly KnownDifference[] => KNOWN_DIFFERENCES.filter((one) => one.file === file)
/** The release a frozen file is kept under: the first listed for its path, which is kept the earliest release that has it. */
const releaseOf = (path: string): string => FROZEN_FILES.find((one) => one.path === path)!.release

/** Files the deliberate cases read. */
const STORE = 'examples/online-store.json'
const PLATFORM = 'examples/payments-platform.json'
/** The one file that holds custom block types, policies and confirmed resource matches. */
const RECORDS = 'docs/examples/team-archive/diagram.json'

/** A known difference as the comparison reports it. Its full order is asserted apart, on the reading itself. */
const asDifference = (one: KnownDifference): Difference => ({ path: `diagrams[${one.diagram}].model.nodes`, kind: 'order', detail: expect.any(String) })

/** The blocks of one diagram of a reading, by the id the diagram has in its file, in the order the reading holds them. */
const blocksOf = (read: Opened, diagram: string): string[] =>
  [read, ...read.others].find((one) => one.id === diagram)!.model.nodes.map((node) => node.id)

/** Reads a file as the editor does when it is opened. A file that does not read stops the test. */
async function open(text: string): Promise<Opened> {
  const opened = await importDiagram(text)
  if (!opened.ok) throw new Error(opened.errors.join('; '))
  return opened
}

/** A reading as the editor keeps what it opened, ready to be written again: the diagram the file is about, then those saved beside it. */
const keptOf = (read: Opened): StoredDiagram[] =>
  [read, ...read.others].map((one) => storedDiagram(one.model, null, { id: one.id, name: one.name, systemId: one.systemId, parent: one.parent }, 0))

const block = (read: Opened, id: string) => read.model.nodes.find((node) => node.id === id)!

/** Git's own name for the content of a file, which `git rev-parse <release>:<path>` gives too: a hash of the kind of object, its size in bytes and its bytes. */
async function gitBlobOf(text: string): Promise<string> {
  const encode = new TextEncoder()
  const body = encode.encode(text)
  const head = encode.encode(`blob ${body.byteLength}\0`)
  const whole = new Uint8Array(head.byteLength + body.byteLength)
  whole.set(head)
  whole.set(body, head.byteLength)
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', whole))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

describe('the files the releases shipped', () => {
  it('hold exactly the files listed, each still the blob its release shipped', async () => {
    expect(Object.keys(archiveTexts).sort()).toEqual(FROZEN_FILES.map((one) => `${ARCHIVE}${one.release}/${one.path}`).sort())
    for (const { release, path, blob } of FROZEN_FILES) {
      expect(await gitBlobOf(textOf(release, path)), `${release} ${path}`).toBe(blob)
    }
  })

  // The order of a list is data, so blocks that trade places are a change. The order of an object's keys is not.
  it("tells a change of data from a change in the order of an object's keys", () => {
    expect(sameData({ layout: { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } }, nodes: ['a', 'b'] }, { nodes: ['a', 'b'], layout: { b: { x: 3, y: 4 }, a: { y: 2, x: 1 } } })).toBe(true)
    expect(sameData({ nodes: ['a', 'b'] }, { nodes: ['b', 'a'] })).toBe(false)
    expect(sameData({ layout: { a: { x: 1 } } }, { layout: { a: { x: 1 }, b: { x: 3 } } })).toBe(false)
    expect(sameData({ layout: { a: { x: 1 } } }, { layout: { a: { x: 2 } } })).toBe(false)
  })

  it.each(FROZEN_FILES)('$release $path opens, saves and reopens with nothing lost', async ({ release, path }) => {
    const original: unknown = JSON.parse(textOf(release, path))
    const known = knownOf(`${release}/${path}`)

    const first = await open(textOf(release, path))
    // Nothing of a shipped file is left out, moved or added on the way in, and nothing differs beyond what is known.
    expect(first.warnings).toEqual([])
    expect(first.leftOut).toEqual([])
    expect(differences(original, first)).toEqual(known.map(asDifference))

    const saved = bundleText(keptOf(first), first.systems)
    const reopened = await open(saved)
    expect(reopened.warnings).toEqual([])
    expect(differences(original, reopened)).toEqual(known.map(asDifference))

    // A difference is made once. Saving again changes no field and no value, and from then on not a byte. In the
    // first save of a file with a listed difference the keys of `layout` are still in the order of the file's blocks,
    // which the next reading puts in the new order, so for that file alone the second save is not the first byte for byte.
    const savedAgain = bundleText(keptOf(reopened), reopened.systems)
    expect(sameData(JSON.parse(saved), JSON.parse(savedAgain))).toBe(true)
    expect(savedAgain === saved).toBe(known.length === 0)
    const second = await open(savedAgain)
    expect(bundleText(keptOf(second), second.systems)).toBe(savedAgain)

    for (const { diagram, order } of known) {
      expect(blocksOf(first, diagram), `the first read of ${diagram}`).toEqual(order)
      expect(blocksOf(reopened, diagram), `the reopened ${diagram}`).toEqual(order)
    }
  })
})

describe('a field lost on the first read', () => {
  const store = textOf(releaseOf(STORE), STORE)
  const putAside = JSON.stringify({ ...JSON.parse(store), dismissed: ['core-no-timeout:e1'] })
  /** The one difference the reader is known to make in the file of several diagrams, as the comparison reports it. */
  const knownOrder: Difference = { path: 'diagrams[pay-containers].model.nodes', kind: 'order', detail: expect.any(String) }

  /**
   * Each takes one field off a real reading, as a reader that lost it would leave it, and says where the file has it.
   * `after` is what the reading that follows the save reports instead, where the reader fills the gap in.
   */
  const LOST: { name: string; path: string; text?: string; lose: (read: Opened) => void; lost: Difference[]; after?: Difference[] }[] = [
    {
      name: "a block's field",
      path: STORE,
      lose: (read) => void delete block(read, 'webapp').notes,
      lost: [{ path: 'nodes[webapp].notes', kind: 'missing', detail: expect.any(String) }],
    },
    {
      name: "a connection's field",
      path: STORE,
      lose: (read) => void delete read.model.edges.find((edge) => edge.id === 'e3')!.label,
      lost: [{ path: 'edges[e3].label', kind: 'missing', detail: '"Shop, basket, checkout"' }],
    },
    {
      name: "a block's place",
      path: STORE,
      lose: (read) => void delete read.model.layout.noteIdem,
      lost: [{ path: 'layout.noteIdem', kind: 'missing', detail: '{"x":380,"y":690,"w":300,"h":126}' }],
      // A block with no saved place is given one, at its usual size in a column beside everything else and without a
      // warning, so by the time the file is opened again the loss is a move and a resize.
      after: (['x', 'y', 'w', 'h'] as const).map((side) => ({ path: `layout.noteIdem.${side}`, kind: 'changed' as const, detail: expect.any(String) })),
    },
    {
      name: 'a question put aside',
      path: STORE,
      text: putAside,
      lose: (read) => void (read.model.dismissed = []),
      lost: [{ path: 'dismissed[0]', kind: 'missing', detail: '"core-no-timeout:e1"' }],
    },
    {
      name: 'a whole list',
      path: 'examples/order-saga.json',
      lose: (read) => void delete read.model.flows,
      lost: [{ path: 'flows', kind: 'missing', detail: expect.any(String) }],
    },
    {
      name: 'an optional part of the diagram',
      path: 'examples/hospital-appointments.json',
      lose: (read) => void delete read.model.overview,
      lost: [{ path: 'overview', kind: 'missing', detail: expect.any(String) }],
    },
    {
      name: 'a block, with its place',
      path: STORE,
      lose: (read) => {
        // A note is joined to nothing, so no connection gives it away.
        const [gone] = read.model.nodes.splice(read.model.nodes.findIndex((node) => node.id === 'noteIdem'), 1)
        delete read.model.layout[gone!.id]
      },
      lost: [
        { path: 'nodes[noteIdem]', kind: 'missing', detail: expect.any(String) },
        { path: 'layout.noteIdem', kind: 'missing', detail: '{"x":380,"y":690,"w":300,"h":126}' },
      ],
    },
    {
      name: "a block's name",
      path: STORE,
      lose: (read) => void (block(read, 'webapp').name = 'Renamed'),
      lost: [{ path: 'nodes[webapp].name', kind: 'changed', detail: '"Storefront web app" became "Renamed"' }],
    },
    {
      name: 'the order of the blocks',
      path: STORE,
      lose: (read) => void ([read.model.nodes[0], read.model.nodes[1]] = [read.model.nodes[1]!, read.model.nodes[0]!]),
      lost: [{ path: 'nodes', kind: 'order', detail: expect.stringMatching(/^customer, seller, webapp, .* came back as seller, customer, webapp, /) }],
    },
    {
      name: 'a diagram saved beside the first',
      path: PLATFORM,
      lose: (read) => void read.others.pop(),
      lost: [knownOrder, { path: 'diagrams[pay-psp]', kind: 'missing', detail: expect.any(String) }],
    },
    {
      name: "a diagram's name beside the first",
      path: PLATFORM,
      lose: (read) => void (read.others[0]!.name = 'Renamed'),
      // A diagram's name comes before its model in the file, so the lost name is reported before the known order.
      lost: [{ path: 'diagrams[pay-containers].name', kind: 'changed', detail: '"Payments platform, the containers" became "Renamed"' }, knownOrder],
    },
    {
      name: 'a custom block type, with its outline and where it came from',
      path: RECORDS,
      lose: (read) => {
        delete read.model.blocks
        delete read.model.blockShapes
        delete read.model.blockSources
      },
      // In the file the outline comes before the types it outlines.
      lost: [
        { path: 'blockShapes', kind: 'missing', detail: '{"teamArchive":"cylinder"}' },
        { path: 'blocks', kind: 'missing', detail: expect.any(String) },
        { path: 'blockSources', kind: 'missing', detail: expect.any(String) },
      ],
    },
    {
      name: 'the policies applied to the diagram',
      path: RECORDS,
      lose: (read) => void delete read.model.policies,
      lost: [{ path: 'policies', kind: 'missing', detail: expect.any(String) }],
    },
    {
      name: 'a confirmed resource match',
      path: RECORDS,
      lose: (read) => void read.model.resourceMatches!.pop(),
      lost: [{ path: 'resourceMatches[0]', kind: 'missing', detail: expect.any(String) }],
      // A list left empty is not written, so when the file is opened again the whole list is gone.
      after: [{ path: 'resourceMatches', kind: 'missing', detail: expect.any(String) }],
    },
  ]

  it.each(LOST)('$name is reported, though what is left saves and reopens without a warning', async ({ path, text, lose, lost, after }) => {
    const file = text ?? textOf(releaseOf(path), path)
    const original: unknown = JSON.parse(file)
    const first = await open(file)
    lose(first)
    const reopened = await open(bundleText(keptOf(first), first.systems))

    // From here the loss cannot be seen: what is left saves, and opens again without a word said.
    expect(reopened.warnings).toEqual([])
    expect(differences(original, first)).toEqual(lost)
    expect(differences(original, reopened)).toEqual(after ?? lost)
  })
})

describe('something added on the first read', () => {
  /** Each puts one thing into a real reading that the file never held, as a reader or a writer that invented it would. */
  const ADDED: { name: string; path: string; add: (read: Opened) => void; added: Difference[] }[] = [
    {
      name: 'a connection',
      path: STORE,
      add: (read) => void read.model.edges.push({ id: 'phantom', from: 'customer', to: 'webapp', props: {} }),
      added: [{ path: 'edges[phantom]', kind: 'added', detail: '{"id":"phantom","from":"customer","to":"webapp","props":{}}' }],
    },
    {
      name: 'a property of a block',
      path: STORE,
      add: (read) => void (block(read, 'webapp').props.replicas = 3),
      added: [{ path: 'nodes[webapp].props.replicas', kind: 'added', detail: '3' }],
    },
    {
      name: 'a copy of a connection under a new id',
      path: STORE,
      add: (read) => void read.model.edges.push({ ...read.model.edges.at(-1)!, id: 'copy' }),
      added: [{ path: 'edges[copy]', kind: 'added', detail: expect.any(String) }],
    },
  ]

  it.each(ADDED)('$name is reported on the first read, and again after the file is saved and reopened', async ({ path, add, added }) => {
    const original: unknown = JSON.parse(textOf(releaseOf(path), path))
    const first = await open(textOf(releaseOf(path), path))
    add(first)
    const reopened = await open(bundleText(keptOf(first), first.systems))

    // The addition is kept without a word said, so only the file itself can show that it was never there.
    expect(reopened.warnings).toEqual([])
    expect(differences(original, first)).toEqual(added)
    expect(differences(original, reopened)).toEqual(added)
  })

  it('an item repeated under the id of another is reported as one more than the file holds', async () => {
    const original: unknown = JSON.parse(textOf(releaseOf(STORE), STORE))
    const first = await open(textOf(releaseOf(STORE), STORE))
    const [firstEdge] = first.model.edges
    first.model.edges.push({ ...firstEdge! })

    expect(differences(original, first)).toEqual([{ path: `edges[${firstEdge!.id}]`, kind: 'added', detail: expect.any(String) }])
  })
})
