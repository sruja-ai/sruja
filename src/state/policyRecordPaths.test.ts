import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { publishedTextOf } from '../io/compare.ts'
import { bundleText, importDiagram } from '../io/importExport.ts'
import { shareFetchIs, shareServiceIs, sharedLinkIn } from '../io/share.ts'
import type { StorageLike } from '../io/storage.ts'
import { policiesOf, removePolicy } from '../model/appliedPolicies.ts'
import { copyOf, pasted } from '../model/clipboard.ts'
import { isBlank } from '../model/defaults.ts'
import { extract } from '../model/detail.ts'
import { addBlock, addConnection, removeElements } from '../model/ops.ts'
import { readPolicyRecords } from '../model/policyRecords.ts'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node, stored } from '../testing/fixtures.ts'
import { policyRecordStandings, recordFingerprint } from '../rules/policyRecordStanding.ts'
import { ACCESS, RECOVERY, decision, evidence, ledgerModel, restrictedEvidence } from '../testing/policyRecords.ts'
import { fakeShareService } from '../testing/shareService.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { keepUndo, keptUndo, useUndoStorage } from './undoKeeper.ts'

/* What every path that rewrites a diagram does with its records, the ones that do not read too. */

const UNREAD = { kind: 'waiver', target: 'ledger', words: 'From a later version' }
const RECORDS: readonly unknown[] = [evidence(), restrictedEvidence({ id: 'r2', target: 'archive' }), UNREAD, 'words', decision({ target: 'e1' })]
const recorded = (): Model => ({ ...ledgerModel(), policyRecords: RECORDS })

describe('changing the drawing', () => {
  it('keeps the records of a removed block or connection, and of a removed policy', () => {
    expect(removeElements(recorded(), ['ledger'], ['e2']).policyRecords).toBe(RECORDS)
    expect(removePolicy(removePolicy(recorded(), 'access'), 'recovery').policyRecords).toBe(RECORDS)
  })

  it('gives the id of a removed target to nothing new, which would take its records over', () => {
    const drawing: Model = { ...model([node('svc1', 'service'), node('db1', 'database')]), policyRecords: [evidence({ target: 'e1' }), { ...UNREAD, target: 'db2' }] }
    expect(addBlock(drawing, 'database', { x: 0, y: 0 }, [core]).nodes.at(-1)?.id).toBe('db3')
    expect(addConnection(drawing, 'svc1', 'db1', [core]).edges.at(-1)?.id).toBe('e2')
  })

  it('adds blocks beside a list that is not one', () => {
    const drawing: Model = { ...model([node('db1', 'database')]), policyRecords: { target: 'db2' } }
    expect(addBlock(drawing, 'database', { x: 0, y: 0 }, [core]).nodes.at(-1)?.id).toBe('db2')
  })

  it('copies no record with a pasted block, and gives a cut block its own back', () => {
    const { model: after, nodeIds } = pasted(copyOf(recorded(), ['ledger']), recorded(), [core])
    expect(nodeIds).not.toContain('ledger')
    expect(after.policyRecords).toBe(RECORDS)

    const cut = copyOf(recorded(), ['api', 'ledger'])
    const back = pasted(cut, removeElements(recorded(), ['api', 'ledger'], []), [core], undefined, true)
    expect([back.nodeIds, back.edgeIds]).toEqual([['api', 'ledger'], ['e1']])
  })

  it('does not take a frame with records for a blank diagram', () => {
    const frame = model([node('grp1', 'group')])
    expect([isBlank(frame), isBlank({ ...frame, policyRecords: [evidence({ target: 'grp1' })] })]).toEqual([true, false])
  })
})

describe('moving blocks to a diagram of their own', () => {
  const move = (drawing: Model, ids: string[]) => extract(drawing, ids, { id: 'inside', name: 'Inside' }, { id: 'main' }, [core])!

  it('moves the records of what moves, and leaves the others where they are', () => {
    const { parent, detail } = move(recorded(), ['api', 'ledger'])
    expect(detail.policyRecords).toEqual([RECORDS[0], UNREAD, RECORDS[4]])
    expect(parent.policyRecords).toEqual([RECORDS[1], 'words'])
  })

  it('leaves a decision about a connection that crosses the edge with that connection, and makes no second one', () => {
    const { parent, detail } = move(recorded(), ['ledger'])
    expect(parent.policyRecords).toEqual([RECORDS[1], 'words', RECORDS[4]])
    expect(parent.edges.some((edge) => edge.id === 'e1')).toBe(true)
    expect(detail.policyRecords).toEqual([RECORDS[0], UNREAD])
  })

  it('adds no key where there is nothing to keep', () => {
    const { parent, detail } = move({ ...recorded(), policyRecords: [evidence()] }, ['ledger'])
    expect(JSON.parse(JSON.stringify(parent))).not.toHaveProperty('policyRecords')
    expect(detail.policyRecords).toEqual([evidence()])
    for (const side of Object.values(move(ledgerModel(), ['ledger']))) expect('policyRecords' in side).toBe(false)
  })

  /** How the checks about one target stand, and the records whose policy, check or target is gone. */
  const standingsOf = (drawing: Model, target: string) => {
    const { records, unread } = readPolicyRecords(drawing.policyRecords)
    const own = ({ target: about }: { target: string }) => about === target
    const { standings, detached } = policyRecordStandings({ model: drawing, records: records.filter(own), unread: unread.filter(own), policies: policiesOf(drawing), today: '2026-12-24' })
    return { standings: standings.map(({ policy, standing, decision }) => [policy, standing, decision?.changed ?? []]), detached }
  }
  const decidedAbout = (drawing: Model, target: string, id: string) => decision({ id, target, about: recordFingerprint(drawing, ACCESS.rules[0]!, target)! })

  it('leaves a decision in force when its block moves with all it is joined to, and takes only the policy it names', () => {
    const drawing: Model = { ...ledgerModel(), policyRecords: [decidedAbout(ledgerModel(), 'ledger', 'd1')] }
    const before = standingsOf(drawing, 'ledger')
    expect(before).toEqual({ standings: [['access', 'decided', []]], detached: [] })
    const { parent, detail } = move(drawing, ['api', 'ledger'])
    expect(standingsOf(detail, 'ledger')).toEqual(before)
    expect(detail.policies).toEqual([ACCESS])
    expect(parent.policies).toEqual([ACCESS, RECOVERY])
  })

  it('asks for another look, and does not call the policy removed, when a connection of the block is made again', () => {
    const { detail } = move({ ...ledgerModel(), policyRecords: [decidedAbout(ledgerModel(), 'ledger', 'd1')] }, ['ledger'])
    expect(standingsOf(detail, 'ledger')).toEqual({ standings: [['access', 'reopened', ['connections']]], detached: [] })
  })

  it('takes no policy along without a record that names one', () => {
    expect(move(ledgerModel(), ['ledger']).detail).not.toHaveProperty('policies')
  })

  it('leaves a list that is not one as it is', () => {
    const { parent, detail } = move({ ...recorded(), policyRecords: 'records' }, ['ledger'])
    expect(parent.policyRecords).toBe('records')
    expect('policyRecords' in detail).toBe(false)
  })
})

function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

describe('keeping and sending a diagram', () => {
  const now = () => useDiagrams.getState()
  const drawn = () => useDiagram.getState().model
  /** This app with nothing kept, as in another browser. */
  const useEmptyBrowser = () => {
    useDiagramStorage(memoryStorage())
    useUndoStorage(memoryStorage())
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
  }

  beforeEach(() => {
    useEmptyBrowser()
    shareServiceIs('https://share.example')
    shareFetchIs(fakeShareService().answer)
  })
  afterEach(() => {
    shareServiceIs(null)
    shareFetchIs(fetch)
  })

  it('brings the records back with an undo, and keeps them in the undo steps of the tab', async () => {
    await useDiagram.getState().open(recorded())
    useDiagram.getState().removeElements(['ledger'], [])
    expect(drawn().policyRecords).toEqual(RECORDS)
    useDiagram.getState().undo()
    expect(drawn()).toEqual(recorded())

    const before: Model = { ...recorded(), policyRecords: RECORDS.slice(0, 3) }
    keepUndo('orders', { past: [ledgerModel(), before], future: [] }, recorded())
    expect(keptUndo('orders', recorded()).past).toEqual([ledgerModel(), before])
  })

  it('keeps the records with their policy when blocks move, and gives them back when that step is undone', async () => {
    await now().importModel({ ...recorded(), policyRecords: [evidence()] }, 'Orders')
    const [home, before] = [now().id, drawn()]
    const { parent } = extract(before, ['ledger'], { id: 'inside', name: 'Inside' }, { id: home }, [core])!
    await useDiagram.getState().replace(parent)
    expect(drawn().policyRecords).toBeUndefined()
    useDiagram.getState().undo()
    expect(drawn()).toEqual(before)

    await now().move(['ledger'], 'Inside')
    const inside = now().id
    await now().open(home)
    expect(drawn()).toMatchObject({ policies: [ACCESS, RECOVERY] })
    await now().open(inside)
    expect(drawn()).toMatchObject({ policies: [ACCESS], policyRecords: [evidence()] })
  })

  it('keeps them in a copy of the diagram', async () => {
    await now().importModel(recorded(), 'Orders')
    const original = now().id
    await now().duplicate()
    expect(now().id).not.toBe(original)
    expect(drawn().policyRecords).toEqual(RECORDS)
  })

  it('keeps them in a file of one diagram and of several', async () => {
    const [one, two] = [stored('a', 'A', [], { model: recorded() }), stored('b', 'B', [], { model: recorded() })]
    expect(await importDiagram(bundleText([one]))).toMatchObject({ ok: true, model: { policyRecords: RECORDS } })
    expect(await importDiagram(bundleText([one, two]))).toMatchObject({ ok: true, model: { policyRecords: RECORDS }, others: [{ model: { policyRecords: RECORDS } }] })
  })

  it.each([
    ['leaves them out of a shared link, and says so by offering the choice', false, undefined],
    ['keeps them through a shared link when evidence is asked for', true, RECORDS],
  ])('%s', async (_name, includeEvidence, expected) => {
    await now().importModel(recorded(), 'Orders')
    expect(now().shareHasEvidence()).toBe(true)
    const made = await now().share(null, 'https://sruja-ai.github.io/', includeEvidence)
    if (!made.ok) throw new Error(made.reason)
    // The diagram that was shared keeps its own.
    expect(drawn().policyRecords).toEqual(RECORDS)
    useEmptyBrowser()
    await now().openShared(sharedLinkIn(new URL(made.link).hash)!, vi.fn())
    expect(drawn().policyRecords).toEqual(expected)
  })

  it('leaves out a list that does not read as well, since what it holds is not known', async () => {
    await now().importModel({ ...recorded(), policyRecords: 'Ask Asha about the ledger.' }, 'Orders')
    expect(now().shareHasEvidence()).toBe(true)
    expect(now().toTeamJson()).not.toContain('Asha')
    expect(now().toTeamJson(true)).toContain('Asha')
  })

  it('tells two versions apart by their records', () => {
    const text = (one: Model) => publishedTextOf({ id: 'a', name: 'A', model: one })
    expect(text(recorded())).toBe(text(recorded()))
    expect(text(recorded())).not.toBe(text(ledgerModel()))
  })
})
