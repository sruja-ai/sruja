import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as files from '../io/importExport.ts'
import { NOT_KEPT, STORAGE_KEY, parseSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams } from './diagrams.ts'
import { saveOpen } from './saving.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/** A stand-in for the browser's local storage. */
function keeping(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

/** One that keeps nothing, as a browser does when its storage is full. */
const keepingNothing = (): StorageLike => ({
  getItem: () => null,
  setItem: () => {
    throw new Error('The storage is full.')
  },
  removeItem: () => undefined,
})

/** What is on screen now, as the app hands it to the save. */
const onScreen = () => ({ model: useDiagram.getState().model, viewport: null, prefs: {} })
const messages = () => useUi.getState().toasts.map((toast) => toast.message)
const light = () => useUi.getState().saved

beforeEach(() => {
  useUi.setState({ toasts: [], saved: 'idle' })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.getState().adopt({ id: 'd1', name: 'Orders', viewport: null, listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }] })
  useDiagram.getState().open(model([node('svc1', 'service')]))
})

describe('saying how a save went', () => {
  it('says nothing when the browser kept it, and the light says so', () => {
    const where = keeping()

    saveOpen(onScreen(), where)

    expect(messages()).toEqual([])
    expect(light()).toBe('saved')
    expect(parseSaved(where.getItem(STORAGE_KEY) ?? '').saved?.diagrams.map((diagram) => diagram.name)).toEqual(['Orders'])
  })

  it('says once that the browser could not keep it, however many changes are lost while the message is on show', () => {
    const where = keepingNothing()
    saveOpen(onScreen(), where)
    useDiagram.getState().addBlock('database', { x: 400, y: 0 })
    saveOpen(onScreen(), where)
    useDiagram.getState().addBlock('queue', { x: 800, y: 0 })
    saveOpen(onScreen(), where)

    expect(messages()).toEqual([NOT_KEPT])
    expect(light()).toBe('unsaved')
  })

  it('says it again once the message has been dismissed, since what is drawn after that is kept nowhere else', () => {
    const where = keepingNothing()
    saveOpen(onScreen(), where)
    // As its own action, "Download it", takes it away.
    const [first] = useUi.getState().toasts
    if (first) useUi.getState().dismissToast(first.id)
    expect(messages()).toEqual([])

    useDiagram.getState().addBlock('database', { x: 400, y: 0 })
    saveOpen(onScreen(), where)

    expect(messages()).toEqual([NOT_KEPT])
  })

  it('takes the message away when a save keeps everything again', () => {
    saveOpen(onScreen(), keepingNothing())
    expect(messages()).toEqual([NOT_KEPT])

    saveOpen(onScreen(), keeping())

    expect(messages()).toEqual([])
    expect(light()).toBe('saved')
  })

  it('hands over, from the message, the diagram as it is on screen and not as it was when the message was made', () => {
    const handed = vi.spyOn(files, 'downloadDiagram').mockImplementation(() => undefined)
    saveOpen(onScreen(), keepingNothing())
    // Drawn in the moment before the button is pressed, after the save that made the message.
    const added = useDiagram.getState().addBlock('database', { x: 400, y: 0 })

    useUi.getState().toasts[0]?.action?.run()

    expect(handed).toHaveBeenCalledOnce()
    expect(handed.mock.calls[0]?.[0].nodes.map((block) => block.id)).toEqual(['svc1', added])
  })
})
