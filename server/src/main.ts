import { createServer } from 'node:http'
import { Storage } from '@google-cloud/storage'
import { Firestore } from '@google-cloud/firestore'
import { onThisMachine } from '../../src/io/shareProtocol.ts'
import { answer, watchingList } from './service.ts'
import type { Env } from './service.ts'
import { gcsStore } from './gcsStore.ts'
import { firestoreLimiter } from './firestoreLimiter.ts'
import { addressOf, toRequest, writeResponse } from './nodeAdapter.ts'
import { readToLimit } from './service.ts'
import { startSession } from './session.ts'
import { shareRecords } from './shareRecords.ts'
import { sessionDeps } from './firebaseSession.ts'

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

// Firebase's Google provider client id: the audience of the Google ID token the session takes. Not the Drive client.
const googleClientId = process.env.GOOGLE_CLIENT_ID ?? ''
const session = googleClientId ? sessionDeps(googleClientId) : null

// The poster the chat channels are told with: one JSON post per webhook, five seconds to answer, true on any 2xx.
// A hang is cut off by the timeout so a dead channel cannot hold a publish's tell — or anything else — up.
const NOTIFY = {
  async post(url: string, text: string): Promise<boolean> {
    try {
      const back = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(5000),
      })
      return back.ok
    } catch {
      return false
    }
  },
}

const port = Number(process.env.PORT ?? 8080)
const env: Omit<Env, 'clientAddress'> = {
  SHARES: gcsStore(new Storage().bucket(bucketName)),
  UPLOADS: firestoreLimiter(new Firestore(), Date.now, hashKey),
  ALLOWED_ORIGINS: allowed,
  SHARE_DAYS: process.env.SHARE_DAYS,
  TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  // Without this the owner path never runs: every Authorization is refused.
  verifyFirebase: session?.verifyFirebase,
  RECORDS: shareRecords(new Firestore()),
  NOTIFY,
  APP_ORIGIN: process.env.APP_ORIGIN ?? 'https://sruja.ai',
}

/** On everything the service gives, so nothing it gives is taken for a page. */
const keptFromShowing = { 'X-Content-Type-Options': 'nosniff' }

function corsFor(req: { headers: { origin?: string | string[] } }): Record<string, string> {
  const origin = req.headers.origin
  const one = Array.isArray(origin) ? origin[0] : origin
  const allowedNow = (allowed.split(',').some((named) => named.trim() === one) && one) || ''
  return { Vary: 'Origin', ...(allowedNow ? { 'Access-Control-Allow-Origin': allowedNow } : {}) }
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
      const cors = corsFor(req)
      const replyList = (status: number, body: Record<string, unknown>) => {
        res.statusCode = status
        for (const [name, value] of Object.entries({ ...keptFromShowing, ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })) {
          res.setHeader(name, value)
        }
        res.end(JSON.stringify(body))
      }
      // A browser asks this before it may send Authorization.
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        for (const [name, value] of Object.entries({
          ...keptFromShowing,
          ...cors,
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Max-Age': '86400',
        })) {
          res.setHeader(name, value)
        }
        res.end()
        return
      }
      if (req.method !== 'GET' || !session) {
        replyList(404, { error: 'unknown' })
        return
      }
      const request = toRequest(req)
      const bearer = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
      const who = bearer ? await session.verifyFirebase(bearer) : null
      if (!who) {
        replyList(401, { error: 'word' })
        return
      }
      const all = env.RECORDS ? await env.RECORDS.listFor(who.uid) : []
      // TTL can take a day; expired links are not listed.
      const live = all.filter((one) => one.expiresAt.getTime() > Date.now())
      replyList(200, {
        shares: live.map((one) => ({
          id: one.id,
          title: one.title,
          mode: one.mode,
          expiresAt: one.expiresAt.toISOString(),
          updatedAt: one.updatedAt.toISOString(),
        })),
      })
      return
    }

    // Watching: the team links this Firebase user watches, the newest publish first. List fields only; never a
    // diagram body.
    if (req.url === '/me/watching') {
      const cors = corsFor(req)
      const replyList = (status: number, body: Record<string, unknown>) => {
        res.statusCode = status
        for (const [name, value] of Object.entries({ ...keptFromShowing, ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })) {
          res.setHeader(name, value)
        }
        res.end(JSON.stringify(body))
      }
      // A browser asks this before it may send Authorization.
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        for (const [name, value] of Object.entries({
          ...keptFromShowing,
          ...cors,
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Max-Age': '86400',
        })) {
          res.setHeader(name, value)
        }
        res.end()
        return
      }
      if (req.method !== 'GET' || !session) {
        replyList(404, { error: 'unknown' })
        return
      }
      const request = toRequest(req)
      const bearer = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
      const who = bearer ? await session.verifyFirebase(bearer) : null
      if (!who) {
        replyList(401, { error: 'word' })
        return
      }
      // The expired and the gone are left out in the list itself, which sorts newest publish first.
      const watching = env.RECORDS ? await watchingList(env.RECORDS, who.uid, Date.now()) : []
      replyList(200, { watching })
      return
    }

    // A browser asks what it may do before it sends the session post.
    if (req.url === '/me/session') {
      const cors = corsFor(req)
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        for (const [name, value] of Object.entries({ ...keptFromShowing, ...cors, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400' })) {
          res.setHeader(name, value)
        }
        res.end()
        return
      }
      const reply = (status: number, body: Record<string, unknown>) => {
        res.statusCode = status
        for (const [name, value] of Object.entries({ ...keptFromShowing, ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })) {
          res.setHeader(name, value)
        }
        res.end(JSON.stringify(body))
      }
      if (req.method !== 'POST' || !session) {
        reply(404, { error: 'unknown' })
        return
      }
      // Two tokens fit in a kilobyte. Refuse on Content-Length first, then read in pieces and stop past 16 kB so a
      // large post is never fully pulled into memory (Cloud Run allows 32 MB).
      const request = toRequest(req)
      const said = Number(request.headers.get('Content-Length'))
      if (said > 16 * 1024) {
        reply(413, { error: 'size' })
        return
      }
      const read = await readToLimit(request, 16 * 1024)
      if (!read.ok) {
        reply(read.reason === 'size' ? 413 : 400, { error: read.reason === 'size' ? 'size' : 'word' })
        return
      }
      let body: { googleIdToken?: string } | null = null
      try {
        body = JSON.parse(new TextDecoder().decode(read.bytes)) as { googleIdToken?: string } | null
      } catch {
        reply(400, { error: 'word' })
        return
      }
      const bearer = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '') || null
      const back = await startSession({ bearer, googleIdToken: body?.googleIdToken }, session)
      if (!back.ok) {
        // A token that does not verify is 401; the word is the same one the share routes use.
        reply(401, { error: back.error })
        return
      }
      reply(200, back.value)
      return
    }

    // The address is taken from the Node request and given to the service as part of its world, not as a header the
    // caller could name for themselves. Behind a load balancer the right-most `X-Forwarded-For` entry becomes that
    // hop's address, not the browser's; check again if a custom domain is put in front of Cloud Run.
    const from = addressOf(req)
    const request = toRequest(req)
    const response = await answer(request, { ...env, clientAddress: () => from })
    await writeResponse(res, response)
  })().catch((error: unknown) => {
    // One bucket or Firestore fault must not take the instance down with every request it was serving.
    console.error('share request failed', error)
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

server.listen(port, () => {
  console.log(`share service on port ${port}`)
})

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
  })
}
