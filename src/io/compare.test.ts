import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { createRegistry, packRegistry, packsOfModel } from '../packs/registry.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { aboutOf, compareDesigns, otherPacksOf } from './compare.ts'
import { manifest as aws } from '../packs/aws/manifest.ts'

/**
 * The case for a change, said by the review itself: the questions the proposed design settles, the
 * ones both designs are asked, and the ones the change adds. Two drawings, one review, side by side
 * (story 7).
 */
describe('comparing two designs', () => {
  /** A service something calls, writing to a single-replica store: three questions at least. */
  const mine = () =>
    model(
      [node('lb1', 'load-balancer'), node('svc1', 'service'), { ...node('db1', 'database'), name: 'Orders DB' }],
      [edge('lb1', 'svc1'), edge('svc1', 'db1', { interaction: 'read-write' })],
    )

  /** The proposed design: two replicas, and a service sized for 1,200 requests a second. */
  const other = () => ({
    ...mine(),
    nodes: mine().nodes.map((n) =>
      n.id === 'db1' ? { ...n, props: { replicas: 2 } } : n.id === 'svc1' ? { ...n, props: { requestsPerSecond: 1200 } } : n,
    ),
  })

  it('puts the questions the other design settles apart from the ones it keeps and adds', () => {
    const said = compareDesigns(mine(), other(), [core], [core])

    // The replicas question the proposed design answers is settled; the question about the data it
    // holds, which only the sized service raises, is added by the change.
    expect(said.settled.map((q) => q.ruleId)).toContain('core-db-no-replica')
    expect(said.settled.map((q) => q.ruleId)).not.toContain('core-data-size-follows-rate')
    // Sizing the service asks how much load one instance takes, and how much data the store it writes holds in time.
    expect(said.added.map((q) => q.ruleId)).toContain('core-data-size-follows-rate')
    expect(said.added.map((q) => q.ruleId)).toContain('core-rate-on-one-instance')
    // What both are asked is counted once, and none of it is counted twice.
    expect(said.kept.map((q) => q.ruleId)).toContain('core-single-instance-service')
    const everywhere = [...said.settled.map((q) => q.ruleId), ...said.kept.map((q) => q.ruleId)]
    expect(new Set(everywhere).size).toBe(everywhere.length)
  })

  it('counts nothing to settle or add where the designs are the same', () => {
    const same = compareDesigns(mine(), mine(), [core], [core])

    expect(same.settled).toEqual([])
    expect(same.added).toEqual([])
    expect(same.kept.length).toBeGreaterThan(0)
  })

  it('says what each settled question is about, in the names of the drawing', () => {
    const said = compareDesigns(mine(), other(), [core], [core])

    expect(said.settled.map((q) => q.question)).toContain('What happens if the primary fails?')
    const failed = said.settled.find((q) => q.ruleId === 'core-db-no-replica')!
    expect(aboutOf(mine(), failed)).toBe('Orders DB')
  })

  // Each design is asked what its own packs make of it, as it would be asked with the drawing open: a block of
  // another pack is a kind of what it extends only while that pack is read, and a review run without it asks
  // nothing of the block at all.
  const cloud = () =>
    model(
      [node('client1', 'client'), node('svc1', 'fargate'), { ...node('db1', 'database'), name: 'Orders DB' }],
      [edge('client1', 'svc1'), edge('svc1', 'db1', { interaction: 'read-write' })],
      [],
      [{ id: 'aws', version: '0.1.0' }],
    )

  it('asks each design with the packs that design reads', async () => {
    // The packs ship in the build and are read the first time the registry needs one.
    await packRegistry.whenLoaded()

    const said = compareDesigns(mine(), cloud(), [core], packsOfModel(cloud()))

    // The one-instance question is asked of both designs — of the service here, of Fargate there — so it is kept,
    // and not counted as settled by a review that could not read the other design's blocks.
    expect(said.settled.map((q) => q.ruleId)).not.toContain('core-single-instance-service')
    expect(said.kept.map((q) => q.ruleId)).toContain('core-single-instance-service')
  })

  // The packs of the build are read the first time something asks for one, and the drawing on screen may never
  // have asked: the comparison asks, so the other design is read as it lists its packs however this one was opened.
  it('reads the packs of the build before it says what the other design runs', async () => {
    // A registry of its own, whose packs are only read when something asks: nothing has asked yet.
    const registry = createRegistry([{ folder: 'aws', load: () => Promise.resolve(aws) }])
    expect(registry.activeFor([{ id: 'aws', version: '0.1.0' }]).packs.map((pack) => pack.id)).toEqual(['core'])

    const packs = await otherPacksOf(cloud(), registry)

    expect(packs.map((pack) => pack.id)).toContain('aws')
  })
})
