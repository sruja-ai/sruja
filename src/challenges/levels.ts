import { emptyModel, nextId } from '../model/defaults.ts'
import type { Model, Props } from '../model/types.ts'
import { place } from '../io/example.ts'
import { core } from '../packs/core/manifest.ts'
import type { Challenge } from './types.ts'

/** Adds a connection and gives it all of its properties, so nothing is left to a default. */
function link(model: Model, from: string, to: string, props: Props): Model {
  const id = nextId(model, 'e')
  return { ...model, edges: [...model.edges, { id, from, to, props: { call: 'sync', interaction: 'call', timeoutMs: null, retries: 0, circuitBreaker: false, ...props } }] }
}

const oneOfEverything: Challenge = {
  id: 'one-of-everything',
  name: 'One of everything',
  brief: 'Launch is on Friday and the shop runs as one copy. The load balancer, the API and its way to the database were each left as they came. Nothing has said how long a call may wait.',
  learn: ['redundancy', 'timeouts'],
  goals: [
    { kind: 'quiet', label: 'The load balancer runs as more than one copy', ruleId: 'core-load-balancer-one-instance' },
    { kind: 'quiet', label: 'The Shop API runs as more than one copy', ruleId: 'core-single-instance-service' },
    { kind: 'quiet', label: 'Every call has a timeout', ruleId: 'core-no-timeout' },
    { kind: 'hasConnection', label: 'The load balancer still hands requests to the Shop API', from: 'loadBalancer', to: 'service' },
    { kind: 'hasConnection', label: 'The Shop API still saves to the Shop DB', from: 'service', to: 'database' },
  ],
  hints: [
    'How many copies a block runs as is on its properties.',
    'A timeout is set on the connection, not on the blocks at either end.',
    'A second copy of a service needs it to keep no state of its own.',
  ],
  debrief:
    'A second copy of each piece means a deploy, a crash or a lost node takes out half the capacity instead of all of it. It costs money, and the service has to keep no state of its own. A timeout on the save bounds how long a hung database holds up an order; what to answer the customer when it trips is still yours to decide.',
  start: () => {
    let model = emptyModel()
    let shopApi: string
    let shopDb: string
    ;[model] = place(model, 'loadBalancer', 'Load balancer', { instances: 1 }, { x: 40, y: 180 }, [core])
    ;[model, shopApi] = place(model, 'service', 'Shop API', { instances: 1 }, { x: 320, y: 180 }, [core])
    // Backups are taken, so the database asks only about the one copy: a design settles one thing at a time.
    ;[model, shopDb] = place(model, 'database', 'Shop DB', { replicas: 2, backups: true }, { x: 600, y: 180 }, [core])
    model = link(model, 'lb1', shopApi, { interaction: 'call' })
    model = link(model, shopApi, shopDb, { interaction: 'read-write', timeoutMs: null })
    return { ...model, challenge: 'one-of-everything' }
  },
}

const tenTimesTheReads: Challenge = {
  id: 'ten-times-the-reads',
  name: 'Ten times the reads',
  brief: 'The catalogue is read ten times as often as it is written. A cache sits beside the API, but the reads still go straight through to the database. The cache never expires and runs as one copy.',
  learn: ['caching', 'expiry'],
  goals: [
    { kind: 'quiet', label: 'The reads come from the cache, not straight from the database', ruleId: 'core-db-no-cache' },
    { kind: 'quiet', label: 'The cache expires what it holds', ruleId: 'core-cache-no-expiry' },
    { kind: 'quiet', label: 'The cache runs as more than one copy', ruleId: 'core-cache-one-instance' },
    { kind: 'hasBlock', label: 'There is a cache', type: 'cache' },
    { kind: 'hasConnection', label: 'The Catalogue API reads the cache', from: 'service', to: 'cache' },
    { kind: 'hasConnection', label: 'The Catalogue API still writes to the Products DB', from: 'service', to: 'database' },
  ],
  hints: [
    'The database connection says what it does, and a write is not a read.',
    'How long an entry lives is on the cache, in seconds.',
    'One copy of a cache loses every entry at once when it restarts.',
  ],
  debrief:
    'A cache takes the reads off the database, which scales far less cheaply. Entries that expire bound how long a change goes unseen, and a second copy means a restart empties only part of the cache. It costs memory, and what is read through it can be a little behind.',
  start: () => {
    let model = emptyModel()
    let catalogue: string
    let products: string
    let cache: string
    ;[model, catalogue] = place(model, 'service', 'Catalogue API', { instances: 2 }, { x: 320, y: 180 }, [core])
    ;[model, products] = place(model, 'database', 'Products DB', { replicas: 2, backups: true }, { x: 600, y: 40 }, [core])
    // The cache is there to take the reads, but nothing yet says that it does.
    ;[model, cache] = place(model, 'cache', 'Catalogue cache', { instances: 1, ttlSeconds: null }, { x: 600, y: 320 }, [core])
    model = link(model, catalogue, products, { interaction: 'read-write', timeoutMs: 300 })
    model = link(model, catalogue, cache, { interaction: 'reads', timeoutMs: 100 })
    return { ...model, challenge: 'ten-times-the-reads' }
  },
}

const chargedTwice: Challenge = {
  id: 'charged-twice',
  name: 'Charged twice',
  brief: 'The checkout calls the payment provider and retries when no answer comes back. The provider takes a payment once per request, so a retry is another request. Nothing stops the retries when the provider is struggling.',
  learn: ['idempotency', 'circuit breakers'],
  goals: [
    { kind: 'quiet', label: 'The call to the payment provider has a timeout', ruleId: 'core-no-timeout' },
    { kind: 'quiet', label: 'A payment is never taken twice', ruleId: 'core-retry-not-idempotent' },
    { kind: 'quiet', label: 'The retries stop when the provider struggles', ruleId: 'core-retry-without-breaker' },
    {
      kind: 'hasConnection',
      label: 'The call to the payment provider still retries',
      from: 'service',
      to: 'externalSystem',
      when: { prop: 'retries', gte: 1 },
    },
  ],
  hints: [
    'A timeout of 0 says there is none on purpose. Choose how long the checkout may wait.',
    'Safe to repeat is said on the connection: the provider recognises a request it has seen already.',
    'A circuit breaker on the connection stops the retries while the provider is down.',
  ],
  debrief:
    'A key the provider remembers makes a retry harmless: the second request changes nothing. A circuit breaker stops the retries piling onto a provider that is already slow. They cost an agreement with the provider and a little bookkeeping, and they keep a slow afternoon over there from becoming an outage here.',
  start: () => {
    let model = emptyModel()
    let checkout: string
    let provider: string
    ;[model, checkout] = place(model, 'service', 'Checkout', { instances: 2 }, { x: 320, y: 180 }, [core])
    ;[model, provider] = place(model, 'externalSystem', 'Payment provider', {}, { x: 600, y: 180 }, [core])
    model = link(model, checkout, provider, {
      call: 'sync',
      interaction: 'call',
      timeoutMs: 0,
      retries: 3,
      idempotent: false,
      circuitBreaker: false,
    })
    return { ...model, challenge: 'charged-twice' }
  },
}

const theQueueThatStops: Challenge = {
  id: 'the-queue-that-stops',
  name: 'The queue that stops',
  brief: 'Orders are placed on a queue, and one email worker takes them. A message that cannot be processed is delivered again and again. While the worker is down, nothing moves.',
  learn: ['dead-letter queues', 'consumers'],
  goals: [
    { kind: 'quiet', label: 'Messages that cannot be processed are moved aside', ruleId: 'core-queue-no-dead-letter' },
    { kind: 'quiet', label: 'The queue is taken from by more than one worker', ruleId: 'core-queue-single-consumer' },
    {
      kind: 'hasConnection',
      label: 'The Email worker still takes from the queue',
      from: 'queue',
      to: 'service',
      when: { prop: 'interaction', eq: 'takes' },
    },
  ],
  hints: ['A dead letter is a property of the queue.', 'How many take from the queue is said on the queue, not on the worker.'],
  debrief:
    'A dead-letter queue keeps the messages that cannot be processed, so they stop holding up the ones behind them and are still there to look at. A second consumer means one worker going down slows the mail instead of stopping it. Both cost something to run, and someone to look at what lands aside.',
  start: () => {
    let model = emptyModel()
    let orders: string
    let queue: string
    let worker: string
    ;[model, orders] = place(model, 'service', 'Orders API', { instances: 2 }, { x: 40, y: 180 }, [core])
    ;[model, queue] = place(model, 'queue', 'Order events', { consumers: 1, deadLetter: false }, { x: 320, y: 180 }, [core])
    ;[model, worker] = place(model, 'service', 'Email worker', { instances: 2 }, { x: 600, y: 180 }, [core])
    model = link(model, orders, queue, { call: 'async', interaction: 'sends' })
    model = link(model, queue, worker, { call: 'async', interaction: 'takes' })
    return { ...model, challenge: 'the-queue-that-stops' }
  },
}

const aBadNight: Challenge = {
  id: 'a-bad-night',
  name: 'A bad night for the database',
  brief: 'The accounts database runs as one copy with no backups. Last night a bad update dropped a table, and the one copy took the change. There is no second copy to take over, and nothing to come back to.',
  learn: ['replicas', 'backups'],
  goals: [
    { kind: 'quiet', label: 'The accounts database has a second copy to take over', ruleId: 'core-db-no-replica' },
    { kind: 'quiet', label: 'The accounts database can be brought back after a mistake', ruleId: 'core-db-no-backup' },
    { kind: 'hasConnection', label: 'The Accounts API still writes to the accounts database', from: 'service', to: 'database' },
  ],
  hints: ['A replica is a second copy that takes over when the first goes down.', 'Backups are a property of the database: a copy from before the mistake.'],
  debrief:
    'A replica takes over when the primary goes down, so a lost node is a short wait instead of a long one. Backups are what undo a mistake that every replica took in at once. They cost storage, a little lag on the replica, and someone who has tried restoring one.',
  start: () => {
    let model = emptyModel()
    let accounts: string
    let accountsDb: string
    ;[model, accounts] = place(model, 'service', 'Accounts API', { instances: 2 }, { x: 320, y: 180 }, [core])
    ;[model, accountsDb] = place(model, 'database', 'Accounts DB', { replicas: 1, backups: false }, { x: 600, y: 180 }, [core])
    model = link(model, accounts, accountsDb, { interaction: 'writes', timeoutMs: 500 })
    return { ...model, challenge: 'a-bad-night' }
  },
}

/** The five, in the order they are listed. Each one is drawn small, with core alone. */
export const CHALLENGES: readonly Challenge[] = [oneOfEverything, tenTimesTheReads, chargedTwice, theQueueThatStops, aBadNight]

export function challengeById(id: string | undefined): Challenge | undefined {
  return CHALLENGES.find((challenge) => challenge.id === id)
}

export function nextChallenge(id: string): Challenge | undefined {
  const at = CHALLENGES.findIndex((challenge) => challenge.id === id)
  return at < 0 ? undefined : CHALLENGES[at + 1]
}
