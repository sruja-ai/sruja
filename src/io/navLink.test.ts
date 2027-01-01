import { describe, expect, it } from 'vitest'
import type { Saved } from './storage.ts'
import { addressFor, lensForTab, lensOf, overviewForLens, landingFor, localRouteIn, searchFor } from './navLink.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

/*
 * The address of a diagram: ?system=<systemId>&diagram=<diagramId>. A pure resolver says what an
 * incoming address lands on — the diagram asked for where the pair stands, the system's own last
 * place where only the system stands, and a fallback with a word of explanation where nothing does.
 */

const payments = (): Saved => {
  const top = stored('top', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
  const child = stored('child', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  const other = stored('chat-root', 'Chat overview', [node('q', 'queue')], { systemId: 's2' })
  return savedWith([top, child, other], {
    systems: { s1: systemRecord('s1', 'Payments', 'top'), s2: systemRecord('s2', 'Chat', 'chat-root', { lastOpenedDiagramId: 'chat-root' }) },
    open: 'top',
    lastOpenedSystemId: 's1',
  })
}

describe('what an address names', () => {
  it('reads nothing when the address names no system and no diagram', () => {
    expect(localRouteIn('')).toBeNull()
    expect(localRouteIn('?example=orders')).toBeNull()
    expect(localRouteIn('?present=1&foo=bar')).toBeNull()
  })

  it('reads the pair, either part alone, and tolerates nonsense gracefully', () => {
    expect(localRouteIn('?system=s1&diagram=child')).toEqual({ systemId: 's1', diagramId: 'child' })
    expect(localRouteIn('?system=s1')).toEqual({ systemId: 's1', diagramId: null })
    expect(localRouteIn('?diagram=child')).toEqual({ systemId: null, diagramId: 'child' })
    // Empty names name nothing.
    expect(localRouteIn('?system=&diagram=')).toBeNull()
  })
})

describe('where an address lands', () => {
  it('opens the exact diagram the pair names, when they belong together', () => {
    expect(landingFor({ systemId: 's1', diagramId: 'child' }, payments())).toEqual({ systemId: 's1', diagramId: 'child', stale: false })
  })

  it('never follows a diagram into the system it does not belong to', () => {
    // The chat root named with the payments system: the payments system opens where it was left.
    const landing = landingFor({ systemId: 's1', diagramId: 'chat-root' }, payments())
    expect(landing).toEqual({ systemId: 's1', diagramId: 'top', stale: true })
  })

  it('opens a system where its visitor was, from the system alone', () => {
    expect(landingFor({ systemId: 's1', diagramId: null }, payments())).toEqual({ systemId: 's1', diagramId: 'top', stale: false })
  })

  it('falls back to the last system when the named system is unknown', () => {
    const landing = landingFor({ systemId: 'nope', diagramId: null }, payments())
    expect(landing).toEqual({ systemId: 's1', diagramId: 'top', stale: true })
  })

  it('derives the system of a diagram named alone', () => {
    expect(landingFor({ systemId: null, diagramId: 'child' }, payments())).toEqual({ systemId: 's1', diagramId: 'child', stale: false })
  })

  it('tells the person so when neither name resolves, and lands in the last system', () => {
    const landing = landingFor({ systemId: null, diagramId: 'gone' }, payments())
    expect(landing).toEqual({ systemId: 's1', diagramId: 'top', stale: true })
    expect(landingFor({ systemId: 'nope', diagramId: 'also-gone' }, payments())).toEqual({ systemId: 's1', diagramId: 'top', stale: true })
  })

  it('answers nothing when there is nothing here to land in', () => {
    expect(landingFor({ systemId: 's1', diagramId: null }, savedWith([]))).toBeNull()
  })
})

describe('the address a landing writes', () => {
  it('names the system and the diagram, and keeps everything else where it was', () => {
    expect(addressFor('/app/', '?foo=1&example=x', '#s=1&k=2', 's1', 'child')).toBe('/app/?foo=1&example=x&system=s1&diagram=child#s=1&k=2')
    expect(addressFor('/', '?system=s1&diagram=child', '', 's2', 'chat-root')).toBe('/?system=s2&diagram=chat-root')
    expect(addressFor('/', '', '', 's1', 'top')).toBe('/?system=s1&diagram=top')
  })

  it('builds the search alone, the same way', () => {
    expect(searchFor('?foo=1', 's1', 'top')).toBe('?foo=1&system=s1&diagram=top')
    expect(searchFor('', 's1', 'top')).toBe('?system=s1&diagram=top')
    // A name already in the search stays where it stood, with the value asked for now.
    expect(searchFor('?system=s9&diagram=x&keep=yes', 's1', 'top')).toBe('?system=s1&diagram=top&keep=yes')
  })
})

it('validates lenses and keeps legacy overview destinations', () => {
  expect(lensOf('settings')).toBeUndefined()
  expect(lensOf(['about'])).toBeUndefined()
  expect(overviewForLens('review')).toBe('review')
  expect(overviewForLens('ownership', 'about')).toBe('ownership')
  expect(overviewForLens('home', 'questions')).toBe('review')
  expect(lensForTab('flows')).toBe('flows')
  expect(overviewForLens('home', lensForTab('journeys'))).toBe('journeys')
  expect(overviewForLens('review', 'changes')).toBe('changes')
  expect(searchFor('?lens=invalid', 's1', 'd1')).toBe('?system=s1&diagram=d1')
  expect(searchFor('', 's1', 'd1', undefined, 'questions')).toBe('?system=s1&diagram=d1&lens=questions')
})
