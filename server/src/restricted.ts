import { createHash } from 'node:crypto'
import { TITLE_LIMIT } from '../../src/io/directoryEntry.ts'
import { PERSONAL_LINK_LIMIT, READER_LIMIT, SHARE_ID } from '../../src/io/shareProtocol.ts'
import { isAddress } from './accessRules.ts'
import { counted, DAY, readToLimit, reply, withinReadBudget } from './http.ts'
import { isRestrictedImage } from './restrictedImage.ts'
import { signInForTeam, signInIsFresh } from './routes/reader.ts'
import type { Env } from './service.ts'
import type { ShareDb } from './shareDb.ts'
import { when } from './shareDocs.ts'

type Body = Record<string, unknown>
type Link = {
  ownerUid: string
  domain: string
  madeAt: string
  expiresAt: Date
  title: string
  days: number
  version: number
  revision: number
  image: string
  grants: { email: string; uid?: string }[]
}

const fields = ['domain', 'madeAt', 'expiresAt', 'title', 'days', 'version', 'revision', 'grants']
const object = (value: unknown): value is Body => !!value && typeof value === 'object' && !Array.isArray(value)
const only = (body: Body, ...keys: string[]) => Object.keys(body).every(key => keys.includes(key))
const normalize = (email: string) => email.trim().toLowerCase()

function summary(id: string, link: Link) {
  const { madeAt, title, version, revision, days } = link
  return { id, madeAt, title, version, revision, days, expiresAt: when(link.expiresAt).toISOString(), readers: link.grants.map(g => g.email) }
}

function picture(body: Body) {
  const { title, days, image } = body
  if (typeof title !== 'string' || !title.trim() || title.length > TITLE_LIMIT || !isRestrictedImage(image)) return null
  if (days !== 30 && days !== 90 && days !== 365) return null
  const keys = body.action === 'create' ? ['source'] : ['madeAt', 'revision']
  return only(body, 'action', 'title', 'days', 'image', ...keys) ? { title, days, image } : null
}

function changeReaders(link: Link, body: Body, self: string) {
  if (!only(body, 'action', 'emails', 'revision', 'madeAt') || !Array.isArray(body.emails) || !body.emails.length) return null
  const emails = new Set<string>()
  for (const value of body.emails) {
    if (typeof value !== 'string') return null
    const email = normalize(value)
    if (!isAddress(email) || (body.action === 'add' && email === self)) return null
    emails.add(email)
  }
  if (body.action === 'remove') return link.grants.filter(g => !emails.has(g.email))
  for (const grant of link.grants) emails.delete(grant.email)
  if (link.grants.length + emails.size > READER_LIMIT) return null
  return [...link.grants, ...Array.from(emails, email => ({ email }))]
}

/** Keep restricted links entirely outside the shares collection, including on rollback. */
export function restrictedLinks(db: ShareDb): NonNullable<Env['RESTRICTED']> {
  const links = db.collection('restrictedLinks')
  return async (request, env, allowed, now) => {
    const error = (status: number, reason: string) => reply(status, allowed, { error: reason })
    const none = () => error(404, 'none')
    const bad = () => error(400, 'word')
    const ok = (body: Body) => reply(200, allowed, body)
    const { pathname } = new URL(request.url)
    const id = pathname.slice('/restricted/'.length)
    const write = request.method === 'POST'
    if (!write && request.method !== 'GET') return none()
    if ((id && !SHARE_ID.test(id)) || (!id && (write || pathname !== '/restricted'))) return none()
    if (request.headers.has('Origin') && !allowed) return error(403, 'origin')
    const who = await signInForTeam(request, env, now())
    if (!who || who === 'refused' || who.signInProvider !== 'google.com' || !who.emailVerified || !who.email ||
        (!who.hd && !who.personalGoogle) || !signInIsFresh(who, now())) return error(401, 'word')
    const email = normalize(who.email)
    const { uid, hd } = who
    const owned = links.select(...fields).where('ownerUid', '==', uid)
    let body: Body = {}
    if (write) {
      if (!hd) return none()
      if (env.UPLOADS) {
        for (const key of ['uid:' + uid, counted(env.clientAddress(request))]) {
          if (!(await env.UPLOADS.limit({ key })).success) return error(429, 'often')
        }
      }
      const raw = await readToLimit(request)
      if (!raw.ok) return raw.reason === 'size' ? error(413, 'size') : bad()
      try {
        body = JSON.parse(new TextDecoder().decode(raw.bytes))
      } catch { return bad() }
      if (!object(body)) return bad()
    } else if (!(await withinReadBudget(env, uid))) return error(429, 'often')
    if (!id) {
      if (!hd) return none()
      const rows = (await owned.get()).docs
      return ok({ links: rows.flatMap(row => {
        const link = row.data() as Link
        return link.domain === hd && when(link.expiresAt).getTime() > now() ? [summary(row.id, link)] : []
      }) })
    }
    const ref = links.doc(id)
    const { action, source } = body
    const content = action === 'create' || action === 'publish' ? picture(body) : null
    return db.runTransaction(async tx => {
      const snapshot = await tx.get(ref)
      if (action === 'create' && hd) {
        if (!content) return bad()
        // Reserving the random id beyond TTL prevents reuse of a stopped or expired URL.
        const reservation = db.collection('restrictedIds').doc(id)
        if (snapshot.exists || (await tx.get(reservation)).exists) return error(409, 'changed')
        if (source !== undefined) {
          if (!object(source) || typeof source.share !== 'string' || !SHARE_ID.test(source.share)) return bad()
          const original = (await tx.get(db.collection('shares').doc(source.share))).data?.()
          if (!original?.createdAt || original.mode !== 'team' || original.personalTeam || original.ownerUid !== uid || original.teamDomain !== hd ||
              when(original.createdAt).toISOString() !== source.madeAt || when(original.expiresAt).getTime() <= now()) return none()
        }
        // Serialize even the first two creations when neither query sees any links yet.
        const lock = db.collection('restrictedQuotas').doc(createHash('sha256').update(uid).digest('hex'))
        await tx.get(lock)
        const rows = (await tx.get(owned)).docs
        const at = now()
        if (rows.filter(r => when(r.data().expiresAt).getTime() > at).length >= PERSONAL_LINK_LIMIT) return error(409, 'links-full')
        const link: Link = { ...content, ownerUid: uid, domain: hd, grants: [], version: 1, revision: 1,
          madeAt: new Date(at).toISOString(), expiresAt: new Date(at + DAY * content.days) }
        await tx.set(lock, { at })
        await tx.set(reservation, { used: true })
        await tx.set(ref, link)
        return ok(summary(id, link))
      }

      const persisted = snapshot.data?.() as Link | undefined
      if (!persisted || when(persisted.expiresAt).getTime() <= now()) return none()
      const link = { ...persisted }
      const owner = link.ownerUid === uid && !!hd && link.domain === hd
      if (!write) {
        const { image, title, version } = link
        if (owner) return ok({ ...summary(id, link), image })
        const grant = link.grants.find(g => g.email === email)
        if (!grant || (grant.uid !== undefined && grant.uid !== uid)) return none()
        // First use binds this email once. A racing removal or publication retries the entire read.
        if (grant.uid === undefined) {
          const grants = link.grants.map(g => g === grant ? { email, uid } : g)
          tx.update(ref, { grants })
        }
        return ok({ title, image, version, expiresAt: when(link.expiresAt).toISOString() })
      }
      if (!owner) return none()
      if (link.madeAt !== body.madeAt || link.revision !== body.revision) return error(409, 'changed')
      if (action === 'stop' && only(body, 'action', 'revision', 'madeAt')) {
        await tx.delete(ref)
        return ok({})
      }
      if (action === 'publish' && content) {
        Object.assign(link, content, { expiresAt: new Date(now() + DAY * content.days), version: link.version + 1 })
      } else if (action === 'add' || action === 'remove') {
        const grants = changeReaders(link, body, email)
        if (!grants) return bad()
        link.grants = grants
      } else return bad()
      link.revision++
      await tx.set(ref, link)
      return ok(summary(id, link))
    })
  }
}
