import { chatProvider } from './chatProvider.ts'
import { chatReviews, chatScope } from './chatReviews.ts'
import { assistant } from './assistant.ts'
import { mcp } from './mcp/endpoint.ts'
import { createServer } from 'node:http'
import { gunzipSync, gzipSync } from 'node:zlib'
import { Storage } from '@google-cloud/storage'
import { restrictedLinks } from './restricted.ts'
import { Firestore } from '@google-cloud/firestore'
import { onThisMachine } from '../../src/io/shareProtocol.ts'
import { answer } from './service.ts'
import type { Env } from './service.ts'
import { firestoreLiveDb } from './firestoreLiveDb.ts'
import { gcsStore } from './gcsStore.ts'
import { faultText } from './http.ts'
import { liveSessions } from './live/liveHub.ts'
import { liveStorage } from './live/liveStorage.ts'
import { addressOf, toRequest, writeResponse } from './nodeAdapter.ts'
import { meSession, meShares, meWatching } from './routes/session.ts'
import { shareRecords } from './shareRecords.ts'
import { firestoreLimiter } from './firestoreLimiter.ts'
import { firestoreShareDb } from './firestoreShareDb.ts'
import { sessionDeps } from './firebaseSession.ts'
import { chatPoster } from './notify.ts'
import { slackInteractions } from './slackInteractions.ts'
import { slackPilot } from './slackPilot.ts'
import { slackProvider } from './slackProvider.ts'
import { googleMailer } from './mailer.ts'
import { signInNotice } from './signInNotice.ts'
import { createShowcaseReadBound, parseShowcaseModerators, parseShowcaseReadLimit } from './routes/showcase.ts'
import { renderShowcaseErrorPage, renderShowcaseInlineSvg, renderShowcasePage } from './showcasePage.ts'
import { createShowcaseStore } from './showcaseStore.ts'

/*
 * The share service on Cloud Run: one process, one bucket, and the Firestore count that keeps one address to twenty
 * shares a minute. Everything it does is asked of `answer`, which is tried out without any of this.
 */

const bucketName = process.env.BUCKET
if (!bucketName) {
  console.error('BUCKET is not set. Name the Cloud Storage bucket that holds sealed shares.')
  process.exit(1)
}

const allowed = process.env.ALLOWED_ORIGINS ?? ''
const hashKey = process.env.LIMIT_HASH_KEY
// Without the HMAC key the limiter would name counts with a plain hash of the address, which a guessed IPv4 can be
// turned back into. That is only fine on this machine, where nothing is at stake.
const onlyThisMachine =
  allowed !== '' &&
  allowed
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one !== '')
    .every(onThisMachine)
if (!hashKey && !onlyThisMachine) {
  console.error('LIMIT_HASH_KEY is not set. Refuse to run outside this machine: add the limiter-hash-key secret.')
  process.exit(1)
}

// Turn on only once GitHub is set up as a provider in Firebase. See the README.
const GITHUB_SIGN_IN = process.env.GITHUB_SIGN_IN === 'true'

// Firebase's Google provider client id: the audience of the Google ID token the session takes. Not the Drive client.
const googleClientId = process.env.GOOGLE_CLIENT_ID ?? ''
// Notices require both SMTP credentials. GOOGLE_SMTP_FROM is optional.
const mailer = googleMailer({
  user: process.env.GOOGLE_SMTP_USER,
  appPassword: process.env.GOOGLE_SMTP_APP_PASSWORD,
  from: process.env.GOOGLE_SMTP_FROM,
})
const session = googleClientId ? { ...sessionDeps(googleClientId, GITHUB_SIGN_IN, process.env.GITHUB_CLIENT_ID), ...(mailer ? { noticeSignInAdded: signInNotice(mailer) } : {}) } : null

// The hosted pilot needs the OAuth client and a configured workspace store before any link can connect.
const slackClientId = process.env.SLACK_CLIENT_ID ?? ''
const slackSecret = process.env.SLACK_CLIENT_SECRET ?? ''
const SLACK = slackClientId && slackSecret ? slackProvider({ clientId: slackClientId, clientSecret: slackSecret, appId: process.env.SLACK_APP_ID }) : undefined

// The poster the chat channels are told with, which `notify.ts` keeps apart from the server so it can be tried.
const NOTIFY = chatPoster()

const port = Number(process.env.PORT ?? 8080)
const firestore = new Firestore()
const db = firestoreShareDb(firestore)
const chatWorkspaces = chatScope(process.env)
const pilot = slackPilot(db, process.env)
const records = shareRecords(db, undefined, pilot?.workspaces)
// Off by default, and on only with a database of their own to keep sessions in: never the one the links and their
// backups are in (live/liveStorage.ts). Read the deployment notes in the README before turning it on.
const storage = liveStorage(process.env)
if (process.env.LIVE_SESSIONS === 'true' && !storage.enabled) console.error(storage.trouble)
// Without a session to verify a sign-in, every socket is refused. Control of the drawing may be let to one reader at a
// time only with LIVE_CONTROL (live/liveControlRoom.ts): off, the owner alone writes, and nothing is said of it.
const live = storage.enabled
  ? liveSessions({
      db: firestoreLiveDb(new Firestore({ databaseId: storage.database })),
      linkDb: firestoreLiveDb(firestore),
      records,
      verifyFirebase: session?.verifyFirebase ?? (async () => null),
      allowedOrigins: allowed,
      control: process.env.LIVE_CONTROL === 'true',
    })
  : undefined
const issuer = process.env.MCP_ORIGIN
const env: Omit<Env, 'clientAddress'> = {
  ASSISTANT: assistant(firestoreShareDb(firestore), process.env),
  MCP: session && issuer && URL.canParse(issuer) && issuer.startsWith('https://') && new URL(issuer).origin === issuer
    ? { issuer, db: firestoreShareDb(firestore), handle: mcp } : undefined,
  SHARES: gcsStore(new Storage().bucket(bucketName)),
  UPLOADS: firestoreLimiter(firestore, Date.now, hashKey),
  ALLOWED_ORIGINS: allowed,
  SHARE_DAYS: process.env.SHARE_DAYS,
  TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  TURNSTILE_HOSTNAME: process.env.TURNSTILE_HOSTNAME || undefined,
  // Without this the owner path never runs: every Authorization is refused.
  verifyFirebase: session?.verifyFirebase,
  RECORDS: records,
  RESTRICTED: session && process.env.RESTRICTED_LINKS === 'true' ? restrictedLinks(firestoreShareDb(firestore)) : undefined,
  PLAN_DB: firestoreShareDb(firestore),
  NOTIFY,
  // Live sessions answer no socket and no `/live` path until they run: the switch alone is not enough.
  LIVE_SESSIONS: storage.enabled,
  LIVE: live,
  // Turn on only after the client that understands control of the drawing is published (#1193) and an independent
  // access review has passed. See the README.
  LIVE_CONTROL: process.env.LIVE_CONTROL === 'true',
  // Do not roll back past the revision that added feedback: an earlier one drops `threadIds`. See the README.
  FEEDBACK_WRITES: true,
  // Turn on only once no revision from before reviews can run, and the TTL and the index on reviews are active. See the README.
  REVIEW_WRITES: process.env.REVIEW_WRITES === 'true',
  // Turn on only once the TTL on `waiting.expiresAt` is active. See the README.
  NOTICE_WRITES: process.env.NOTICE_WRITES === 'true',
  // Turn on only once no revision from before this one takes publishes, or their systems go unrecorded. See the README.
  DEPENDANTS: process.env.DEPENDANTS === 'true',
  GITHUB_SIGN_IN: GITHUB_SIGN_IN && session !== null,
  APP_ORIGIN: process.env.APP_ORIGIN ?? 'https://app.sruja.ai',
  // Turn on only after the Slack app exists with its three scopes and its redirect URL. See the README.
  CHAT_REVIEWS: process.env.CHAT_REVIEWS === 'true' && session && chatWorkspaces && /^\d+$/.test(process.env.CHAT_PROJECT_NUMBER ?? '')
    ? chatReviews(db, chatProvider(process.env.CHAT_PROJECT_NUMBER!, session.verifyTeamsRecipientAddress),
      chatWorkspaces, process.env.APP_ORIGIN ?? 'https://app.sruja.ai') : undefined,
  SLACK_NOTIFY: process.env.SLACK_NOTIFY === 'true' && !!pilot && !!SLACK && process.env.REVIEW_WRITES === 'true',
  SLACK_EVENTS: pilot?.events,
  SLACK_INTERACTIONS: process.env.SLACK_ACTIONS === 'true' && pilot && SLACK && session
    ? slackInteractions(db, pilot.workspaces, SLACK, process.env.SLACK_SIGNING_SECRET!, session.verifyTeamsRecipientAddress)
    : undefined,
  SLACK,
  SLACK_CALLBACK_ORIGIN: process.env.SLACK_CALLBACK_ORIGIN ?? '',
  // Off by default and unprovisioned until maintainer approves Entra app, Azure Bot, and secret storage. See docs/teams-review-notifications.md.
  TEAMS_NOTIFY: process.env.TEAMS_NOTIFY === 'true',
  TEAMS: undefined,
  verifyTeamsRecipientAddress: session?.verifyTeamsRecipientAddress,
  TEAMS_CALLBACK_ORIGIN: process.env.TEAMS_CALLBACK_ORIGIN ?? '',
  SHOWCASE: process.env.SHOWCASE === 'true'
    ? (() => {
        // Lazily load the card drawer on first publish so startup never touches card/drawer.ts or card/stock.ts.
        let drawerPromise: Promise<import('./card/drawer.ts').CardDrawer> | undefined
        let bareFn: (() => Uint8Array<ArrayBuffer>) | undefined
        const copyBytes = (buf: Buffer): Uint8Array<ArrayBuffer> => {
          const copy = new Uint8Array(new ArrayBuffer(buf.byteLength))
          copy.set(buf)
          return copy
        }
        const getDrawer = () => {
          drawerPromise ??= Promise.all([import('./card/drawer.ts'), import('./card/stock.ts')]).then(([drawerMod, stockMod]) => {
            bareFn = () => copyBytes(stockMod.bareCardPng())
            return drawerMod.cardDrawer()
          })
          return drawerPromise
        }
        return {
          enabled: true,
          store: createShowcaseStore(firestoreShareDb(firestore)),
          moderators: parseShowcaseModerators(process.env.SHOWCASE_MODERATORS),
          readBound: createShowcaseReadBound(parseShowcaseReadLimit(process.env.SHOWCASE_MAX_CONCURRENT_READS)),
          cacheCodec: {
            compress: (html: string) => gzipSync(html),
            decompress: (bytes: Uint8Array) => gunzipSync(bytes).toString('utf8'),
          },
          drawCard: async (diagram, author, options) => {
            const drawer = await getDrawer()
            const drawn = await drawer.draw({ stock: false, diagram, author }, options)
            return { png: copyBytes(drawn.png), drawn: drawn.drawn, peakRssBytes: drawn.peakRssBytes }
          },
          bareCardPng: () => (bareFn ? bareFn() : new Uint8Array(new ArrayBuffer(0))),
          renderPage: renderShowcasePage,
          renderInlineSvg: renderShowcaseInlineSvg,
          renderErrorPage: renderShowcaseErrorPage,
        }
      })()
    : undefined,
}

const server = createServer((req, res) => {
  void (async () => {
    // Not /healthz: on run.app URLs Cloud Run's front end answers some paths ending in z itself,
    // with a Google 404 that never reaches the container.
    if (req.method === 'GET' && req.url === '/health') {
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/plain')
      res.end('ok')
      return
    }

    // My links: what this Firebase user made. List fields only; never a diagram body.
    if (req.url === '/me/shares') {
      await meShares(toRequest(req), res, env, session)
      return
    }

    // Watching: the team links this Firebase user watches, the newest publish first. List fields only; never a
    // diagram body.
    if (req.url === '/me/watching') {
      await meWatching(toRequest(req), res, env, session)
      return
    }

    // A browser asks what it may do before it sends the session post.
    if (req.url === '/me/session') {
      await meSession(toRequest(req), res, env, session, addressOf(req))
      return
    }

    // The address is taken from the Node request and given to the service as part of its world, not as a header the
    // caller could name for themselves. Behind a load balancer the right-most `X-Forwarded-For` entry becomes that
    // hop's address, not the browser's; check again if a custom domain is put in front of Cloud Run.
    const from = addressOf(req)
    const request = toRequest(req, res)
    const response = await answer(request, { ...env, clientAddress: () => from })
    await writeResponse(res, response)
  })().catch((error: unknown) => {
    // One bucket or Firestore fault must not take the instance down with every request it was serving.
    console.error('share request failed', faultText(error))
    if (!res.headersSent) {
      // CORS is answered the same way the service does elsewhere, so a browser can read this one too.
      const origin = req.headers.origin
      const allowedNow = (process.env.ALLOWED_ORIGINS ?? '').split(',').some((one) => one.trim() === origin)
      res.statusCode = 503
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Vary', 'Origin')
      if (origin && allowedNow) res.setHeader('Access-Control-Allow-Origin', origin)
      res.end(JSON.stringify({ error: 'unknown' }))
    } else {
      res.end()
    }
  })
})

// A live session's socket is an upgrade of the service. Only where the sessions run is an upgrade answered at all:
// elsewhere Node ends such a socket itself, and nothing of live sessions is said to it.
if (live) server.on('upgrade', (req, socket, head) => live.upgrade(req, socket, head))

server.listen(port, () => {
  console.log(`share service on port ${port}`)
})

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    // The live sockets go first, each told why, or `close` would wait on them for good.
    const lived = live ? live.close() : Promise.resolve()
    void lived
      .catch(() => {})
      .then(() => new Promise<void>((resolve) => server.close(() => resolve())))
      .then(() => process.exit(0))
    // Cloud Run gives an instance ten seconds; do not wait on a socket that will not go.
    setTimeout(() => process.exit(0), 8000).unref()
  })
}
