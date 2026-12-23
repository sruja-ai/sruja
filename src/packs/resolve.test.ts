import { describe, expect, it } from 'vitest'
import { core } from './core/manifest.ts'
import type { PackManifest } from './types.ts'
import { appliesToBlock, examplesOf, groupPalette, offeredLayers, paletteEntry, startersOf, suggestionsFor } from './resolve.ts'
import { node } from '../testing/fixtures.ts'

describe('groupPalette', () => {
  it('groups the blocks of the active packs by category, in the order each category first appears', () => {
    const groups = groupPalette([core]).map(([category, entries]) => [category, entries.map((entry) => entry.type)])

    expect(groups).toEqual([
      ['Compute', ['service', 'job']],
      ['Data', ['database', 'searchIndex', 'fileStore', 'cache', 'cdn']],
      ['Messaging', ['queue', 'eventLog']],
      ['Traffic', ['loadBalancer', 'apiGateway']],
      ['People', ['user']],
      ['Systems', ['softwareSystem']],
      ['Clients', ['client']],
      ['External', ['externalSystem', 'identityProvider']],
      ['Containers', ['group']],
      ['Annotations', ['unclassified', 'note']],
    ])
  })

  it('puts the blocks of a later pack into the group they belong to', () => {
    const extra: PackManifest = {
      ...core,
      id: 'extra',
      palette: [
        { ...core.palette.find((entry) => entry.type === 'database')!, type: 'archive', label: 'Archive', category: 'Data' },
        { ...core.palette.find((entry) => entry.type === 'service')!, type: 'cruncher', label: 'Cruncher', category: 'Compute' },
      ],
      rules: [],
    }

    expect(groupPalette([core, extra]).map(([category, entries]) => [category, entries.map((entry) => entry.type)])).toEqual([
      ['Compute', ['service', 'job', 'cruncher']],
      ['Data', ['database', 'searchIndex', 'fileStore', 'cache', 'cdn', 'archive']],
      ['Messaging', ['queue', 'eventLog']],
      ['Traffic', ['loadBalancer', 'apiGateway']],
      ['People', ['user']],
      ['Systems', ['softwareSystem']],
      ['Clients', ['client']],
      ['External', ['externalSystem', 'identityProvider']],
      ['Containers', ['group']],
      ['Annotations', ['unclassified', 'note']],
    ])
  })
})

describe('appliesToBlock', () => {
  it('"node" names every block that is not a group, and "group" names every group', () => {
    const zone = node('zone', 'group', { kind: 'zone' })

    expect(appliesToBlock([core], ['node'], zone)).toBe(false)
    expect(appliesToBlock([core], ['group'], zone)).toBe(true)
    expect(appliesToBlock([core], ['node', 'group'], zone)).toBe(true)
    expect(appliesToBlock([core], ['group'], node('svc', 'service'))).toBe(false)
  })

  it('a type and a tag name the blocks that are of that kind', () => {
    expect(appliesToBlock([core], ['service'], node('lb', 'loadBalancer'))).toBe(false)
    expect(appliesToBlock([core], ['#compute'], node('lb', 'loadBalancer'))).toBe(true)
  })
})

describe('paletteEntry', () => {
  it('finds a block type across packs, with a later pack winning', () => {
    const override: PackManifest = {
      ...core,
      id: 'override',
      palette: [{ ...core.palette[0]!, label: 'Overridden service' }],
      rules: [],
    }

    expect(paletteEntry([core], 'service')?.label).toBe('Service')
    expect(paletteEntry([core, override], 'service')?.label).toBe('Overridden service')
    expect(paletteEntry([core], 'mainframe')).toBeUndefined()
  })
})

/* A pack whose lake store is a kind of database that also stores files, with a crawler to feed it. */
const lake: PackManifest = {
  ...core,
  id: 'lake',
  palette: [
    { type: 'lakeStore', label: 'Lake store', colour: '#112233', category: 'Data', extends: 'database', tags: ['stores-files'], defaults: {}, props: [] },
    { type: 'crawler', label: 'Crawler', colour: '#112233', category: 'Ingest', defaults: {}, props: [] },
  ],
  rules: [],
  suggestions: [
    { from: '#stores-files', to: 'crawler', reason: 'Files arrive from somewhere.' },
    { from: 'lakeStore', to: 'crawler', weight: 3, reason: 'A lake store is fed by a crawler.' },
    { from: 'service', to: 'database', weight: 2, reason: 'Services keep their data somewhere.' },
    { from: 'database', to: 'ghost', reason: 'A block no pack can add.' },
  ],
}

describe('suggestionsFor', () => {
  it('says what comes after a block, the likeliest first, with every reason on hover', () => {
    // The core pack says what comes after a service too, so its reason is added to the lake's and its weight with it.
    expect(suggestionsFor([core, lake], 'service')[0]).toEqual({ type: 'database', weight: 5, reasons: ['A service keeps its data in a database.', 'Services keep their data somewhere.'] })

    // The lake store gets what a database gets, what stores files gets, and its own.
    expect(suggestionsFor([core, lake], 'lakeStore')).toEqual([
      { type: 'crawler', weight: 4, reasons: ['Files arrive from somewhere.', 'A lake store is fed by a crawler.'] },
    ])
  })

  it('keeps the order of the pack when two suggestions are equally likely, and gives each reason once', () => {
    const even: PackManifest = {
      ...core,
      suggestions: [
        { from: 'database', to: 'cache', reason: 'Reads are usually repeated.' },
        { from: 'database', to: 'queue', reason: 'Changes go on.' },
        { from: 'database', to: 'cache', reason: 'Reads are usually repeated.' },
      ],
    }

    expect(suggestionsFor([core, even], 'database')).toEqual([
      { type: 'cache', weight: 2, reasons: ['Reads are usually repeated.'] },
      { type: 'queue', weight: 1, reasons: ['Changes go on.'] },
    ])
  })

  it('suggests nothing that no active pack can add, and nothing for a block it does not know', () => {
    expect(suggestionsFor([core, lake], 'database')).toEqual([])
    expect(suggestionsFor([core], 'lakeStore')).toEqual([])
    expect(suggestionsFor([core, lake], 'mainframe')).toEqual([])
  })
})

describe('the other help a pack offers', () => {
  const help: PackManifest = { ...core, layers: [{ id: 'raw', name: 'Raw', order: 0, orientation: 'column' }], starters: [], examples: [] }

  it('comes with the pack it is from, in the order of the packs', () => {
    expect(offeredLayers([core, lake, help])).toEqual([{ id: 'raw', name: 'Raw', order: 0, orientation: 'column', packId: 'core' }])
    expect(startersOf([core, lake])).toEqual([])
    expect(examplesOf([core, lake])).toEqual([])
  })
})

describe('a block the drawing defines, in the suggestions', () => {
  it('is offered wherever the block it extends is offered', () => {
    const own: PackManifest = {
      ...core,
      id: 'custom',
      palette: [{ type: 'paymentService', label: 'Payment service', colour: '#4F6BED', category: 'Payments', extends: 'service' }],
    }

    const after = suggestionsFor([core, own], 'client').map((next) => next.type)

    // Everything offered for a service is offered for the payment service beside it.
    expect(after).toContain('paymentService')
    expect(after.indexOf('paymentService')).toBe(after.indexOf('service') + 1)
  })
})
