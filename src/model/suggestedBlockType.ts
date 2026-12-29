/**
 * The word a name ends on is the thing the name names. When that word says the thing does the work
 * of the system itself, it decides alone, and every other word of the name is only what the thing is
 * for: "Payments service" is ours though it takes payment, "Email worker" ours though it sends email,
 * and a service in front of a vendor's name is still ours to draw. A worker whose name also says when
 * it runs — "Nightly worker" — is a job.
 */
const OUR_HEADS: readonly string[] = ['service', 'api', 'worker', 'server', 'backend', 'handler']

/** The words that say when a worker runs; with one of them in the name, the worker is a job. */
const WHEN_WORDS: readonly string[] = ['cron', 'batch', 'scheduler', 'nightly']

/** Each word of the trade that names a kind, most particular first. */
const WORDS: readonly { kind: string; words: readonly string[] }[] = [
  { kind: 'apiGateway', words: ['api gateway', 'gateway'] },
  { kind: 'loadBalancer', words: ['load balancer', 'balancer', 'edge'] },
  { kind: 'searchIndex', words: ['elasticsearch', 'opensearch', 'search index', 'solr', 'algolia'] },
  { kind: 'identityProvider', words: ['auth0', 'okta', 'cognito', 'keycloak', 'identity provider', 'idp', 'sso'] },
  { kind: 'cdn', words: ['cdn', 'cloudfront', 'akamai', 'fastly'] },
  { kind: 'eventLog', words: ['event log', 'kinesis', 'event store'] },
  { kind: 'fileStore', words: ['file store', 'blob', 'bucket', 'object store', 'files'] },
  { kind: 'database', words: ['database', 'db', 'store', 'postgres', 'mysql', 'sql', 'warehouse', 'dynamodb', 'mongo', 'mongodb', 'cassandra', 'spanner', 'bigquery', 'snowflake'] },
  { kind: 'cache', words: ['cache', 'redis', 'memcache'] },
  { kind: 'queue', words: ['queue', 'events', 'event bus', 'topic', 'kafka', 'sqs', 'pubsub', 'stream'] },
  { kind: 'job', words: ['job', 'cron', 'batch', 'scheduler', 'nightly'] },
  { kind: 'client', words: ['app', 'client', 'browser', 'mobile', 'web', 'dashboard'] },
  { kind: 'user', words: ['user', 'customer', 'person', 'admin', 'team', 'everyone'] },
  // The outside world only when a word says someone else runs it, or a third party by name. The words
  // of what our things carry are not here: nothing of ours is outside for taking payment or email.
  { kind: 'externalSystem', words: ['provider', 'vendor', 'partner', 'third-party', 'third party', 'external', 'stripe', 'twilio', 'sendgrid', 'mailgun', 'paypal', 'adyen'] },
]

/** A keyword of this many letters and more may begin a word: PostgreSQL, queues, databases. A shorter one must be the whole word, or "Approval" would be an app and "Webhook" the browser. */
const MAY_BEGIN = 5

/**
 * Only suggest a type if the name itself contains a clue.
 *
 * The word the name ends on is heard first, and when it says the thing does the work of the system
 * itself, nothing else in the name is asked. After that, a keyword is heard when it is one of the
 * words of the name. A keyword of five letters or more is also heard beginning one, so "PostgreSQL"
 * is a database and "queues" are queues. The letters of a word inside another are not: "Feedback
 * service" holds the letters db, and is not a store.
 */
export function typeInWords(name: string): string | undefined {
  const said = name.toLowerCase()
  const words = said.split(/[^a-z0-9]+/).filter((word) => word !== '')
  const head = words[words.length - 1]
  if (head !== undefined && OUR_HEADS.some((own) => head === own || (own.length >= MAY_BEGIN && head.startsWith(own)))) {
    const runsWhen = head.startsWith('worker') && words.some((own) => WHEN_WORDS.includes(own))
    return runsWhen ? 'job' : 'service'
  }
  for (const { kind, words: named } of WORDS) {
    // A keyword with a space or a mark in it is heard anywhere in the name: "event store". A mark of
    // the hyphen is heard the same way, so "third-party" is heard however the name spells it.
    const held = named.some((word) =>
      /[ -]/.test(word) ? said.includes(word) : words.some((own) => own === word || (word.length >= MAY_BEGIN && own.startsWith(word))),
    )
    if (held) return kind
  }
  return undefined
}

/** Let the suffix in CustomerService win, then try the intact product name for OpenSearch. */
export function suggestedBlockType(name: string): string | undefined {
  const spaced = name.replace(/([a-z])([A-Z])/g, '$1 $2')
  return typeInWords(spaced) ?? (spaced === name ? undefined : typeInWords(name))
}
