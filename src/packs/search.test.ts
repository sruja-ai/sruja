import { describe, expect, it } from 'vitest'
import { core } from './core/manifest.ts'
import { manifest as healthcare } from './healthcareIndia/manifest.ts'
import { groupPalette, searchPalette } from './resolve.ts'

const packs = [core, healthcare]

describe('finding a block', () => {
  it('lists every block when nothing is typed', () => {
    // Five common blocks (spec 11) and the software system (spec 12) joined the twelve that were there, and the group and the note.
    expect(searchPalette(packs, '')).toHaveLength(21)
  })

  it('finds the note by what it is, so that it can be added by typing on the canvas', () => {
    expect(searchPalette(packs, 'note').map((entry) => entry.type)).toEqual(['note'])
  })

  it('finds a block by part of its name, in any casing', () => {
    expect(searchPalette(packs, 'DATAB').map((entry) => entry.type)).toEqual(['database', 'patientRecordStore'])
  })

  it('finds a block by what it is for, and needs every word somewhere', () => {
    expect(searchPalette(packs, 'messages').map((entry) => entry.type)).toEqual(['queue'])
    expect(searchPalette(packs, 'data patient').map((entry) => entry.type)).toEqual(['patientRecordStore'])
    expect(searchPalette(packs, 'data queue')).toEqual([])
    // A person who uses the system is found by who they are to it.
    expect(searchPalette(packs, 'customer').map((entry) => entry.type)).toEqual(['user'])
  })

  it('finds the group by the name of any kind it can be, since a person looks for what they want to draw', () => {
    for (const kind of ['region', 'zone', 'cluster', 'project', 'network', 'team']) expect(searchPalette([core], kind).map((entry) => entry.type), kind).toContain('group')
  })

  it('puts a block whose name begins with what was typed before ones that only hold it further in', () => {
    // Queue begins with q. Service, Load balancer and Note hold it in what they are for, in the palette's order;
    // the gateway's description says requests, which holds a q too.
    expect(searchPalette([core], 'q').map((entry) => entry.type)).toEqual(['queue', 'service', 'loadBalancer', 'apiGateway', 'note'])
    // A word of "Load balancer" begins with ba; "Database" only holds it; "File store" only in what it is for.
    expect(searchPalette([core], 'ba').map((entry) => entry.type)).toEqual(['loadBalancer', 'database', 'fileStore'])
  })
})

describe('the palette groups', () => {
  // After the categories, so that nothing above them changes after a block is added.
  it('puts the blocks used lately last, most recent first, and keeps them in their categories', () => {
    const groups = groupPalette(packs, ['queue', 'database'])

    expect(groups.at(-1)).toEqual(['Recently used', [expect.objectContaining({ type: 'queue' }), expect.objectContaining({ type: 'database' })]])
    expect(groups.slice(0, -1).map(([category]) => category)).toEqual(['Compute', 'Data', 'Messaging', 'Traffic', 'People', 'Systems', 'Clients', 'External', 'Containers', 'Annotations'])
  })

  it('leaves the group out when nothing was used lately, or when what was used is no longer in a pack', () => {
    const every = ['Compute', 'Data', 'Messaging', 'Traffic', 'People', 'Systems', 'Clients', 'External', 'Containers', 'Annotations']
    expect(groupPalette(packs, []).map(([category]) => category)).toEqual(every)
    expect(groupPalette(packs, ['gone-away']).map(([category]) => category)).toEqual(every)
  })
})
