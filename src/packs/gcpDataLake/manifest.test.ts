import { describe, expect, it } from 'vitest'
import { bandLabels } from '../../canvas/bandLabels.ts'
import { icons } from '../../canvas/iconSet.ts'
import { routesOf } from '../../canvas/routing.ts'
import type { Route } from '../../canvas/routing.ts'
import { blockHeight, blockLines } from '../../model/blockText.ts'
import { boundsOf, rectOf } from '../../model/groups.ts'
import type { Rect } from '../../model/groups.ts'
import { bandsOf, layerAt, nodesInBands } from '../../model/layers.ts'
import { addConnection } from '../../model/ops.ts'
import type { Point } from '../../model/ops.ts'
import { describeConnection } from '../../model/connections.ts'
import { blockSummary } from '../../model/summary.ts'
import { pasted } from '../../model/clipboard.ts'
import { defaultProps } from '../../model/defaults.ts'
import { stepsOf } from '../../model/flows.ts'
import { overlapsOf } from '../../model/overlaps.ts'
import type { Props } from '../../model/types.ts'
import { parseModel } from '../../model/validate.ts'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { suggestionsFor } from '../resolve.ts'
import { validateManifest } from '../validate.ts'
import { dataLakeExample } from './example.ts'
import { manifest } from './manifest.ts'
import { starters } from './starters.ts'

const packs = [core, manifest]

/** This pack's questions about a diagram, each as "rule:block-or-connection". */
const asked = (m = model()): string[] =>
  runRules(m, packs)
    .filter((finding) => finding.packId === manifest.id)
    .map((finding) => `${finding.ruleId}:${finding.targetId}`)

/** What one of this pack's rules asks about a diagram. The others are left out: one thing undedided usually raises several questions at once. */
const asking =
  (ruleId: string) =>
  (m = model()): string[] =>
    asked(m).filter((finding) => finding.startsWith(`${ruleId}:`))

const zone = (id: string, name: string, props: Props = {}) => ({ ...node(id, 'group', { kind: 'zone', ...props }), name })
const inGroup = (id: string, type: string, parent: string, props: Props = {}) => ({ ...node(id, type, props), parent })

describe('the GCP data lake pack', () => {
  it('is well-formed, with every part a pack can have', () => {
    expect(validateManifest(manifest)).toEqual({ ok: true, pack: manifest })
    expect(manifest.id).toBe('gcp-data-lake')
    expect(manifest.requires).toEqual(['core'])
  })

  it('gives its rules ids with the pack\u2019s own prefix, and never repeats one', () => {
    const ids = (manifest.rules ?? []).map((rule) => rule.id)

    expect(ids.every((id) => id.startsWith('dl-'))).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('gives every block an icon the canvas knows how to draw, a colour, a category and a description', () => {
    for (const entry of manifest.palette ?? []) {
      expect(icons[entry.icon ?? ''], entry.type).toBeDefined()
      expect(entry.colour).toMatch(/^#[0-9A-F]{6}$/i)
      expect(entry.category).not.toBe('')
      expect(entry.description).not.toBe('')
    }
    // No two blocks share a type, and each category has one colour.
    const types = (manifest.palette ?? []).map((entry) => entry.type)
    expect(new Set(types).size).toBe(types.length)
    const byCategory = new Map<string, string>()
    for (const entry of manifest.palette ?? []) {
      expect(byCategory.get(entry.category) ?? entry.colour, entry.category).toBe(entry.colour)
      byCategory.set(entry.category, entry.colour)
    }
  })

  it('is quiet until the diagram has a lake in it', () => {
    expect(asked()).toEqual([])
    expect(asked(model([node('svc1', 'service'), node('db1', 'database'), node('ext1', 'externalSystem')], [edge('svc1', 'db1')]))).toEqual([])
  })

  it('draws its blocks as the core block they behave like, so core asks its questions about them too', () => {
    expect(defaultProps(packs, 'pubsub')).toMatchObject({ consumers: 2, deadLetter: false, topics: 1, retentionDays: 7 })
    expect(defaultProps(packs, 'dataflow')).toMatchObject({ instances: 2, stateless: true, autoscaling: true, mode: 'batch' })

    // Bigtable is left as a single cluster, so the question about the primary is a fair one; BigQuery is replicated by design.
    const askedByCore = (m: ReturnType<typeof model>) => runRules(m, packs).filter((finding) => finding.packId === core.id).map((f) => f.ruleId)
    expect(askedByCore(model([node('bt', 'bigtable')]))).toContain('core-db-no-replica')
    expect(askedByCore(model([node('bq', 'bigquery')]))).toEqual([])
  })

  it('says on each block what it is, in its own words, leaving out what is not set', () => {
    expect(blockSummary(packs, 'pubsub', {})).toBe('topics: 1 · kept 7 days · dead-letter: off')
    expect(blockSummary(packs, 'cloudStorage', {})).toBe('Standard · versioning: off')
    expect(blockSummary(packs, 'cloudStorage', { location: 'us-central1', versioning: true })).toBe('us-central1 · Standard · versioning: on')
    // An option is named as the form names it, not as the file does.
    expect(blockSummary(packs, 'bigquery', { location: 'EU', partitioning: true, encryption: 'customerManaged' })).toBe('EU · partitioning: on · Customer-managed keys (Cloud KMS)')
    expect(blockSummary(packs, 'sourceSystem', { owner: 'Payments team' })).toBe('Database · Payments team')
    // A part that names a property which is not set goes as a whole, so no fixed words are left hanging.
    expect(blockSummary(packs, 'datastream', {})).toBe('')
    expect(blockSummary(packs, 'datastream', { sourceType: 'PostgreSQL' })).toBe('CDC from PostgreSQL')

    // A block with no line of its own is summed up as the block it extends.
    expect(blockSummary(packs, 'apiApplication', {})).toBe('1 instance (default) · stateless (default)')
    expect(blockSummary(packs, 'dataflow', {})).toBe('Batch · 2 workers (default) · autoscaling: on (default)')
    expect(blockSummary(packs, 'dataflow', { instances: 2 }, {
      instances: { origin: 'human', confirmedBy: 'Ada' }, autoscaling: { origin: 'inferred' },
    })).toBe('Batch · 2 workers (confirmed) · autoscaling: on (inferred)')
    expect(blockSummary(packs, 'dataproc', {})).toBe('ephemeral: on · 2 workers (default)')
  })
})

describe('what the pack offers for drawing', () => {
  it('offers the stages of a lake as layers from left to right, and governance as a band across them', () => {
    const layers = manifest.layers ?? []

    expect(layers.map((layer) => layer.id)).toEqual(['sources', 'ingestion', 'storage', 'processing', 'serving', 'governance'])
    expect(layers.map((layer) => layer.order)).toEqual([0, 1, 2, 3, 4, 5])
    expect(layers.map((layer) => layer.orientation)).toEqual(['column', 'column', 'column', 'column', 'column', 'row'])
  })

  it('suggests what comes after a block, the likeliest first', () => {
    const next = (type: string) => suggestionsFor(packs, type).map((suggestion) => suggestion.type)

    expect(next('sourceSystem')).toEqual(['datastream', 'pubsub', 'storageTransferService'])
    // A topic is a queue, so what comes after a queue comes after it too: the pack's pipeline first.
    expect(next('pubsub')).toEqual(['dataflow', 'service', 'job'])
    expect(next('bigquery').slice(0, 2)).toEqual(['looker', 'bigquerySqlTransform'])
    expect(next('cloudStorage').slice(0, 3)).toEqual(['dataflow', 'bigquery', 'dataproc'])
    // Any store leads to what protects it.
    expect(next('cloudStorage')).toEqual(expect.arrayContaining(['iam', 'keyManagement']))
    expect(suggestionsFor(packs, 'looker')).toEqual([])
  })

  it('has a line drawn from a service to a topic say it sends from the first, because a topic is a queue', () => {
    const line = addConnection(model([node('svc', 'service'), node('ps', 'pubsub')]), 'svc', 'ps', packs).edges[0]

    expect(line?.props).toEqual({ call: 'async', timeoutMs: null, retries: 0, circuitBreaker: false, interaction: 'sends' })
    expect(describeConnection(line!, 'Ingest service', 'Events')).toBe('Ingest service sends messages to Events')
  })

  it('gives a reason with every suggestion', () => {
    for (const entry of manifest.palette ?? []) {
      for (const suggestion of suggestionsFor(packs, entry.type)) {
        expect(suggestion.reasons.length, `${entry.type} → ${suggestion.type}`).toBeGreaterThan(0)
        expect(suggestion.reasons.every((reason) => reason.trim() !== ''), `${entry.type} → ${suggestion.type}`).toBe(true)
        expect(suggestion.weight, `${entry.type} → ${suggestion.type}`).toBeGreaterThan(0)
      }
    }
  })

  it('drops in a lake with its three zones, nested and with nothing on top of anything else', () => {
    const { model: placed } = pasted(starters[0]!.diagram, model(), packs)
    const kinds = placed.nodes.map((block) => [block.id, block.type, block.name, block.parent])

    expect(kinds).toEqual([
      ['grp1', 'group', 'Data lake', undefined],
      ['grp2', 'group', 'Raw zone', 'grp1'],
      ['grp3', 'group', 'Curated zone', 'grp1'],
      ['grp4', 'group', 'Consumption zone', 'grp1'],
    ])
    expect(placed.nodes[0]?.props).toEqual({ kind: 'project' })
    expect(overlapsOf(placed)).toEqual([])
  })
})

describe('the sample diagram', () => {
  /** The sample as it is after a file holding it has been read. It is read once, and each test makes sure it could be. */
  const read = parseModel(dataLakeExample.model, packs)

  it('opens cleanly, with nothing on top of anything else and every block in one of the layers', async () => {
    const opened = await read
    expect(opened.ok).toBe(true)
    if (!opened.ok) return

    expect(opened.warnings).toEqual([])
    expect(overlapsOf(opened.model)).toEqual([])
    const layers = new Set((manifest.layers ?? []).map((layer) => layer.id))
    expect(opened.model.nodes.every((block) => block.layer !== undefined && layers.has(block.layer))).toBe(true)
    expect(opened.model.nodes.find((block) => block.id === 'cs-raw')?.parent).toBe('zone-raw')
    expect(opened.model.nodes.find((block) => block.id === 'zone-raw')?.parent).toBe('lake')
    expect(opened.model.packs.map((ref) => ref.id)).toEqual(['core', 'gcp-data-lake'])
  })

  it('has bands that lie side by side, each with its name in a place of its own, so that a block dropped on it lands where it looks', async () => {
    const sample = await opened()
    const bands = bandsOf(sample)
    const governance = bands.find((band) => band.layer.id === 'governance')!
    const sources = bands.find((band) => band.layer.id === 'sources')!

    expect(bands.map((band) => band.layer.id)).toEqual(['sources', 'ingestion', 'storage', 'processing', 'serving', 'governance'])
    // The band across the top has the top of the diagram to itself: it is as wide as the diagram, and every band that runs down begins where it ends.
    expect([governance.x, governance.y, governance.w, governance.h]).toEqual([-28, -28, 1816, 120])
    expect([sources.x, sources.y, sources.w, sources.h]).toEqual([-28, 92, 286, 1016])
    for (const band of bands) expect(band.y, band.layer.id).toBe(band.layer.orientation === 'row' ? governance.y : governance.y + governance.h)

    // So no two of them lie on top of each other, and no two names are written in one place.
    const over = (one: Rect, other: Rect): boolean => one.x < other.x + other.w && other.x < one.x + one.w && one.y < other.y + other.h && other.y < one.y + one.h
    for (const [at, band] of bands.entries()) for (const other of bands.slice(at + 1)) expect(over(band, other), `${band.layer.id} and ${other.layer.id}`).toBe(false)
    const names = bandLabels(bands)
    for (const [at, name] of names.entries()) for (const other of names.slice(at + 1)) expect(over(name, other)).toBe(false)

    // No name is written under a block either: where the first block of a column covers the corner the name goes in, as
    // Dataflow does in processing, the name goes under it.
    const blocks = nodesInBands(sample).map((node) => rectOf(sample, node.id))
    const clear = bandLabels(bands, blocks)
    for (const name of clear) for (const block of blocks) expect(over(name, block), `${name.x},${name.y}`).toBe(false)
    expect(clear.find((_, at) => bands[at]?.layer.id === 'processing')?.y).toBe(217)

    // The corner over the sources is the top band's. A block dragged there goes to governance; one dragged just under it, to the sources.
    expect(layerAt(sample, 'looker', { x: 30, y: 0 })).toBe('governance')
    expect(layerAt(sample, 'looker', { x: 30, y: sources.y + 8 })).toBe('sources')
  })

  it('has five scenarios to play, three to eight steps each, naming only what the diagram has', async () => {
    const opened = await read
    expect(opened.ok).toBe(true)
    if (!opened.ok) return

    const flows = opened.model.flows ?? []
    expect(flows.map((flow) => [flow.id, flow.name, stepsOf(opened.model, flow).length])).toEqual([
      ['lake-event', 'A new event arrives', 8],
      ['lake-nightly', 'Nightly batch load', 7],
      ['lake-analyst', 'An analyst asks a question', 5],
      ['lake-stopped', 'When the pipeline stops', 6],
      ['lake-access', 'Who can see what', 5],
    ])
    // The fourth is a variant of the first: the same first three steps, then its own, with Dataflow down.
    const [event, , , whenItStops] = flows
    expect(whenItStops?.base).toBe('lake-event')
    expect(stepsOf(opened.model, whenItStops!).slice(0, 3)).toEqual(stepsOf(opened.model, event!).slice(0, 3))
    expect(stepsOf(opened.model, whenItStops!).at(-3)?.failedNodes).toEqual(['df-stream'])

    // Every step names a connection or a block that is in the diagram, and no two steps share an id.
    const ids = flows.flatMap((flow) => flow.steps.map((step) => step.id))
    expect(new Set(ids).size).toBe(ids.length)
    for (const flow of flows) {
      for (const step of flow.steps) {
        if (step.edge !== undefined) expect(opened.model.edges.some((edge) => edge.id === step.edge)).toBe(true)
        for (const id of [...(step.nodes ?? []), ...(step.failedNodes ?? [])]) expect(opened.model.nodes.some((node) => node.id === id)).toBe(true)
      }
    }
  })

  it('has a review worth showing: five of this pack\u2019s questions, and two of core\u2019s about the blocks it knows the kind of', async () => {
    const opened = await read
    expect(opened.ok).toBe(true)
    const sample = opened.ok ? opened.model : model()

    // Core knows a pipeline as a service and a topic as a queue, so it asks its own questions of them: the one about an
    // orchestrator that runs as one instance, and the one about a message that keeps failing.
    expect(runRules(sample, packs).filter((finding) => finding.packId === core.id).map((f) => `${f.ruleId}:${f.targetId}`)).toEqual([
      'core-single-instance-service:composer',
      'core-queue-no-dead-letter:pubsub',
      // The person reaches the token service directly, and nothing says who it lets in: the door question, new on 14 December.
      'core-access-unsaid:sts',
    ])
    expect(asked(sample)).toEqual([
      'dl-storage-keys-with-platform:cs-raw',
      'dl-storage-keys-with-platform:cs-curated',
      'dl-pipeline-without-orchestrator:sql',
      'dl-raw-zone-without-retention:zone-raw',
      'dl-source-without-owner:src-erp',
    ])
  })

  const opened = async () => {
    const read = await parseModel(dataLakeExample.model, packs)
    expect(read.ok).toBe(true)
    return read.ok ? read.model : model()
  }

  it('gives every block room for all of its words, so that nothing is cut short', async () => {
    const sample = await opened()

    for (const node of sample.nodes.filter((node) => node.type !== 'group')) {
      const lines = blockLines(node.name, blockSummary(packs, node.type, node.props), rectOf(sample, node.id).w)
      expect(lines, node.id).not.toContainEqual(expect.stringMatching(/…$/))
      expect(rectOf(sample, node.id).h, node.id).toBeGreaterThanOrEqual(blockHeight(lines))
    }
  })

  it('draws every connection as one straight line, or as a line that turns once', async () => {
    const sample = await opened()
    const turns = [...routesOf(sample)].filter(([, route]) => route.points.length > 4).map(([id]) => id)

    expect(turns).toEqual([])
  })

  it('has no connection cross another, and none pass over a block it is not joined to', async () => {
    const sample = await opened()
    const routes = sample.edges.map((edge) => ({ edge, route: routesOf(sample).get(edge.id)! }))
    // A group is a frame, which its own blocks and the lines to them are inside; only blocks are in the way of a line.
    const blocks = sample.nodes.filter((node) => node.type !== 'group').map((node) => ({ id: node.id, rect: rectOf(sample, node.id) }))

    for (const [at, { edge, route }] of routes.entries()) {
      for (const [from, to] of pieces(route)) {
        for (const { id, rect } of blocks) {
          if (id !== edge.from && id !== edge.to) expect(passesOver([from, to], rect), `${edge.id} over ${id}`).toBe(false)
        }
        for (const { edge: other, route: theirs } of routes.slice(at + 1)) {
          for (const piece of pieces(theirs)) expect(crosses([from, to], piece), `${edge.id} and ${other.id}`).toBe(false)
        }
      }
    }
  })

  it('puts the words on a connection clear of every block', async () => {
    const sample = await opened()

    for (const [id, route] of routesOf(sample)) {
      if (route.label) {
        for (const node of sample.nodes.filter((node) => node.type !== 'group')) {
          expect(overlaps(route.label!, rectOf(sample, node.id)), `${id} over ${node.id}`).toBe(false)
        }
      }
    }
  })

  it('keeps a wide gap between one layer and the next, for the lines that turn in it', async () => {
    const sample = await opened()
    const columns = ['sources', 'ingestion', 'storage', 'processing', 'serving'].map((layer) =>
      boundsOf(sample.nodes.filter((node) => node.layer === layer).map((node) => rectOf(sample, node.id))),
    )

    columns.slice(1).forEach((next, at) => {
      expect(next!.x - (columns[at]!.x + columns[at]!.w)).toBeGreaterThanOrEqual(120)
    })
  })
})

type Piece = [from: Point, to: Point]

/** The straight pieces of a connection's line. */
const pieces = (route: Route): Piece[] => route.points.slice(1).map((to, at) => [route.points[at]!, to])

/** True when a piece of a line goes through a block, rather than only up to its edge. */
function passesOver([from, to]: Piece, over: Rect): boolean {
  for (let step = 0; step <= 200; step++) {
    const at = step / 200
    const x = from.x + (to.x - from.x) * at
    const y = from.y + (to.y - from.y) * at
    if (x > over.x + 0.5 && x < over.x + over.w - 0.5 && y > over.y + 0.5 && y < over.y + over.h - 0.5) return true
  }
  return false
}

const turn = (at: Point, from: Point, to: Point): number => (from.x - at.x) * (to.y - at.y) - (from.y - at.y) * (to.x - at.x)

/** True when two pieces of line go through each other. */
function crosses([a, b]: Piece, [c, d]: Piece): boolean {
  const one = turn(c, d, a)
  const two = turn(c, d, b)
  const three = turn(a, b, c)
  const four = turn(a, b, d)
  return ((one > 0 && two < 0) || (one < 0 && two > 0)) && ((three > 0 && four < 0) || (three < 0 && four > 0))
}

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('dl-storage-keys-with-platform', () => {
  const asks = asking('dl-storage-keys-with-platform')

  it('asks about a store whose keys are held by the platform', () => {
    expect(asks(model([node('bq', 'bigquery')]))).toEqual(['dl-storage-keys-with-platform:bq'])
    expect(asks(model([node('cs', 'cloudStorage'), node('bt', 'bigtable')]))).toEqual([
      'dl-storage-keys-with-platform:cs',
      'dl-storage-keys-with-platform:bt',
    ])
  })

  it('stops asking once the keys are ours, or a key service is joined to the store', () => {
    expect(asks(model([node('bq', 'bigquery', { encryption: 'customerManaged' })]))).toEqual([])
    // Joined in either direction.
    expect(asks(model([node('cs', 'cloudStorage'), node('kms', 'keyManagement')], [edge('cs', 'kms', {}, 'e1')]))).toEqual([])
    expect(asks(model([node('cs', 'cloudStorage'), node('kms', 'keyManagement')], [edge('kms', 'cs', {}, 'e1')]))).toEqual([])
    // A key service elsewhere in the diagram is not enough.
    expect(asks(model([node('cs', 'cloudStorage'), node('kms', 'keyManagement')]))).toEqual(['dl-storage-keys-with-platform:cs'])
  })

  it('leaves alone a store that is not one of this pack\u2019s', () => {
    expect(asks(model([node('db', 'database')]))).toEqual([])
  })
})

describe('dl-pipeline-without-orchestrator', () => {
  const asks = asking('dl-pipeline-without-orchestrator')

  it('asks about a pipeline that nothing in the diagram starts or watches', () => {
    expect(asks(model([node('df', 'dataflow')]))).toEqual(['dl-pipeline-without-orchestrator:df'])
    expect(asks(model([node('dp', 'dataproc'), node('sql', 'bigquerySqlTransform')]))).toEqual([
      'dl-pipeline-without-orchestrator:dp',
      'dl-pipeline-without-orchestrator:sql',
    ])
  })

  it('stops asking once an orchestrator or a scheduler is joined to it', () => {
    expect(asks(model([node('df', 'dataflow'), node('airflow', 'cloudComposer')], [edge('airflow', 'df', {}, 'e1')]))).toEqual([])
    expect(asks(model([node('df', 'dataflow'), node('cron', 'cloudScheduler')], [edge('cron', 'df', {}, 'e1')]))).toEqual([])
  })

  it('takes what feeds a streaming pipeline as its starting point, but not for a batch one', () => {
    const streaming = model([node('df', 'dataflow', { mode: 'streaming' }), node('ps', 'pubsub')], [edge('ps', 'df', {}, 'e1')])
    const batch = model([node('df', 'dataflow', { mode: 'batch' }), node('ps', 'pubsub')], [edge('ps', 'df', {}, 'e1')])

    expect(asks(streaming)).toEqual([])
    expect(asks(batch)).toEqual(['dl-pipeline-without-orchestrator:df'])
  })

  it('leaves alone a block that is not a pipeline', () => {
    expect(asks(model([node('svc', 'service'), node('cs', 'cloudStorage')]))).toEqual([])
  })
})

describe('dl-raw-zone-without-retention', () => {
  const asks = asking('dl-raw-zone-without-retention')

  it('asks about a zone that takes data in as it arrives and keeps it without a limit', () => {
    for (const name of ['Raw zone', 'Landing zone', 'Bronze', 'Staging area']) {
      expect(asks(model([zone('z', name)])), name).toEqual(['dl-raw-zone-without-retention:z'])
    }
  })

  it('stops asking once a period is set', () => {
    expect(asks(model([zone('z', 'Raw zone', { retentionDays: 30 })]))).toEqual([])
    expect(asks(model([zone('z', 'Raw zone', { retentionDays: null })]))).toEqual(['dl-raw-zone-without-retention:z'])
  })

  it('goes by the group\u2019s name and kind, and leaves everything else alone', () => {
    expect(asks(model([zone('z', 'Curated zone')]))).toEqual([])
    expect(asks(model([{ ...node('p', 'group', { kind: 'project' }), name: 'Raw data platform' }]))).toEqual([])
    expect(asks(model([{ ...node('b', 'cloudStorage'), name: 'Raw bucket' }]))).toEqual([])
  })
})

describe('dl-raw-straight-to-consumption', () => {
  const asks = asking('dl-raw-straight-to-consumption')
  const zones = [zone('zr', 'Raw zone'), zone('zs', 'Consumption zone')]
  const raw = () => inGroup('a', 'cloudStorage', 'zr')
  const served = () => inGroup('b', 'bigquery', 'zs')

  it('asks about a connection from a raw zone straight into one that serves data', () => {
    expect(asks(model([...zones, raw(), served()], [edge('a', 'b', {}, 'e1')]))).toEqual(['dl-raw-straight-to-consumption:e1'])
    expect(asks(model([zone('zr', 'Landing'), zone('zs', 'Serving layer'), raw(), served()], [edge('a', 'b', {}, 'e1')]))).toEqual([
      'dl-raw-straight-to-consumption:e1',
    ])
  })

  it('says nothing when a curated step sits between, or when the zones are the other way round', () => {
    const curated = model([...zones, zone('zc', 'Curated zone'), raw(), inGroup('c', 'dataproc', 'zc'), served()], [edge('a', 'c', {}, 'e1'), edge('c', 'b', {}, 'e2')])
    const backwards = model([...zones, raw(), served()], [edge('b', 'a', {}, 'e1')])

    expect(asks(curated)).toEqual([])
    expect(asks(backwards)).toEqual([])
  })

  it('goes by the zone\u2019s kind', () => {
    const notAZone = model([{ ...node('zr', 'group', { kind: 'project' }), name: 'Raw zone' }, ...zones.slice(1), raw(), served()], [edge('a', 'b', {}, 'e1')])

    expect(asks(notAZone)).toEqual([])
  })
})

describe('dl-source-without-owner', () => {
  const asks = asking('dl-source-without-owner')

  it('asks about a source that feeds the lake with no owner noted', () => {
    for (const type of ['sourceSystem', 'saasApplication', 'onPremisesSystem', 'eventProducer', 'fileDrop']) {
      expect(asks(model([node('src', type), node('cs', 'cloudStorage')], [edge('src', 'cs', {}, 'e1')])), type).toEqual(['dl-source-without-owner:src'])
    }
  })

  it('stops asking once an owner is named, and leaves a source nothing reads alone', () => {
    expect(asks(model([node('src', 'sourceSystem', { owner: 'Payments team' }), node('cs', 'cloudStorage')], [edge('src', 'cs', {}, 'e1')]))).toEqual([])
    expect(asks(model([node('src', 'sourceSystem', { owner: '' })]))).toEqual([])
  })
})

describe('dl-no-governance', () => {
  const asks = asking('dl-no-governance')

  it('asks, quietly, once there is a lake and nothing in the diagram governs it', () => {
    const lake = model([node('src', 'sourceSystem'), node('df', 'dataflow'), node('cs', 'cloudStorage')])

    expect(asks(lake)).toEqual(['dl-no-governance:src'])
    const finding = runRules(lake, packs).find((candidate) => candidate.ruleId === 'dl-no-governance')
    expect(finding?.severity).toBe('info')
  })

  it('asks it of the lake itself when there is one', () => {
    expect(
      asks(model([{ ...node('lake', 'group', { kind: 'project' }), name: 'Data lake' }, node('src', 'sourceSystem'), node('df', 'dataflow'), node('cs', 'cloudStorage')])),
    ).toEqual(['dl-no-governance:lake'])
  })

  it('stays quiet while there are only one or two blocks, and once anything governs the lake', () => {
    expect(asks(model([node('cs', 'cloudStorage')]))).toEqual([])
    expect(asks(model([node('cs', 'cloudStorage'), node('df', 'dataflow')]))).toEqual([])
    expect(asks(model([node('cs', 'cloudStorage'), node('df', 'dataflow'), node('bq', 'bigquery'), node('kms', 'keyManagement')]))).toEqual([])
  })
})

describe('a topic and the questions of core', () => {
  const coreAsks = (ruleId: string, m = model()) => runRules(m, packs).filter((f) => f.packId === core.id && f.ruleId === ruleId).map((f) => f.targetId)

  // The pack used to ask this itself. A topic is a queue to the rules, so the question of core about a message that keeps
  // failing is asked of a topic a pipeline takes from, and stops with a dead-letter topic.
  it('is asked what happens to a message that keeps failing by the question every queue gets', () => {
    const fed = [node('ps', 'pubsub'), node('df', 'dataflow')]
    expect(coreAsks('core-queue-no-dead-letter', model(fed, [edge('ps', 'df', {}, 'e1')]))).toEqual(['ps'])
    expect(coreAsks('core-queue-no-dead-letter', model([node('ps', 'pubsub', { deadLetter: true }), node('df', 'dataflow')], [edge('ps', 'df', {}, 'e1')]))).toEqual([])
    expect(coreAsks('core-queue-no-dead-letter', model([node('ps', 'pubsub')]))).toEqual([])
    // The pack itself asks nothing about the topic.
    expect(asked(model(fed, [edge('ps', 'df', {}, 'e1')])).filter((finding) => finding.endsWith(':ps'))).toEqual([])
  })

  it('is not asked about one consumer, because a topic starts with two', () => {
    expect(coreAsks('core-queue-single-consumer', model([node('ps', 'pubsub'), node('df', 'dataflow')], [edge('ps', 'df', {}, 'e1')]))).toEqual([])
    expect(coreAsks('core-queue-single-consumer', model([node('ps', 'pubsub', { consumers: 1 }), node('df', 'dataflow')], [edge('ps', 'df', {}, 'e1')]))).toEqual(['ps'])
  })

  it('is left alone by the questions about taking when it only hands its changes to a store', () => {
    const toStore = [node('ds', 'datastream'), node('cs', 'cloudStorage')]
    expect(coreAsks('core-queue-single-consumer', model(toStore, [edge('ds', 'cs', {}, 'e1')]))).toEqual([])
    expect(coreAsks('core-queue-no-dead-letter', model(toStore, [edge('ds', 'cs', {}, 'e1')]))).toEqual([])
  })
})
