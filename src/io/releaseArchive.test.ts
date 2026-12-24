import { describe, expect, it } from 'vitest'
import { lostFields } from '../testing/lostFields.ts'
import type { AllowedLoss, LostField } from '../testing/lostFields.ts'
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
 */

const ARCHIVE = '../testing/corpus/releases/'
const archiveTexts = import.meta.glob<string>('../testing/corpus/releases/**/*.json', { eager: true, query: '?raw', import: 'default' })

const FROZEN_FILES = [
  { release: 'sruja-v0.2.0', path: 'docs/examples/checkout-retries.json', blob: '46a03b84f486ec63941a95a14250f2322d33d13b' },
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

/**
 * A difference a file is allowed to have, and why the reader makes it on purpose. Anything else
 * fails, so a file that loses something is never made to pass by being listed here without that reason.
 */
const ALLOWED: readonly (AllowedLoss & { file: string; reason: string })[] = []

type Opened = Extract<ImportResult, { ok: true }>

/** Every file the deliberate cases read first shipped in this release. */
const FIRST_RELEASE = 'sruja-v0.2.0'

const textOf = (release: string, path: string): string => archiveTexts[`${ARCHIVE}${release}/${path}`]!
/** What a file is allowed to lose, chosen by its folder and its path. */
const allowedFor = (release: string, path: string): AllowedLoss[] => ALLOWED.filter((one) => one.file === `${release}/${path}`)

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

  it.each(FROZEN_FILES)('$release $path opens, saves and reopens with nothing lost', async ({ release, path }) => {
    const text = textOf(release, path)
    const original: unknown = JSON.parse(text)
    const allowed = allowedFor(release, path)

    const first = await open(text)
    // Nothing of a shipped file is left out or moved on the way in.
    expect(first.warnings).toEqual([])
    expect(first.leftOut).toEqual([])
    expect(lostFields(original, first, allowed)).toEqual([])

    const reopened = await open(bundleText(keptOf(first), first.systems))
    expect(reopened.warnings).toEqual([])
    expect(lostFields(original, reopened, allowed)).toEqual([])
  })
})

describe('a field lost on the first read', () => {
  const STORE = 'examples/online-store.json'
  const PLATFORM = 'examples/payments-platform.json'
  const store = textOf(FIRST_RELEASE, STORE)
  const putAside = JSON.stringify({ ...JSON.parse(store), dismissed: ['core-no-timeout:e1'] })

  /**
   * Each takes one field off a real reading, as a reader that lost it would leave it, and says where the file has it.
   * `after` is what the reading that follows the save reports instead, where the reader fills the gap in.
   */
  const LOST: { name: string; path: string; text?: string; lose: (read: Opened) => void; lost: LostField[]; after?: LostField[] }[] = [
    {
      name: "a block's field",
      path: STORE,
      lose: (read) => void delete block(read, 'webapp').notes,
      lost: [{ path: 'nodes[webapp].notes', loss: 'missing', detail: expect.any(String) }],
    },
    {
      name: "a connection's field",
      path: STORE,
      lose: (read) => void delete read.model.edges.find((edge) => edge.id === 'e3')!.label,
      lost: [{ path: 'edges[e3].label', loss: 'missing', detail: '"Shop, basket, checkout"' }],
    },
    {
      name: "a block's place",
      path: STORE,
      lose: (read) => void delete read.model.layout.noteIdem,
      lost: [{ path: 'layout.noteIdem', loss: 'missing', detail: '{"x":380,"y":690,"w":300,"h":126}' }],
      // A block with no saved place is given one, at its usual size in a column beside everything else and without a
      // warning, so by the time the file is opened again the loss is a move and a resize.
      after: (['x', 'y', 'w', 'h'] as const).map((side) => ({ path: `layout.noteIdem.${side}`, loss: 'changed' as const, detail: expect.any(String) })),
    },
    {
      name: 'a question put aside',
      path: STORE,
      text: putAside,
      lose: (read) => void (read.model.dismissed = []),
      lost: [{ path: 'dismissed[0]', loss: 'missing', detail: '"core-no-timeout:e1"' }],
    },
    {
      name: 'a whole list',
      path: 'examples/order-saga.json',
      lose: (read) => void delete read.model.flows,
      lost: [{ path: 'flows', loss: 'missing', detail: expect.any(String) }],
    },
    {
      name: 'an optional part of the diagram',
      path: 'examples/hospital-appointments.json',
      lose: (read) => void delete read.model.overview,
      lost: [{ path: 'overview', loss: 'missing', detail: expect.any(String) }],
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
        { path: 'nodes[noteIdem]', loss: 'missing', detail: expect.any(String) },
        { path: 'layout.noteIdem', loss: 'missing', detail: '{"x":380,"y":690,"w":300,"h":126}' },
      ],
    },
    {
      name: "a block's name",
      path: STORE,
      lose: (read) => void (block(read, 'webapp').name = 'Renamed'),
      lost: [{ path: 'nodes[webapp].name', loss: 'changed', detail: '"Storefront web app" became "Renamed"' }],
    },
    {
      name: 'the order of the blocks',
      path: STORE,
      lose: (read) => void ([read.model.nodes[0], read.model.nodes[1]] = [read.model.nodes[1]!, read.model.nodes[0]!]),
      lost: [{ path: 'nodes', loss: 'order', detail: expect.stringMatching(/^customer, seller, webapp, .* came back as seller, customer, webapp, /) }],
    },
    {
      name: 'a diagram saved beside the first',
      path: PLATFORM,
      lose: (read) => void read.others.pop(),
      lost: [{ path: 'diagrams[pay-psp]', loss: 'missing', detail: expect.any(String) }],
    },
    {
      name: "a diagram's name beside the first",
      path: PLATFORM,
      lose: (read) => void (read.others[0]!.name = 'Renamed'),
      lost: [{ path: 'diagrams[pay-containers].name', loss: 'changed', detail: '"Payments platform, the containers" became "Renamed"' }],
    },
  ]

  it.each(LOST)('$name is reported, though what is left saves and reopens without a warning', async ({ path, text, lose, lost, after }) => {
    const file = text ?? textOf(FIRST_RELEASE, path)
    const original: unknown = JSON.parse(file)
    const first = await open(file)
    lose(first)
    const reopened = await open(bundleText(keptOf(first), first.systems))

    // From here the loss cannot be seen: what is left saves, and opens again without a word said.
    expect(reopened.warnings).toEqual([])
    expect(lostFields(original, first, allowedFor(FIRST_RELEASE, path))).toEqual(lost)
    expect(lostFields(original, reopened, allowedFor(FIRST_RELEASE, path))).toEqual(after ?? lost)
  })

  it('passes a difference only when it is listed with its path and its kind of loss', async () => {
    const original: unknown = JSON.parse(store)
    const first = await open(store)
    delete block(first, 'webapp').notes
    const listed = { path: 'nodes[webapp].notes', loss: 'missing' } as const

    expect(lostFields(original, first, [listed])).toEqual([])
    expect(lostFields(original, first, [{ ...listed, loss: 'changed' }])).toHaveLength(1)
    expect(lostFields(original, first, [{ ...listed, path: 'nodes[webapp]' }])).toHaveLength(1)
  })
})
