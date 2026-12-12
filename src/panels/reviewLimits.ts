/*
 * What the review says it does not check, drawn under its questions whether it has any or not. A review that asks
 * nothing can be read as saying a design is sound, and one that asks a little as saying it is complete. The rules
 * are written for the cases they name, and the rest of a design is left to the people in the room.
 */

/** An area of a design that the rules touch only where one of them names a case. */
export type Limit = {
  area: string
  /** What is left to the people in the review. */
  said: string
}

export const LIMITS: readonly Limit[] = [
  {
    area: 'Capacity',
    said: 'How much traffic and data it must hold, how fast it must answer, and how much downtime is allowed. The drawing says none of these.',
  },
  {
    area: 'Security and access',
    said: 'Who may call each service, who may read each kind of data, and where that data may be kept.',
  },
  {
    area: 'Data correctness',
    said: 'How fresh a read must be, and whether two stores agree after a change.',
  },
]

/** A case a rule could name but none does yet. It is listed until the rule written for it is part of the pack. */
export type Waiting = {
  said: string
  /** The id of the rule that will ask it. The test beside this file makes sure that rule is not written yet. */
  rule: string
}

export const WAITING: readonly Waiting[] = [
  { said: 'A load balancer running as one instance', rule: 'core-load-balancer-one-instance' },
  { said: 'A client or a user connected straight to a data store', rule: 'core-client-reaches-store' },
  { said: 'Services waiting on each other in a circle', rule: 'core-call-loop' },
  { said: 'A timeout shorter than the calls made under it', rule: 'core-timeout-budget' },
  { said: 'Retries stacked on retries along one path', rule: 'core-retry-amplification' },
  { said: 'One database written by several services', rule: 'core-shared-database' },
  { said: 'A change written to a database and to a queue', rule: 'core-dual-write' },
]
