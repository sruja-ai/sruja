import type { Connection, FinalConnectionState, ReactFlowInstance } from '@xyflow/react'
import type { DependencyList, EffectCallback } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { model, node } from '../testing/fixtures.ts'
import { useLinkDragHandlers } from './useLinkDragHandlers.ts'

let hooks: ReturnType<typeof hookSlots>
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useRef: (initial: unknown) => hooks.slot(() => ({ current: initial })),
  useCallback: (callback: unknown, deps: DependencyList) => hooks.memo(callback, deps),
  useEffect: (effect: EffectCallback, deps?: DependencyList) => hooks.effect(effect, deps),
}))

const LINK = { source: 'api', target: 'db', sourceHandle: null, targetHandle: null } satisfies Connection
const ON_NOTHING = { toNode: null, fromNode: { id: 'api' } } as unknown as FinalConnectionState
const joined = () => useDiagram.getState().model.edges.map(({ from, to }) => [from, to])

let page: EventTarget
let finish: () => void
let handlers: ReturnType<typeof useLinkDragHandlers>
/** The classes said on the body of the stand-in page, where `is-drawing-link` says a link is being drawn. */
const bodyClasses = new Set<string>()

beforeEach(async () => {
  page = Object.assign(new EventTarget(), {
    elementFromPoint: () => null,
    body: {
      classList: {
        add: (name: string) => bodyClasses.add(name),
        remove: (name: string) => bodyClasses.delete(name),
        contains: (name: string) => bodyClasses.has(name),
      },
    },
  })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('Element', class {})
  bodyClasses.clear()
  useUi.setState({ quickAdd: null })
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([node('api', 'service'), node('db', 'database')]))
  hooks = hookSlots()
  handlers = useLinkDragHandlers({ screenToFlowPosition: (at: object) => at } as ReactFlowInstance)
  hooks.commit()
  // The canvas library joins the two, or says where the link was let go, when it hears a touchend.
  finish = () => {
    handlers.onConnect(LINK)
    handlers.onConnectEnd({ clientX: 5, clientY: 5 } as MouseEvent, ON_NOTHING)
  }
  page.addEventListener('touchend', finish)
})
afterEach(() => {
  hooks.dispose()
  vi.unstubAllGlobals()
})

const touchStart = (fingers: number) => Object.assign(new Event('touchstart'), { touches: Array.from({ length: fingers }) })

it('joins the two, or asks for a block, when the finger is lifted', () => {
  page.dispatchEvent(new Event('touchend'))
  expect(joined()).toEqual([['api', 'db']])
  expect(useUi.getState().quickAdd).toMatchObject({ connectFrom: 'api' })
})

it('marks the drawing while a link is dragged and clears it when it ends', () => {
  handlers.onConnectStart()
  expect(bodyClasses.has('is-drawing-link')).toBe(true)
  handlers.onConnectEnd({ clientX: 5, clientY: 5 } as MouseEvent, ON_NOTHING)
  expect(bodyClasses.has('is-drawing-link')).toBe(false)
})

it.each([
  ['the touch is cancelled', () => new Event('touchcancel')],
  ['a second finger lands', () => touchStart(2)],
])('drops the link when %s', (_, event) => {
  const ended = vi.fn()
  page.addEventListener('touchend', ended)
  page.dispatchEvent(event())
  expect(ended).toHaveBeenCalledOnce()
  expect(joined()).toEqual([])
  expect(useUi.getState().quickAdd).toBeNull()
  // The next link is joined as usual.
  page.dispatchEvent(new Event('touchend'))
  expect(joined()).toEqual([['api', 'db']])
})

it('leaves the first finger alone', () => {
  const ended = vi.fn()
  page.addEventListener('touchend', ended)
  page.dispatchEvent(touchStart(1))
  expect(ended).not.toHaveBeenCalled()
})

it.each(['Escape', 'blur'])('discards a cached target and the empty drop on %s', (reason) => {
  handlers.onConnectStart()
  const event = reason === 'blur' ? new Event('blur') : Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' })
  window.dispatchEvent(event)
  if (reason === 'Escape') expect(event.defaultPrevented).toBe(true)
  expect(bodyClasses.has('is-drawing-link')).toBe(false)
  expect(joined()).toEqual([])
  expect(useUi.getState().quickAdd).toBeNull()
  handlers.onConnectStart()
  finish()
  expect(joined()).toEqual([['api', 'db']])
})
