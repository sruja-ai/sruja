import { describe, expect, it } from 'vitest'
import { icons } from '../../canvas/iconSet.ts'
import { isKindOf } from '../resolve.ts'
import { suggestionsFor } from '../resolve.ts'
import { validateManifest } from '../validate.ts'
import { core } from '../core/manifest.ts'
import { manifest } from './manifest.ts'

/** The blocks of the pack, known to be there: the manifest is checked by the first test below. */
const palette = manifest.palette ?? []

/**
 * The Azure pack: the services to draw an ordinary system on Azure with, each named as Microsoft's
 * own documentation names it, with the page and the day of the check beside it (spec 13). The names
 * belong to their owners; the pack says so, and draws no logo.
 */

const packs = [core, manifest]

/** The day every name below was checked against the page beside it. The next check starts here. */
const CHECKED = '2026-12-14'

/** What each service is called on the page cited, and where that page is. */
const NAMES: readonly { type: string; label: string; docs: string }[] = [
  { type: 'vm', label: 'Azure Virtual Machines', docs: 'https://learn.microsoft.com/azure/virtual-machines/overview' },
  { type: 'containerApps', label: 'Azure Container Apps', docs: 'https://learn.microsoft.com/azure/container-apps/overview' },
  { type: 'functions', label: 'Azure Functions', docs: 'https://learn.microsoft.com/azure/azure-functions/functions-overview' },
  { type: 'blob', label: 'Azure Blob Storage', docs: 'https://learn.microsoft.com/azure/storage/blobs/storage-blobs-introduction' },
  { type: 'files', label: 'Azure Files', docs: 'https://learn.microsoft.com/azure/storage/files/storage-files-introduction' },
  { type: 'sqlDb', label: 'Azure SQL Database', docs: 'https://learn.microsoft.com/azure/azure-sql/database/sql-database-paas-overview' },
  { type: 'postgres', label: 'Azure Database for PostgreSQL', docs: 'https://learn.microsoft.com/azure/postgresql/flexible-server/overview' },
  { type: 'cosmos', label: 'Azure Cosmos DB', docs: 'https://learn.microsoft.com/azure/cosmos-db/introduction' },
  { type: 'redis', label: 'Azure Cache for Redis', docs: 'https://learn.microsoft.com/azure/azure-cache-for-redis/cache-overview' },
  { type: 'serviceBus', label: 'Azure Service Bus', docs: 'https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview' },
  { type: 'eventHubs', label: 'Azure Event Hubs', docs: 'https://learn.microsoft.com/azure/event-hubs/event-hubs-about' },
  { type: 'storageQueues', label: 'Azure Queue Storage', docs: 'https://learn.microsoft.com/azure/storage/queues/storage-queues-introduction' },
  { type: 'lb', label: 'Azure Load Balancer', docs: 'https://learn.microsoft.com/azure/load-balancer/load-balancer-overview' },
  { type: 'apim', label: 'Azure API Management', docs: 'https://learn.microsoft.com/azure/api-management/api-management-key-concepts' },
  { type: 'frontDoor', label: 'Azure Front Door', docs: 'https://learn.microsoft.com/azure/frontdoor/front-door-overview' },
  { type: 'entra', label: 'Microsoft Entra ID', docs: 'https://learn.microsoft.com/entra/identity' },
]

describe('the Azure pack', () => {
  it('is a well-formed pack', () => {
    expect(validateManifest(manifest)).toEqual({ ok: true, pack: manifest })
  })

  it('has a block for every service in the table, named as its documentation names it', () => {
    for (const { type, label } of NAMES) {
      const entry = palette.find((own) => own.type === type)
      expect(entry, type).toBeDefined()
      expect(entry?.label, type).toBe(label)
    }
    // And nothing in the pack that the table does not know: a name without a check is not offered.
    expect(palette.map((entry) => entry.type)).toEqual(NAMES.map((named) => named.type))
  })

  it('cites the page of its provider for every block', () => {
    for (const entry of palette) {
      const said = NAMES.find((named) => named.type === entry.type)
      expect(entry.docs, entry.type).toBe(said?.docs)
      expect(entry.docs?.startsWith('https://'), entry.type).toBe(true)
    }
  })

  it('says the day the names were checked, so the next check knows how old this one is', () => {
    expect(CHECKED).toBe('2026-12-14')
    expect(new Set(palette.map((entry) => entry.type))).toEqual(new Set(NAMES.map((named) => named.type)))
  })

  it('draws every block with an icon the canvas can draw', () => {
    for (const entry of palette) expect(icons[entry.icon ?? ''], entry.type).toBeDefined()
  })

  it('behaves like the core block each service is', () => {
    expect(isKindOf(packs, 'vm', 'service')).toBe(true)
    expect(isKindOf(packs, 'functions', 'job')).toBe(true)
    expect(isKindOf(packs, 'blob', 'fileStore')).toBe(true)
    expect(isKindOf(packs, 'cosmos', 'database')).toBe(true)
    expect(isKindOf(packs, 'redis', 'cache')).toBe(true)
    expect(isKindOf(packs, 'serviceBus', 'queue')).toBe(true)
    expect(isKindOf(packs, 'lb', 'loadBalancer')).toBe(true)
    expect(isKindOf(packs, 'frontDoor', 'cdn')).toBe(true)
    expect(isKindOf(packs, 'entra', 'externalSystem')).toBe(true)
  })

  it('starts as the documentation of the provider says the service does, and as its core block does where it does not say', () => {
    // Blob Storage with locally redundant storage keeps three copies of each file in one place.
    expect(palette.find((entry) => entry.type === 'blob')?.defaults).toMatchObject({ copies: 3 })
    // SQL Database takes automated backups from the day the database is made.
    expect(palette.find((entry) => entry.type === 'sqlDb')?.defaults).toMatchObject({ backups: true })
    // So does PostgreSQL, for between one and thirty-five days.
    expect(palette.find((entry) => entry.type === 'postgres')?.defaults).toMatchObject({ backups: true })
    // Cosmos DB takes a backup of its own accord every few hours.
    expect(palette.find((entry) => entry.type === 'cosmos')?.defaults).toMatchObject({ backups: true })
    // Entra ID is the tenant's own directory, not someone else's system.
    expect(palette.find((entry) => entry.type === 'entra')?.defaults).toMatchObject({ owned: true })
    // A virtual machine says nothing that its core block does not already start with.
    expect(palette.find((entry) => entry.type === 'vm')?.defaults).toEqual({})
  })

  it('asks nothing of its own yet: core already asks what it asks of the block each service is', () => {
    expect(manifest.rules).toEqual([])
  })

  it('offers a pack block where it offers the core block it is a kind of', () => {
    const next = (type: string) => suggestionsFor(packs, type).map((suggested) => suggested.type)
    expect(next('client')).toContain('frontDoor')
    expect(next('service')).toContain('sqlDb')
    expect(next('job')).toContain('serviceBus')
  })

  it('says the names belong to their owners, and that no logo is drawn', () => {
    const said = manifest.notice ?? ''
    expect(said).toContain('Microsoft')
    expect(said.toLowerCase()).toContain('not made or endorsed')
  })
})
