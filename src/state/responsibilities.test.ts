import { afterEach, beforeEach, expect, it } from 'vitest'
import { designNotesOf } from '../io/designNotes.ts'
import { bundleText, importDiagram } from '../io/importExport.ts'
import { shareFetchIs, sharedLinkIn, shareServiceIs } from '../io/share.ts'
import { loadSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { copyOf, pasted } from '../model/clipboard.ts'
import type { Model, Responsibility } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { runRules } from '../rules/engine.ts'
import { model, node, stored } from '../testing/fixtures.ts'
import { fakeShareService } from '../testing/shareService.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { saveOpen } from './saving.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUndoStorage } from './undoKeeper.ts'

/* What every path that keeps, copies or sends a diagram does with its list of who is responsible. */

const LIST: Responsibility[] = [
  { aspect: 'security', responsible: 'Platform team' },
  { aspect: 'security', responsible: '<b>Asha</b> & "co"' },
]
const drawing = (): Model => model([node('svc1', 'service'), node('db1', 'database')])

function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

let storage: StorageLike
const now = () => useDiagrams.getState()
const listed = () => useDiagram.getState().model.responsibilities

/** This app with nothing kept, as in another browser. */
function useEmptyBrowser(): StorageLike {
  const storage = memoryStorage()
  useDiagramStorage(storage)
  useUndoStorage(memoryStorage())
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  return storage
}

beforeEach(async () => {
  storage = useEmptyBrowser()
  shareServiceIs('https://share.example')
  shareFetchIs(fakeShareService().answer)
  await now().importModel(drawing(), 'Orders')
})
afterEach(() => {
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('makes adding, changing and removing an entry one undo step each', () => {
  const { setResponsibilities, undo } = useDiagram.getState()
  const [first, second] = LIST as [Responsibility, Responsibility]
  const start = JSON.stringify(useDiagram.getState().model)
  setResponsibilities([first])
  setResponsibilities([first, second])
  setResponsibilities([{ ...first, responsible: 'Security team' }, second])
  setResponsibilities([second])
  expect(listed()).toEqual([second])
  undo()
  expect(listed()).toEqual([{ ...first, responsible: 'Security team' }, second])
  undo()
  expect(listed()).toEqual(LIST)
  undo()
  expect(listed()).toEqual([first])
  undo()
  expect(JSON.stringify(useDiagram.getState().model)).toBe(start)
})

it('makes no undo step when nothing changes', () => {
  useDiagram.getState().setResponsibilities(LIST)
  // The list is then no longer the last key of the file.
  useDiagram.getState().setDiagramAbout({ owner: 'Payments team' })
  const { past } = useDiagram.getState().history
  useDiagram.getState().setResponsibilities([...LIST])
  expect(useDiagram.getState().history.past).toBe(past)
})

it('keeps the list in this browser, in a copy and in a downloaded file', async () => {
  useDiagram.getState().setResponsibilities(LIST)
  saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
  expect(loadSaved(storage).saved?.diagrams[0]?.model.responsibilities).toEqual(LIST)

  const original = now().id
  await now().duplicate()
  expect(now().id).not.toBe(original)
  expect(listed()).toEqual(LIST)

  const read = await importDiagram(bundleText([stored('one', 'Orders', [], { model: useDiagram.getState().model })]))
  expect(read.ok && [read.model.responsibilities, read.warnings]).toEqual([LIST, []])
})

it('goes with a share link and a team link on the terms of the diagram’s owner, whether or not evidence is included', async () => {
  useDiagram.getState().setDiagramAbout({ owner: 'Payments team' })
  useDiagram.getState().setResponsibilities(LIST)
  for (const evidence of [false, true]) {
    const sent = JSON.parse(now().toTeamJson(evidence)) as { diagrams: { model: Model }[] }
    expect([sent.diagrams[0]?.model.about, sent.diagrams[0]?.model.responsibilities]).toEqual([{ owner: 'Payments team' }, LIST])
  }

  const shared = await now().share(null, 'https://app.example/')
  if (!shared.ok) throw new Error(JSON.stringify(shared))
  storage = useEmptyBrowser()
  await now().openShared(sharedLinkIn(new URL(shared.link).hash)!, () => {})
  expect([useDiagram.getState().model.about?.owner, listed()]).toEqual(['Payments team', LIST])
})

it('stays with the diagram when a block is copied into another one', () => {
  const from: Model = { ...drawing(), responsibilities: LIST }
  expect(pasted(copyOf(from, ['svc1']), drawing(), [core]).model).not.toHaveProperty('responsibilities')
  expect(pasted(copyOf(drawing(), ['svc1']), from, [core]).model.responsibilities).toBe(LIST)
})

it('changes no question', () => {
  expect(runRules({ ...drawing(), responsibilities: LIST }, [core])).toEqual(runRules(drawing(), [core]))
})

it('is in the design notes, with markup escaped, and leaves them alone where there is no list', () => {
  const when = new Date('2026-12-24')
  const plain = designNotesOf(drawing(), [core], 'Orders', when)
  const notes = designNotesOf({ ...drawing(), responsibilities: LIST }, [core], 'Orders', when)
  const section = '\n## Who is responsible\n\n- Responsible for security: Platform team\n- Responsible for security: \\<b\\>Asha\\</b\\> & "co"\n'
  expect(notes).toContain(section)
  expect(notes.replace(section, '')).toBe(plain)
})
