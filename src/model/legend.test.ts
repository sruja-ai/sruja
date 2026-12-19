import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { legendOf } from './legend.ts'

const packs = [core, healthcare]

describe('the legend of a diagram', () => {
  it('is empty for a diagram with nothing in it', () => {
    expect(legendOf(model(), packs)).toEqual({ blocks: [], waits: false, sends: false, unspecified: false, groups: [], opens: false })
  })

  it('lists each kind of block once, in the order the blocks first come', () => {
    const drawn = model([node('svc', 'service'), node('db', 'database'), node('api', 'service')], [])

    expect(legendOf(drawn, packs).blocks).toEqual([
      { type: 'service', label: 'Service', colour: '#4F6BED', icon: 'service' },
      { type: 'database', label: 'Database', colour: '#0E9F8A', icon: 'database' },
    ])
  })

  it('says nothing of the colour of a type no active pack defines', () => {
    expect(legendOf(model([node('x', 'mainframe')], []), packs).blocks).toEqual([expect.objectContaining({ type: 'mainframe', label: 'Mainframe' })])
    expect(legendOf(model([node('x', 'mainframe')], []), packs).blocks[0]).not.toHaveProperty('colour')
  })

  it('names a block of a pack by what that pack calls it', () => {
    expect(legendOf(model([node('r', 'patientRecordStore')], []), packs).blocks[0]).toMatchObject({ type: 'patientRecordStore', label: 'Patient record store' })
  })

  it('says which kinds of line are in the diagram, and not the ones that are not', () => {
    expect(legendOf(model([node('a', 'service'), node('b', 'database')], [edge('a', 'b')]), packs)).toMatchObject({ waits: true, sends: false })
    expect(legendOf(model([node('a', 'service'), node('b', 'queue')], [edge('a', 'b', { call: 'async' })]), packs)).toMatchObject({ waits: false, sends: true })
    expect(legendOf(model([node('a', 'service'), node('b', 'queue'), node('c', 'database')], [edge('a', 'b', { call: 'async' }), edge('a', 'c')]), packs)).toMatchObject({ waits: true, sends: true })
    expect(legendOf(model([], [edge('a', 'b', { interaction: 'unspecified' })]), packs)).toMatchObject({ waits: false, sends: false, unspecified: true })
    // A stream goes on while the connection is open, so it is drawn with the lines that do not wait.
    expect(legendOf(model([node('a', 'service'), node('b', 'client')], [edge('a', 'b', { interaction: 'stream' })]), packs)).toMatchObject({ waits: false, sends: true })
    // A dependency is drawn with them: nothing waits along it.
    expect(legendOf(model([node('a', 'service'), node('b', 'service')], [edge('a', 'b', { interaction: 'depends' })]), packs)).toMatchObject({ waits: false, sends: true })
  })

  it('names the kinds of group that are in the diagram, in their own order, and not a block as a group', () => {
    const zone = { ...node('z', 'group'), props: { kind: 'zone' } }
    const team = { ...node('t', 'group'), props: { kind: 'team' } }
    const region = { ...node('r', 'group'), props: { kind: 'region' } }

    expect(legendOf(model([team, node('svc', 'service'), zone], []), packs).groups).toEqual(['zone', 'team'])
    // A region is the outermost kind, so it is named first.
    expect(legendOf(model([zone, team, region], []), packs).groups).toEqual(['region', 'zone', 'team'])
    expect(legendOf(model([], []), packs).groups).toEqual([])
  })

  it('says whether anything opens another diagram', () => {
    expect(legendOf(model([{ ...node('svc', 'service'), opens: 'd2' }], []), packs).opens).toBe(true)
    expect(legendOf(model([node('svc', 'service')], []), packs).opens).toBe(false)
  })
})
