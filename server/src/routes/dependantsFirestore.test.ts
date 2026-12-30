import { Firestore } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import { DAY } from '../http.ts'
import { shareRecords } from '../shareRecords.ts'

// In production the query needs the composite index on shares (dependsOn array-contains, expiresAt ascending) created
// by server/infra/setup.sh; the emulator does not enforce index requirements. Rows change in the publish transaction.
it.runIf(process.env.FIRESTORE_EMULATOR_HOST)('finds 200 dependants, and follows two publishes at once, in Firestore', async () => {
  const db = new Firestore({ projectId: 'sruja-share-test' })
  try {
    const records = shareRecords(firestoreShareDb(db))
    const domain = `${crypto.randomUUID()}.example`
    const aLinkId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16)
    const [target, other] = [aLinkId(), aLinkId()]
    const createdAt = new Date()
    const publish = (id: string, version: number, link: string) => records.publishVersion(id, {
      mode: 'team', teamDomain: domain, title: 'Shop', version, diagramJson: JSON.stringify({ about: { owner: 'Payments' }, nodes: [{ id: 'a' }], linkedSystems: [{ block: 'a', link }] }),
      ownerUid: 'ana', publisherUid: 'ana', publishedBy: 'ana@example.org',
      createdAt, updatedAt: createdAt, publishedAt: createdAt, expiresAt: new Date(Date.now() + DAY),
    }, version === 1 ? null : version - 1, 20, undefined, undefined, true)
    const ids = Array.from({ length: 200 }, aLinkId)
    // Keep setup within the emulator's transaction capacity. The competing writes below still run together.
    for (let i = 0; i < ids.length; i += 5) {
      const seeded = await Promise.all(ids.slice(i, i + 5).map(id => publish(id, 1, target)))
      expect(seeded.every(result => result === 'ok')).toBe(true)
    }
    const pointingAt = async (id: string) => (await records.dependantsOf(id, domain)).map((one) => one.id).sort()
    expect(await pointingAt(target)).toEqual([])
    // One after the other: every listing writes the one doc of its Workspace.
    for (const id of ids) expect(await records.list(id, (await records.get(id))!, 200, new Date(), true)).toBe('ok')
    expect(await pointingAt(target)).toEqual([...ids].sort())
    expect(await records.dependantsOf(target, 'other.example')).toEqual([])
    expect((await records.dependantsOf(target, domain))[0]).toMatchObject({ title: 'Shop', team: 'Payments', version: 1, teamDomain: domain })

    const [first, ...rest] = ids as [string, ...string[]]
    const links = [target, other]
    const outcomes = await Promise.all(links.map((link) => publish(first, 2, link)))
    expect(outcomes.toSorted()).toEqual(['ok', 'stale'])
    const winner = links[outcomes.indexOf('ok')]!
    expect((await pointingAt(target)).includes(first)).toBe(winner === target)
    expect((await pointingAt(other)).includes(first)).toBe(winner === other)

    const [stopped, unlisted] = rest as [string, string]
    await records.deleteTeam(stopped, (await records.get(stopped))!)
    await records.unlist(unlisted, (await records.get(unlisted))!)
    const left = await pointingAt(target)
    expect(left).not.toContain(stopped)
    expect(left).not.toContain(unlisted)
  } finally {
    await db.terminate()
  }
}, 120_000)
