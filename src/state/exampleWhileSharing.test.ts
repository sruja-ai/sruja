import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { shareOf } from '../io/shareRecords.ts'
import { loadSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { makeTeamLink } from '../panels/makeTeamLink.ts'
import { model, node } from '../testing/fixtures.ts'
import { fakeShareService } from '../testing/shareService.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { openExample } from './examples.ts'
import { createInitialState, useDiagram } from './store.ts'
import { originOf } from './teamLinks.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'

/*
 * An example opened while a link to the blank system is still being made. The service's answers and the
 * loading of packs are held back, so each can come first.
 */

const PAGE = 'https://sruja.test/'
const example = { name: 'Data lake', model: model([node('raw', 'database')]) }
const originalAuth = firebaseAuth()

function standIn(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

function held() {
  let release = () => {}
  const until = new Promise<void>((resolve) => (release = resolve))
  return { until, release }
}

let storage: StorageLike
let service: ReturnType<typeof fakeShareService>
/** The ids kept in the storage, as a reload would read them. */
const keptIds = () => loadSaved(storage).saved?.diagrams.map((diagram) => diagram.id)
const openId = () => useDiagrams.getState().id

beforeEach(async () => {
  storage = standIn()
  vi.stubGlobal('localStorage', storage)
  useDiagramStorage(storage)
  useUndoStorage(standIn())
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ toasts: [] })
  service = fakeShareService()
  shareServiceIs('https://share.example')
  shareFetchIs(service.answer)
  await useDiagrams.getState().create()
})

afterEach(() => {
  shareServiceIs(null)
  shareFetchIs(fetch)
  firebaseAuthIs(originalAuth)
  vi.unstubAllGlobals()
})

/** Adds a block, starts sharing it, and undoes the block while the service has not answered. */
function shareThenUndo(answered: Promise<void>) {
  shareFetchIs(async (...asked) => {
    await answered
    return service.answer(...asked)
  })
  useDiagram.getState().addBlock('service', { x: 0, y: 0 })
  const sharing = useDiagrams.getState().share(null, PAGE)
  useDiagram.getState().undo()
  expect(useDiagram.getState().model.nodes).toEqual([])
  return sharing
}

/** Opens the diagram again and ends its link, which must take the one share off the service. */
async function expectStopSharingEnds(id: string) {
  expect(service.objects.size).toBe(1)
  await useDiagrams.getState().open(id)
  expect(await useDiagrams.getState().stopSharing()).toEqual({ ok: true })
  expect(service.objects.size).toBe(0)
}

describe('an example opened while the blank system is being shared', () => {
  it('opens beside it when the service answers after the example is open', async () => {
    const shared = openId()
    const answer = held()
    const sharing = shareThenUndo(answer.until)

    expect(await openExample(example)).toBe('new')
    const opened = openId()
    answer.release()
    expect(await sharing).toMatchObject({ ok: true })

    expect(keptIds()).toContain(shared)
    expect(shareOf(shared)).not.toBeNull()
    expect(shareOf(opened)).toBeNull()
    await expectStopSharingEnds(shared)
  })

  it('opens beside it when the service answers while the packs load', async () => {
    const shared = openId()
    const answer = held()
    const packs = held()
    const sharing = shareThenUndo(answer.until)
    useDiagram.setState({ prepare: () => packs.until })

    const opening = openExample(example)
    answer.release()
    expect(await sharing).toMatchObject({ ok: true })
    packs.release()

    expect(await opening).toBe('new')
    expect(keptIds()).toContain(shared)
    expect(shareOf(openId())).toBeNull()
    await expectStopSharingEnds(shared)
  })

  it.each(['before', 'after'])('is refused when the share starts while the packs load and is answered %s they have', async (order) => {
    const shared = openId()
    const answer = held()
    const packs = held()
    useDiagram.setState({ prepare: () => packs.until })
    const opening = openExample(example)
    const sharing = shareThenUndo(answer.until)

    if (order === 'before') {
      answer.release()
      await sharing
    }
    packs.release()
    expect(await opening).toBe('refused')
    expect(useUi.getState().toasts.at(-1)?.message).toContain('Please try again.')
    answer.release()
    expect(await sharing).toMatchObject({ ok: true })

    expect(openId()).toBe(shared)
    expect(keptIds()).toEqual([shared])
    await expectStopSharingEnds(shared)
  })

  it('is refused when a share starts while the packs load, with nothing else changed', async () => {
    const shared = openId()
    const packs = held()
    useDiagram.setState({ prepare: () => packs.until })
    const opening = openExample(example)
    const sharing = useDiagrams.getState().share(null, PAGE)
    packs.release()

    expect(await opening).toBe('refused')
    expect(useUi.getState().toasts.at(-1)?.message).toBe('The diagram on screen was shared while another was opening. Please try again.')
    expect(await sharing).toMatchObject({ ok: true })
    expect(keptIds()).toEqual([shared])
    await expectStopSharingEnds(shared)
  })

  it('takes its place again once the share was refused', async () => {
    shareFetchIs(async () => new Response(JSON.stringify({ error: 'busy' }), { status: 503 }))
    expect(await useDiagrams.getState().share(null, PAGE)).toMatchObject({ ok: false })

    expect(await openExample(example)).toBe('in place')
  })
})

describe('an example opened while a team link to the blank system is being made', () => {
  const team = () => makeTeamLink({ diagramId: openId(), diagramJson: useDiagrams.getState().toTeamJson(), title: 'Orders', days: 90 })

  it.each(['sign-in', 'service'])('leaves the link with the system it was made from when the %s is slow', async (slow) => {
    const shared = openId()
    const answer = held()
    firebaseAuthIs({ ...originalAuth, available: true, idToken: async () => (slow === 'sign-in' ? answer.until.then(() => 'token') : 'token') })
    shareFetchIs(async () => {
      if (slow === 'service') await answer.until
      return Response.json({ id: 'abcdefghij123456', expiresAt: '2099-01-01T00:00:00.000Z', version: 1 })
    })
    const making = team()

    expect(await openExample(example)).toBe('new')
    answer.release()
    const made = await making

    if (!made.ok) throw new Error(made.trouble)
    expect(keptIds()).toContain(shared)
    expect(originOf(shared)).toEqual({ share: made.id, version: 1 })
    expect(originOf(openId())).toBeNull()
  })

  it('says to sign in where there is no sign-in, and leaves the system free to be replaced', async () => {
    firebaseAuthIs({ ...originalAuth, available: true, idToken: async () => null })

    expect(await team()).toEqual({ ok: false, trouble: 'Sign in with a Google Workspace account to make a team link.' })
    expect(await openExample(example)).toBe('in place')
  })
})
