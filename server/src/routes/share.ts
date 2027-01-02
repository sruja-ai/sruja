import { EDIT_HEADER, PROOF_HEADER, SHARE_MAX_BYTES, SHARE_WORD, onThisMachine, shapedAsSeal } from '../../../src/io/shareProtocol.ts'
import { DAY, KEPT_FROM_SHOWING, corsOf, counted, daysIn, proves, readToLimit, reply, signedIn, type Allowed } from '../http.ts'
import { digest, same } from '../words.ts'
import { signInServesTeams } from './reader.ts'
import { admitOwner, ownerWriteRefusal } from './team.ts'
import type { ShareRecord } from '../records.ts'
import type { Env } from '../service.ts'

/*
 * The sealed share on the bare `/s/:name` path: the bytes a GET hands back, and the replace-or-take-away flow the
 * word guards. The stop of a team link passes through the same word guards on its way to its own admission.
 */

/** Whether the service is run for this machine alone, as it is to be tried: at least one page may write to it, and every one is on it. */
function forThisMachine(env: Env): boolean {
  const pages = (env.ALLOWED_ORIGINS ?? '').split(',').filter((named) => named.trim() !== '')
  return pages.length > 0 && pages.every(onThisMachine)
}

// The last answer for the bare `/s/:name` path: a sealed get, and from there a share is replaced or taken away. Every
// guard here keeps the order it had, so a caller meets the same refusals in the same order as before.
export async function answerSealed(request: Request, env: Env, name: string, record: ShareRecord | null, isTeam: boolean, gone: boolean, allowed: Allowed, now: () => number): Promise<Response> {
  if (request.method === 'GET') {
    const object = await env.SHARES.get(name)
    // One whose time ran out is taken away as it is asked for.
    if (!object || Date.parse(object.customMetadata.expires ?? '') < now()) {
      if (object) await env.SHARES.delete(name)
      return reply(404, allowed, { error: 'none' })
    }
    return new Response(await object.arrayBuffer(), {
      // Bytes to save: a browser is told to show them as nothing else.
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'Cache-Control': 'no-store', ...KEPT_FROM_SHOWING, ...corsOf(allowed) },
    })
  }

  // From here a share is replaced or taken away. The word is the usual key; a signed-in owner may use their Firebase
  // identity instead, for links they own. Size is checked before a token is verified, so a too-big post never costs a
  // call to Firebase.
  if (Number(request.headers.get('Content-Length')) > SHARE_MAX_BYTES) return reply(413, allowed, { error: 'size' })

  const word = request.headers.get(EDIT_HEADER)
  const fingerprint = word && SHARE_WORD.test(word) ? await digest(word) : null
  const auth = await signedIn(request, env)
  if (auth === 'refused') return reply(401, allowed, { error: 'word' })
  const signed = auth
  if (!signed && !fingerprint) return reply(400, allowed, { error: 'word' })

  // The word is asked first. It costs one look in the bucket, where the check costs a question put to another service.
  const kept = await env.SHARES.head(name)
  const owner = kept?.customMetadata.owner
  const mine = signed && owner === signed.uid
  // A share that already has an owner cannot be taken over by someone else who happens to have the word and is signed in.
  if (kept && !mine && !(fingerprint && same(kept.customMetadata.edit ?? '', fingerprint))) return reply(403, allowed, { error: 'word' })

  if (request.method === 'DELETE') {
    // A live team link and an id nothing was kept under answer the same to a caller who has not shown who they are:
    // 401 on a sign-in that is too old, and 404 with an edit word alone.
    if (!kept && signed && !signInServesTeams(signed, now())) return reply(401, allowed, { error: 'word' })
    if (isTeam && record && signed) {
      const access = await admitOwner(request, env, record, gone, now(), allowed)
      if (access instanceof Response) return access
      // Stopping takes the version history with the link.
      const outcome = await env.RECORDS!.deleteTeam(name, access.record)
      return outcome === 'ok' ? reply(204, allowed) : ownerWriteRefusal(outcome, allowed)
    }
    if (!kept) return reply(404, allowed, { error: 'none' })
    if (!mine && !(fingerprint && same(kept.customMetadata.edit ?? '', fingerprint))) return reply(403, allowed, { error: 'word' })
    await env.SHARES.delete(name)
    // A link record goes with the link, so My links does not outlive it. A team link's record went through its own admission.
    if (env.RECORDS) {
      const record = await env.RECORDS.get(name)
      if (record?.mode === 'link') await env.RECORDS.delete(name)
    }
    return reply(204, allowed)
  }
  if (request.method !== 'PUT') return reply(404, allowed, { error: 'unknown' })
  const from = env.clientAddress(request)
  // One account and one address are both counted on a put, so a signed-in user cannot walk around the per-address limit.
  const countedAs = signed ? [`uid:${signed.uid}`, counted(from)] : [counted(from)]
  if (env.UPLOADS) {
    for (const key of countedAs) {
      if (!(await env.UPLOADS.limit({ key })).success) return reply(429, allowed, { error: 'often' })
    }
  }

  const site = env.TURNSTILE_SITE_KEY ?? ''
  const secret = env.TURNSTILE_SECRET_KEY ?? ''
  // An accepted sign-in is already shown to be a person: Google at sign-in, GitHub when the service
  // confirmed its address. Turnstile is for every other upload.
  if (!signed) {
    if (site === '' || secret === '') {
      if (site !== secret) return reply(503, allowed, { error: 'setup' })
      // With no check a script can keep what it likes. That is no matter on this machine, where the service is tried, and nowhere else.
      if (!forThisMachine(env)) return reply(503, allowed, { error: 'setup' })
    } else if (!(await proves(request.headers.get(PROOF_HEADER), from, secret, env.TURNSTILE_HOSTNAME))) {
      return reply(403, allowed, { error: 'proof' })
    }
  }

  const payload = await readToLimit(request)
  if (!payload.ok) return reply(payload.reason === 'size' ? 413 : 400, allowed, { error: payload.reason })
  // So the service is a store of sealed diagrams, and of nothing else.
  const bytes = payload.bytes
  if (!shapedAsSeal(bytes)) return reply(400, allowed, { error: 'shape' })
  // A team link lives in Firestore, not in the bucket, and a sealed put must not replace it. An owned anonymous link may
  // also have a `mode: 'link'` record for My links; that one is still sealed and replaceable by the word. Refused only
  // here, after every check a put to an unused id goes through, so an incomplete put cannot tell which ids are in use.
  if (isTeam) return reply(403, allowed, { error: 'word' })

  const madeAt = now()
  const expiresAt = new Date(madeAt + daysIn(env) * DAY).toISOString()
  // A replace keeps what this request does not send, so the owner and the word survive a plain word-only update.
  const nextEdit = fingerprint ?? kept?.customMetadata.edit ?? ''
  const nextOwner = owner ?? (signed ? signed.uid : undefined)
  await env.SHARES.put(name, bytes.buffer, {
    customMetadata: {
      edit: nextEdit,
      ...(nextOwner ? { owner: nextOwner } : {}),
      made: new Date(madeAt).toISOString(),
      expires: expiresAt,
    },
    httpMetadata: { contentType: 'application/octet-stream' },
  })
  // A signed put gives the link its My-links record, and any later put of a recorded link keeps it true — the same
  // expiry and word the bucket now holds. A team link's record is never touched here.
  if (env.RECORDS) {
    const record = await env.RECORDS.get(name)
    if (signed && !record) {
      await env.RECORDS.put(name, {
        ownerUid: signed.uid,
        mode: 'link',
        title: '',
        ...(nextEdit ? { wordDigest: nextEdit } : {}),
        blobName: name,
        createdAt: new Date(madeAt),
        updatedAt: new Date(madeAt),
        expiresAt: new Date(expiresAt),
      })
    } else if (record?.mode === 'link') {
      await env.RECORDS.put(name, { ...record, ...(nextEdit ? { wordDigest: nextEdit } : {}), updatedAt: new Date(madeAt), expiresAt: new Date(expiresAt) })
    }
  }
  return reply(kept ? 200 : 201, allowed, { id: name, expiresAt })
}
