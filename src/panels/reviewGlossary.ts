export interface ReviewTerm {
  term: string
  meaning: string
}

/** Technical words used by the built-in review questions. The patterns skip everyday uses such as "for instance" and "in the event of". */
const REVIEW_TERMS: readonly (ReviewTerm & { pattern: RegExp })[] = [
  { term: 'Downstream', meaning: 'the part that receives the request and has to answer it.', pattern: /\bdownstream\b/i },
  { term: 'Instance', meaning: 'one running copy of a service.', pattern: /(?<!\bfor )\binstances?\b/i },
  { term: 'Timeout', meaning: 'how long to wait for an answer before giving up.', pattern: /\btime-?outs?\b/i },
  { term: 'Event', meaning: 'a message that tells other parts something happened.', pattern: /(?<!\bin the )\bevents?\b/i },
  { term: 'Synchronous', meaning: 'the caller waits for the answer before it carries on.', pattern: /\bsynchronous\b/i },
  { term: 'Dependency', meaning: 'something this part needs in order to work.', pattern: /\bdependenc(?:y|ies)\b/i },
  { term: 'Node', meaning: 'a machine that services run on.', pattern: /\blost node\b/i },
  { term: 'Autoscaling', meaning: 'adding or removing running copies as demand changes.', pattern: /\bautoscal(?:ing|er)\b/i },
  { term: 'Load balancer', meaning: 'shares incoming requests between running copies.', pattern: /\bload balancers?\b/i },
  { term: 'Cache', meaning: 'a quick-to-read copy of data that is kept elsewhere.', pattern: /\bcaches?\b/i },
  { term: 'Replica', meaning: 'another copy of a database that receives the same changes.', pattern: /\breplicas?\b/i },
  { term: 'Primary', meaning: 'the main copy of a database, which takes the changes.', pattern: /\bprimary\b(?! key)/i },
  { term: 'Failover', meaning: 'switching to another copy when one stops working.', pattern: /\bfailover\b/i },
  { term: 'Transaction', meaning: 'a group of changes saved together or not at all.', pattern: /\bsame transaction\b/i },
  { term: 'Dead-letter queue', meaning: 'where messages go when they cannot be processed.', pattern: /\bdead-letter queues?\b/i },
  { term: 'Consumer', meaning: 'a program that takes messages from a queue and works on them.', pattern: /\bconsumers?\b/i },
  { term: 'Circuit breaker', meaning: 'stops calls for a while when the other side keeps having trouble.', pattern: /\bcircuit breakers?\b/i },
  { term: 'Backoff', meaning: 'waiting longer before each new try.', pattern: /\bbackoff\b/i },
  { term: 'Jitter', meaning: 'a small random wait, so that callers do not all try again at once.', pattern: /\bjitter\b/i },
  { term: 'Tenant', meaning: 'one customer or group whose data is kept apart from the others.', pattern: /\btenants?\b/i },
  { term: 'Runbook', meaning: 'written steps for checking and fixing a service.', pattern: /\brunbooks?\b/i },
]

/** Returns the technical words found in the text with their plain meanings, in the order they first appear. */
export function reviewTermsIn(text: string): ReviewTerm[] {
  return REVIEW_TERMS.map(({ term, meaning, pattern }) => ({ term, meaning, at: text.search(pattern) }))
    .filter(({ at }) => at !== -1)
    .sort((a, b) => a.at - b.at)
    .map(({ term, meaning }) => ({ term, meaning }))
}
