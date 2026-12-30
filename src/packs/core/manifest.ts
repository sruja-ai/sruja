import { INTERACTIONS, PROTOCOLS } from '../../model/connections.ts'
import type { PackManifest, PropField } from '../types.ts'
import { GENERAL_KIND } from '../generalKind.ts'
import { cacheNoExpiry } from './rules/cacheNoExpiry.ts'
import { cacheOneInstance } from './rules/cacheOneInstance.ts'
import { callLoop } from './rules/callLoop.ts'
import { clientReachesStore } from './rules/clientReachesStore.ts'
import { decisionDatabaseAccess } from './rules/decisionDatabaseAccess.ts'
import { dbNoBackup } from './rules/dbNoBackup.ts'
import { dbNoCache } from './rules/dbNoCache.ts'
import { regionDataLost } from './rules/regionDataLost.ts'
import { dbNoReplica } from './rules/dbNoReplica.ts'
import { dualWrite } from './rules/dualWrite.ts'
import { fileStoreOneCopy } from './rules/fileStoreOneCopy.ts'
import { jobNotRestartable } from './rules/jobNotRestartable.ts'
import { jobUnwatched } from './rules/jobUnwatched.ts'
import { loadBalancerOneInstance } from './rules/loadBalancerOneInstance.ts'
import { noTimeout } from './rules/noTimeout.ts'
import { noOwner } from './rules/noOwner.ts'
import { noRunbook } from './rules/noRunbook.ts'
import { noDashboard } from './rules/noDashboard.ts'
import { accessUnsaid } from './rules/accessUnsaid.ts'
import { availabilityOnOneCopy } from './rules/availabilityOnOneCopy.ts'
import { dataSizeFollowsRate } from './rules/dataSizeFollowsRate.ts'
import { internalReachedFromOutside } from './rules/internalReachedFromOutside.ts'
import { latencyBudgetChain } from './rules/latencyBudgetChain.ts'
import { multiTenantShared } from './rules/multiTenantShared.ts'
import { openStore } from './rules/openStore.ts'
import { rateOnOneInstance } from './rules/rateOnOneInstance.ts'
import { tenancyUnsaidWhereShared } from './rules/tenancyUnsaidWhereShared.ts'
import { regionStandby } from './rules/regionStandby.ts'
import { retryAmplification } from './rules/retryAmplification.ts'
import { sharedDatabase } from './rules/sharedDatabase.ts'
import { streamStalls } from './rules/streamStalls.ts'
import { queueNoDeadLetter } from './rules/queueNoDeadLetter.ts'
import { queueSingleConsumer } from './rules/queueSingleConsumer.ts'
import { retryNotIdempotent } from './rules/retryNotIdempotent.ts'
import { retryWithoutBreaker } from './rules/retryWithoutBreaker.ts'
import { singleInstanceService } from './rules/singleInstanceService.ts'
import { statefulService } from './rules/statefulService.ts'
import { timeoutBudget } from './rules/timeoutBudget.ts'
import { unconfirmedEvidence } from './rules/unconfirmedEvidence.ts'

/**
 * The built-in pack: ten blocks for a cloud backend system, the group that holds them, the note
 * that stands beside them, and the rules that ask the questions a design review should raise. It
 * is always on.
 */
/**
 * The numbers a block is sized with (spec 14), each empty until it is given, and nothing stored while it is not. They sit
 * in the inspector under Numbers, after the block's own fields. The canvas is unchanged: no number is written on a block.
 */
const RATE: PropField = { key: 'requestsPerSecond', label: 'Requests per second', type: 'number', min: 0, step: 100, nullable: true, section: 'Numbers', hint: 'What reaches this block at the peak it is sized for. Empty until a number is known.' }
const SIZE: PropField = { key: 'dataSizeGb', label: 'Data size (GB)', type: 'number', min: 0, step: 10, nullable: true, section: 'Numbers', hint: 'How much it holds, in gigabytes, once it has grown.' }
const AVAILABILITY: PropField = { key: 'availabilityTarget', label: 'Availability target (%)', type: 'number', min: 0, max: 100, step: 0.001, nullable: true, section: 'Numbers', hint: 'How much of the time it is up over a year, to three decimals: 99.9.' }
/** What a block requires of whoever reaches it. Empty until it is decided, like the numbers. */
const ACCESS: PropField = { key: 'access', label: 'Who may call it', type: 'enum', options: [{ value: '', label: 'Not said' }, { value: 'open', label: 'Anyone' }, { value: 'account', label: 'A signed-in account' }, { value: 'internal', label: 'The system only' }], hint: 'What this block asks of whoever reaches it: anyone, a signed-in account, or only parts of this system. Empty until you have decided.' }
/** Whether the data in a store is held apart per tenant. Empty until it is decided. */
const TENANCY: PropField = { key: 'tenancy', label: 'Tenancy', type: 'enum', options: [{ value: '', label: 'Not said' }, { value: 'single-tenant', label: 'One tenant' }, { value: 'multi-tenant', label: 'Many tenants' }], hint: 'Whether the data here is kept apart per customer, or held together. Empty until you have decided.' }

/** Core has every part a pack can have, so code that is about core can use them without checking. */
export const core: PackManifest & Required<Pick<PackManifest, 'palette' | 'edges' | 'rules'>> = {
  id: 'core',
  name: 'Core cloud backend',
  version: '1.0.0',
  author: 'Sruja',
  description: 'User, client app, service, job, database, file store, cache, queue, load balancer, external system and a note, with rules about timeouts, single points of failure, replicas, backups, caches, queues, jobs and retries.',
  licence: 'MIT',
  palette: [
    {
      type: 'service',
      label: 'Service',
      description: 'A process you run that answers requests, or works through what a queue holds.',
      icon: 'service',
      colour: '#4F6BED',
      category: 'Compute',
      tags: ['compute'],
      defaults: { instances: 1, stateless: true, autoscaling: false },
      props: [
        { key: 'instances', label: 'Instances', type: 'number', min: 1, step: 1, hint: 'How many copies run at the same time.' },
        { key: 'stateless', label: 'Stateless', type: 'boolean', hint: 'No session or local data that a restart would lose.' },
        { key: 'autoscaling', label: 'Autoscaling', type: 'boolean', hint: 'Adds and removes copies with demand.' },
        RATE,
        AVAILABILITY,
        ACCESS,
      ],
    },
    {
      type: 'database',
      label: 'Database',
      description: 'A store that keeps the data your system is responsible for.',
      icon: 'database',
      colour: '#0E9F8A',
      category: 'Data',
      tags: ['stores-data'],
      defaults: { replicas: 1, backups: false, stateful: true },
      props: [
        { key: 'replicas', label: 'Replicas', type: 'number', min: 1, step: 1, hint: 'Copies of the data, including the primary.' },
        { key: 'backups', label: 'Backups', type: 'boolean', hint: 'Restorable backups are taken on a schedule.' },
        // Read the other way round from a file store's "Can be made again", because its default is the usual case for a database.
        { key: 'stateful', label: 'Cannot be made again', type: 'boolean', hint: 'Its data would be lost with it. Untick it for a store built from other data that can be built again: an index, scores, live traffic.' },
        SIZE,
        AVAILABILITY,
        ACCESS,
        TENANCY,
      ],
    },
    {
      type: 'searchIndex',
      label: 'Search index',
      extends: 'database',
      description: 'A store built to be looked through: it is made from other data, and made again when it is lost.',
      icon: 'database',
      colour: '#0E9F8A',
      category: 'Data',
      tags: ['stores-data'],
      defaults: { replicas: 1, backups: false, stateful: false },
    },
    {
      type: 'fileStore',
      label: 'File store',
      description: 'Keeps files, not rows: videos, pictures, backups, the files a job hands over. Object storage or a shared disk.',
      icon: 'fileStore',
      colour: '#8B5E34',
      category: 'Data',
      tags: ['stores-data', 'stores-files'],
      defaults: { copies: 1, rebuildable: false },
      props: [
        { key: 'copies', label: 'Copies', type: 'number', min: 1, step: 1, hint: 'How many copies of each file are kept, and in how many places.' },
        { key: 'rebuildable', label: 'Can be made again', type: 'boolean', hint: 'Made from other data, and made again if lost: a video from its original, a report from a database.' },
        SIZE,
        AVAILABILITY,
        ACCESS,
        TENANCY,
      ],
    },
    {
      type: 'cache',
      label: 'Cache',
      description: 'A small, fast store for data that can be fetched again if it is lost.',
      icon: 'cache',
      colour: '#E08A00',
      category: 'Data',
      tags: ['stores-data', 'short-lived'],
      defaults: { instances: 1, ttlSeconds: null },
      props: [
        { key: 'instances', label: 'Instances', type: 'number', min: 1, step: 1, hint: 'How many copies run at the same time.' },
        { key: 'ttlSeconds', label: 'Time to live (seconds)', type: 'number', min: 1, step: 1, nullable: true, hint: 'How long an entry stays before it expires. Empty means no expiry.' },
        SIZE,
        AVAILABILITY,
        ACCESS,
        TENANCY,
      ],
    },
    {
      type: 'cdn',
      label: 'CDN',
      extends: 'cache',
      description: 'Copies of the same files or pages, kept in many places at once, close to who asks for them.',
      icon: 'cdn',
      colour: '#0E9F8A',
      category: 'Data',
      tags: ['stores-data'],
      defaults: { ttl: null },
    },
    {
      type: 'queue',
      label: 'Queue',
      description: 'A buffer of messages between a producer and a consumer that work at different speeds.',
      icon: 'queue',
      colour: '#7A5AF8',
      category: 'Messaging',
      tags: ['short-lived'],
      defaults: { consumers: 1, deadLetter: false },
      props: [
        { key: 'consumers', label: 'Consumers', type: 'number', min: 1, step: 1, hint: 'How many workers take messages off the queue.' },
        { key: 'deadLetter', label: 'Dead-letter queue', type: 'boolean', hint: 'Messages that keep failing are moved aside instead of retried forever.' },
        SIZE,
        AVAILABILITY,
        ACCESS,
      ],
    },
    {
      type: 'eventLog',
      label: 'Event log',
      extends: 'queue',
      description: 'What happened, kept in order and kept for long: readers take from it at their own pace, and a slow one holds nobody up.',
      icon: 'eventLog',
      colour: '#7A5AF8',
      category: 'Messaging',
      defaults: { partitions: 3, retentionDays: 7, consumerGroups: 1 },
      props: [
        { key: 'partitions', label: 'Partitions', type: 'number', min: 1, step: 1, hint: 'How many the log is split into, so readers can work side by side.' },
        { key: 'retentionDays', label: 'Kept for (days)', type: 'number', min: 1, step: 1, hint: 'How long an event stays readable before it is dropped.' },
        { key: 'consumerGroups', label: 'Reader groups', type: 'number', min: 1, step: 1, hint: 'How many groups of readers follow the log, each at its own pace.' },
      ],
    },
    {
      type: 'loadBalancer',
      label: 'Load balancer',
      description: 'Spreads requests over several copies of a service.',
      icon: 'loadBalancer',
      colour: '#0E8BD6',
      category: 'Traffic',
      tags: ['compute'],
      defaults: { instances: 2 },
      props: [{ key: 'instances', label: 'Instances', type: 'number', min: 1, step: 1, hint: 'How many copies run at the same time.' }, RATE, AVAILABILITY],
    },
    {
      type: 'apiGateway',
      label: 'API gateway',
      extends: 'service',
      description: 'The one door into the services: it checks who the caller is, and hands each request to the service that answers it.',
      icon: 'apiGateway',
      colour: '#4F6BED',
      category: 'Traffic',
      tags: ['compute'],
      defaults: { instances: 2, stateless: true, autoscaling: false },
    },
    {
      type: 'user',
      label: 'User',
      description: 'A person who uses the system: a patient, a customer, a staff member.',
      icon: 'user',
      colour: '#2E9E5B',
      category: 'People',
      // Outside the system, like an external system, but not one: a person has no properties of its own to ask about.
      tags: ['outside'],
      defaults: {},
      props: [],
    },
    {
      // The system in the middle of a context diagram, drawn whole (spec 12): what it is made of is drawn in the diagrams its parts open.
      type: 'softwareSystem',
      label: 'Software system',
      description: 'The system being drawn, as one whole. What it is made of belongs in the diagrams that its parts open.',
      icon: 'softwareSystem',
      colour: '#3E8ED0',
      category: 'Systems',
      defaults: {},
      props: [],
    },
    {
      type: 'client',
      label: 'Client app',
      description: "A program on each user's own device: a page in a browser, a phone app, a desktop program, a device.",
      icon: 'client',
      colour: '#7A8B2D',
      category: 'Clients',
      // Outside the system, like a person: there is one copy on each device, run by the person who has it. So nothing is asked of it
      // as a service, and what it calls into the system is not asked about piling up behind it.
      tags: ['outside'],
      defaults: {},
      props: [],
    },
    {
      type: 'externalSystem',
      label: 'External system',
      description: 'A system run by another team or company, such as a payment provider.',
      icon: 'externalSystem',
      colour: '#D2557B',
      category: 'External',
      tags: ['outside'],
      defaults: { owned: false },
      props: [{ key: 'owned', label: 'Owned by us', type: 'boolean', hint: 'Another team or company runs this system.' }],
    },
    {
      type: 'identityProvider',
      label: 'Identity provider',
      extends: 'externalSystem',
      description: 'Says who someone is and what they may do. Often run by others.',
      icon: 'externalSystem',
      colour: '#D2557B',
      category: 'External',
    },
    {
      type: 'job',
      label: 'Job',
      description: 'Work that starts from a clock or a trigger and ends: a nightly run, a build, a training job.',
      icon: 'job',
      colour: '#A21CAF',
      category: 'Compute',
      defaults: { restartable: false, watched: false },
      props: [
        { key: 'restartable', label: 'Starts again', type: 'boolean', hint: 'A run that stops can be started again, and carries on from where it was or does nothing twice.' },
        { key: 'watched', label: 'Watched', type: 'boolean', hint: 'Someone is told when a run fails or does not start.' },
      ],
    },
    {
      type: 'group',
      label: 'Group',
      description: 'A box that holds other blocks and moves with them: a region, a zone, a cluster, a project, a network or a team.',
      icon: 'group',
      colour: '#64748B',
      category: 'Containers',
      // The kind is edited in the inspector, not checked here, so a kind from another pack still loads.
      defaults: { kind: 'generic' },
      props: [],
    },
    {
      type: GENERAL_KIND,
      label: 'General',
      icon: 'domainModel',
      colour: '#64748B',
      category: 'Custom blocks',
      baseOnly: true,
    },
    {
      type: 'unclassified',
      label: 'Unclassified',
      description: 'A block whose type has yet to be decided.',
      icon: 'group',
      colour: '#64748B',
      category: 'Annotations',
      defaults: {},
      props: [],
    },
    {
      type: 'note',
      label: 'Note',
      description: 'A few words beside the blocks: a question for the review, a decision, a caveat.',
      icon: 'note',
      colour: '#D4A72C',
      category: 'Annotations',
      // Nothing is asked about a note: it is not part of the system. Its words are its name.
      tags: [],
      defaults: {},
      props: [],
    },
  ],
  edges: {
    // Whether the caller waits, `call`, is still what a connection starts with, and is written beside what it does on every connection that says (in `model/connections.ts`), for a version that reads only it.
    defaults: { call: 'sync', timeoutMs: null, circuitBreaker: false },
    props: [
      {
        key: 'interaction',
        label: 'What it does',
        type: 'enum',
        options: INTERACTIONS.map(({ value, label }) => ({ value, label })),
        hint: 'Read as a sentence under Joins. A line that does not wait is drawn dashed.',
      },
      {
        key: 'protocol',
        label: 'Protocol',
        type: 'enum',
        options: [{ value: '', label: 'Not said' }, ...PROTOCOLS.map(({ value, label }) => ({ value, label }))],
        hint: 'How it is carried. Shown on the line unless a label says otherwise. For something else, write it in the label.',
      },
      // Empty is not a decision to wait for good: the question about hanging is gentle until a timeout is chosen, and firm at 0.
      { key: 'timeoutMs', label: 'Timeout (ms)', type: 'number', min: 0, step: 100, nullable: true, hint: 'How long the caller waits before giving up; on a stream, how long it may send nothing. Leave it empty until you have decided. 0 means no timeout at all.' },
      { key: 'latencyTargetMs', label: 'Latency target (ms)', type: 'number', min: 0, step: 50, nullable: true, section: 'Numbers', hint: 'What this call takes at the 99th percentile, everything it waits for included. Empty until you have decided.' },
      { key: 'retries', label: 'Retries', type: 'number', min: 0, step: 1, hint: 'Leave blank if unknown. Enter 0 if the caller never retries.' },
      { key: 'circuitBreaker', label: 'Circuit breaker', type: 'boolean', hint: 'Calls stop early when the dependency is failing.' },
      // Unset until it is said. Nothing is stored for a connection until someone says it is safe to repeat.
      { key: 'idempotent', label: 'Safe to repeat', type: 'boolean', hint: 'Arriving twice does the same as once: the one at the other end recognises a repeated request.' },
    ],
  },
  /*
   * One question for each thing a block or a connection can say that a review should hear about. Blocks come before lines:
   * what runs, what is kept, what passes between, and then what is asked of a connection itself.
   */
  rules: [
    noTimeout,
    streamStalls,
    singleInstanceService,
    loadBalancerOneInstance,
    statefulService,
    regionStandby,
    regionDataLost,
    dbNoReplica,
    dbNoBackup,
    fileStoreOneCopy,
    dbNoCache,
    sharedDatabase,
    dualWrite,
    cacheNoExpiry,
    cacheOneInstance,
    queueSingleConsumer,
    queueNoDeadLetter,
    rateOnOneInstance,
    latencyBudgetChain,
    availabilityOnOneCopy,
    accessUnsaid,
    internalReachedFromOutside,
    openStore,
    multiTenantShared,
    tenancyUnsaidWhereShared,
    dataSizeFollowsRate,
    jobNotRestartable,
    jobUnwatched,
    retryWithoutBreaker,
    retryNotIdempotent,
    clientReachesStore,
    decisionDatabaseAccess,
    callLoop,
    timeoutBudget,
    retryAmplification,
    unconfirmedEvidence,
    noOwner,
    noRunbook,
    noDashboard,
  ],
  /*
   * What usually comes after a block, from the person at the edge to the store at the end of a line. `interaction` is what the
   * new connection then does, so a line to a queue says it sends from the first moment. A reason is shown in the two lines
   * the blocks panel gives it, and nowhere else except on hover, so each is short enough to be read whole there.
   */
  suggestions: [
    { from: 'user', to: 'client', interaction: 'uses', weight: 3, reason: 'A person reaches the system through an app.' },
    { from: 'user', to: 'loadBalancer', weight: 2, reason: 'A person usually enters by the load balancer.' },
    { from: 'user', to: 'service', weight: 1, reason: 'A person can call a service directly.' },
    { from: 'client', to: 'loadBalancer', weight: 2, reason: 'An app usually enters by the load balancer.' },
    { from: 'client', to: 'service', weight: 1, reason: 'An app can call a service directly.' },
    { from: 'loadBalancer', to: 'service', weight: 1, reason: 'A load balancer spreads requests over copies.' },
    { from: 'service', to: 'database', weight: 3, reason: 'A service keeps its data in a database.' },
    { from: 'service', to: 'cache', interaction: 'reads', weight: 2, reason: 'A cache takes the reads off a database.' },
    { from: 'service', to: 'queue', interaction: 'sends', weight: 2, reason: 'A service hands work to a queue for later.' },
    { from: 'service', to: 'externalSystem', weight: 1, reason: 'A service often needs a system run by others.' },
    { from: 'queue', to: 'service', interaction: 'takes', weight: 2, reason: 'A service takes messages off a queue.' },
    { from: 'queue', to: 'job', interaction: 'takes', weight: 1, reason: 'A job takes messages off a queue too.' },
    { from: 'job', to: 'database', interaction: 'read-write', weight: 2, reason: 'A job reads what it needs, then writes.' },
    { from: 'job', to: 'fileStore', interaction: 'writes', weight: 1, reason: 'A job leaves what it makes in files.' },
    { from: 'job', to: 'queue', interaction: 'sends', weight: 1, reason: 'A job hands what it made to a queue.' },
    { from: 'client', to: 'apiGateway', weight: 3, reason: 'An app reaches the services through a gateway.' },
    { from: 'client', to: 'identityProvider', weight: 2, reason: 'Who the person is, is said once, not in every service.' },
    { from: 'apiGateway', to: 'service', weight: 2, reason: 'A gateway hands each request to the service that answers it.' },
    { from: 'apiGateway', to: 'identityProvider', weight: 2, reason: 'A gateway checks who the caller is before it hands the request on.' },
    { from: 'service', to: 'searchIndex', interaction: 'reads', weight: 2, reason: 'A service looks things up in a search index it built from its data.' },
    { from: 'service', to: 'eventLog', interaction: 'sends', weight: 2, reason: 'A service writes what happened to the log, for whoever reads it later.' },
    { from: 'eventLog', to: 'service', interaction: 'takes', weight: 2, reason: 'A service takes what happened off the log, at its own pace.' },
  ],
}
