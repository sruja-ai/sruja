import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { frameAt, frameOf, spotOf, traceOf } from './playback.ts'
import type { Flow, Step } from './types.ts'

const step = (id: string, fields: Partial<Step> = {}): Step => ({ id, type: 'process', caption: id, ...fields })
const flow = (...steps: Step[]): Flow => ({ id: 'orders', name: 'Orders', steps })
const opener = (id: string) => ({ ...node('open-' + id, 'service'), opens: id })

it('recovers when the home diagram disappears, then plays the same scenario when home is available again', () => {
  const scenario = flow(step('Call', { edge: 'request', type: 'message' }))
  const diagrams = new Map<string, ReturnType<typeof model>>()
  expect(frameAt('home', diagrams, scenario, -3)).toMatchObject({ index: -1, whole: true, caption: '', diagramId: 'home' })
  expect(frameAt('home', diagrams, scenario, 0)).toMatchObject({ whole: true, caption: '', travelling: [] })

  diagrams.set('home', model([node('api', 'service'), node('db', 'database')], [edge('api', 'db', {}, 'request')]))
  expect(frameAt('home', diagrams, scenario, 0)).toMatchObject({ caption: 'Call', lit: new Set(['api', 'db']) })
  expect(frameAt('home', diagrams, scenario, 9)).toMatchObject({ index: 1, whole: true, caption: '' })
  expect(frameAt('home', diagrams, scenario, -3)).toMatchObject({ index: -1, whole: true, caption: '' })
})

it('keeps simultaneous captions and the speaker when playback loses a diagram', () => {
  const scenario = flow(step('Read ledger', {
    diagram: 'removed', actor: 'Clerk', nodes: ['ledger'],
    parallel: [step('Send alert', { diagram: 'removed', edge: 'alert', type: 'message' })],
  }))
  const diagrams = new Map([['home', model([node('ledger', 'database')])]])
  expect(frameAt('home', diagrams, scenario, 0)).toMatchObject({
    missingDiagram: 'removed', actor: 'Clerk', caption: 'Read ledger\nSend alert',
    whole: true, lit: new Set(), travelling: [],
  })
})

it('does not treat a new explicit visit as leaving the preceding diagram when the first child step backs up', () => {
  const diagrams = new Map([
    ['home', model([opener('first')])],
    ['first', model([opener('second')])],
    ['second', model([opener('third')])],
    ['third', model()],
  ])
  const actual = traceOf('home', [
    step('First', { diagram: 'first' }),
    step('Second', { diagram: 'second', out: true }),
    step('Third', { diagram: 'third' }),
  ], diagrams)
  expect(actual[2]?.trail).toEqual([
    { diagram: 'home', block: 'open-first' },
    { diagram: 'first', block: 'open-second' },
    { diagram: 'second', block: 'open-third' },
  ])
})

it('lights endpoints without sending a dot for a process, and leaves their common enclosing groups clear', () => {
  const drawing = model([
    node('outer', 'group'),
    { ...node('inner', 'group'), parent: 'outer' },
    { ...node('api', 'service'), parent: 'inner' },
    { ...node('db', 'database'), parent: 'inner' },
    { ...node('cache', 'cache'), parent: 'outer' },
    node('unused', 'service'),
  ], [edge('api', 'db', {}, 'read'), edge('api', 'cache', {}, 'cache-read'), edge('unused', 'db', {}, 'idle')])
  const scenario = flow(step('Process order', { edge: 'read', failedNodes: ['cache'] }))
  const frame = frameOf(drawing, scenario, 0)
  expect(frame.travelling).toEqual([])
  expect(spotOf(drawing, frame)).toMatchObject({
    lit: new Set(['api', 'db']), down: new Set(['cache']),
    dimmedBlocks: new Set(['unused']), dimmedLinks: new Set(['cache-read', 'idle']),
  })
  expect(spotOf(drawing, frameOf(drawing, scenario, -1))).toMatchObject({
    dimmedBlocks: new Set(), dimmedLinks: new Set(),
  })
})

it('attaches a sibling step to its real parent at the depth limit', () => {
  const diagrams = new Map([
    ['home', model([opener('first')])],
    ['first', model([opener('second')])],
    ['second', model([opener('third'), opener('sibling')])],
    ['third', model([opener('sibling')])],
    ['sibling', model()],
  ])
  const places = traceOf('home', [
    step('First', { diagram: 'first' }),
    step('Second', { diagram: 'second' }),
    step('Third', { diagram: 'third' }),
    step('Sibling', { diagram: 'sibling' }),
  ], diagrams)
  expect(places[3]?.trail).toEqual([
    { diagram: 'home', block: 'open-first' },
    { diagram: 'first', block: 'open-second' },
    { diagram: 'second', block: 'open-sibling' },
  ])
})
