import type { PackManifest } from '../types.ts'
import { azureExample } from './example.ts'
import { starters, suggestions } from './starters.ts'

/**
 * An ordinary system on Microsoft Azure, as building blocks: the services to draw one with, each
 * named as Microsoft's own documentation names it on the day it was checked, with the page beside
 * it. A block is a kind of a core block, so the rules ask of it what they ask of that block; core
 * asks the questions, and this pack adds none of its own yet. The names belong to their owners:
 * nothing here is made or endorsed by them, and no logo is drawn.
 */

/** One colour for each family, so a block's colour says what it does. */
const COLOUR = {
  compute: '#C2703E',
  storage: '#8B5E34',
  databases: '#0E9F8A',
  messaging: '#7C4DD4',
  networking: '#0E8BD6',
  identity: '#D2557B',
} as const

export const manifest: PackManifest = {
  id: 'azure',
  name: 'Azure',
  version: '0.1.0',
  author: 'Sruja',
  description: 'Microsoft Azure for an ordinary system: compute, storage, databases, messaging, networking and identity.',
  licence: 'MIT',
  requires: ['core'],
  notice:
    'Design prompts only. Azure, Virtual Machines, Container Apps, Functions, Blob Storage, Azure Files, SQL Database, PostgreSQL, Cosmos DB, Redis, Service Bus, Event Hubs, Queue Storage, Load Balancer, API Management, Front Door and Entra ID are trademarks of Microsoft, and these service names are not made or endorsed by them. Names and behaviours were checked against Microsoft\u2019s documentation on 14 December 2026; confirm them before you rely on them.',
  palette: [
    // ---------- Compute ----------
    {
      type: 'vm',
      label: 'Azure Virtual Machines',
      description: 'Virtual servers you launch and run, sized and counted by the one launching them.',
      icon: 'server',
      colour: COLOUR.compute,
      category: 'Compute',
      extends: 'service',
      docs: 'https://learn.microsoft.com/azure/virtual-machines/overview',
      // Nothing the documentation adds to what a service is: it starts as its core block does.
      defaults: {},
    },
    {
      type: 'containerApps',
      label: 'Azure Container Apps',
      description: 'Runs containers without servers or clusters of your own to look after.',
      icon: 'server',
      colour: COLOUR.compute,
      category: 'Compute',
      extends: 'service',
      docs: 'https://learn.microsoft.com/azure/container-apps/overview',
    },
    {
      type: 'functions',
      label: 'Azure Functions',
      description: 'Runs a piece of code when something happens, and charges for the time it takes.',
      icon: 'job',
      colour: COLOUR.compute,
      category: 'Compute',
      extends: 'job',
      docs: 'https://learn.microsoft.com/azure/azure-functions/functions-overview',
    },
    // ---------- Storage ----------
    {
      type: 'blob',
      label: 'Azure Blob Storage',
      description: 'Object storage for anything that is kept as a file: pictures, documents, the files a job hands over.',
      icon: 'cloudStorage',
      colour: COLOUR.storage,
      category: 'Storage',
      extends: 'fileStore',
      docs: 'https://learn.microsoft.com/azure/storage/blobs/storage-blobs-introduction',
      // Locally redundant storage keeps three copies of each file in one place, and is what a new account starts with.
      defaults: { copies: 3 },
    },
    {
      type: 'files',
      label: 'Azure Files',
      description: 'A shared file system many servers mount at once, over the usual ways of sharing files.',
      icon: 'fileStore',
      colour: COLOUR.storage,
      category: 'Storage',
      extends: 'fileStore',
      docs: 'https://learn.microsoft.com/azure/storage/files/storage-files-introduction',
    },
    // ---------- Databases ----------
    {
      type: 'sqlDb',
      label: 'Azure SQL Database',
      description: 'A managed SQL Server database, patched and backed up for you, sized by what you choose.',
      icon: 'database',
      colour: COLOUR.databases,
      category: 'Databases',
      extends: 'database',
      docs: 'https://learn.microsoft.com/azure/azure-sql/database/sql-database-paas-overview',
      // Automated backups are included, and kept for between one and seven days unless said otherwise.
      defaults: { backups: true },
    },
    {
      type: 'postgres',
      label: 'Azure Database for PostgreSQL',
      description: 'A managed PostgreSQL database, patched and backed up for you.',
      icon: 'database',
      colour: COLOUR.databases,
      category: 'Databases',
      extends: 'database',
      docs: 'https://learn.microsoft.com/azure/postgresql/flexible-server/overview',
      // Automated backups are on from the day the server is made, kept for between one and thirty-five days.
      defaults: { backups: true },
    },
    {
      type: 'cosmos',
      label: 'Azure Cosmos DB',
      description: 'A store of items by key at any scale, answered in milliseconds, spread over the places you choose.',
      icon: 'bigtable',
      colour: COLOUR.databases,
      category: 'Databases',
      extends: 'database',
      docs: 'https://learn.microsoft.com/azure/cosmos-db/introduction',
      // A backup is taken of its own accord every few hours, and kept.
      defaults: { backups: true },
    },
    {
      type: 'redis',
      label: 'Azure Cache for Redis',
      description: 'A managed cache in memory, for answers that are asked again and again.',
      icon: 'cache',
      colour: COLOUR.databases,
      category: 'Databases',
      extends: 'cache',
      docs: 'https://learn.microsoft.com/azure/azure-cache-for-redis/cache-overview',
    },
    // ---------- Messaging ----------
    {
      type: 'serviceBus',
      label: 'Azure Service Bus',
      description: 'Queues and topics between services that work at different speeds, with the ordering and the once-only delivery to ask for.',
      icon: 'queue',
      colour: COLOUR.messaging,
      category: 'Messaging',
      extends: 'queue',
      docs: 'https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview',
    },
    {
      type: 'eventHubs',
      label: 'Azure Event Hubs',
      description: 'A stream of events, kept for a while, that many readers follow at their own pace.',
      icon: 'datastream',
      colour: COLOUR.messaging,
      category: 'Messaging',
      extends: 'queue',
      docs: 'https://learn.microsoft.com/azure/event-hubs/event-hubs-about',
    },
    {
      type: 'storageQueues',
      label: 'Azure Queue Storage',
      description: 'A plain queue of messages a worker takes when it is ready, holding them until then.',
      icon: 'queue',
      colour: COLOUR.messaging,
      category: 'Messaging',
      extends: 'queue',
      docs: 'https://learn.microsoft.com/azure/storage/queues/storage-queues-introduction',
    },
    // ---------- Networking ----------
    {
      type: 'lb',
      label: 'Azure Load Balancer',
      description: 'Spreads what arrives over the servers behind it.',
      icon: 'loadBalancer',
      colour: COLOUR.networking,
      category: 'Networking',
      extends: 'loadBalancer',
      docs: 'https://learn.microsoft.com/azure/load-balancer/load-balancer-overview',
    },
    {
      type: 'apim',
      label: 'Azure API Management',
      description: 'A door for your API: it takes the calls, answers some itself, and sends the rest on to the service behind it.',
      icon: 'apiGateway',
      colour: COLOUR.networking,
      category: 'Networking',
      extends: 'loadBalancer',
      docs: 'https://learn.microsoft.com/azure/api-management/api-management-key-concepts',
    },
    {
      type: 'frontDoor',
      label: 'Azure Front Door',
      description: 'Copies of the same pages and files, kept in places close to whoever asks for them.',
      icon: 'cdn',
      colour: COLOUR.networking,
      category: 'Networking',
      extends: 'cdn',
      docs: 'https://learn.microsoft.com/azure/frontdoor/front-door-overview',
    },
    // ---------- Identity ----------
    {
      type: 'entra',
      label: 'Microsoft Entra ID',
      description: 'Says who someone is and what they may call, for this tenant and the apps in it.',
      icon: 'iam',
      colour: COLOUR.identity,
      category: 'Identity',
      extends: 'externalSystem',
      docs: 'https://learn.microsoft.com/entra/identity',
      // It is the tenant's own directory, not someone else's system.
      defaults: { owned: true },
    },
  ],
  suggestions,
  starters,
  examples: [azureExample],
  rules: [],
}
