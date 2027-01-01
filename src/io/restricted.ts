import { firebaseAuth, ownerOf } from './firebaseAuth.ts'
import { askShareService, isLinkMadeAt, newShareId } from './share.ts'
import { SHARE_ID } from './shareProtocol.ts'
import { askShareServiceFor, sharingOn, WAIT_READ, WAIT_SEND } from './shareRequest.ts'
import { pageStorage } from './storage.ts'
import { isRecord } from '../model/guards.ts'

export type Restricted = {
  id: string
  madeAt: string
  title: string
  version: number
  revision: number
  expiresAt: string
  days: 30 | 90 | 365
  readers: string[]
}

export async function restrictedEnabled(): Promise<boolean> {
  const who = firebaseAuth().current()
  if (!sharingOn() || !who?.hd || who.provider || who.sessionFailed) return false
  const config = await askShareService()
  return config.ok && config.value.restrictedLinks === true && ownerOf(who) === ownerOf(firebaseAuth().current())
}

function checkAccount(account: string | null) {
  if (!account || ownerOf(firebaseAuth().current()) !== account) throw new Error('Sign in again to continue.')
}

async function request(id: string, body?: object) {
  if (!sharingOn() || (id && !SHARE_ID.test(id))) throw new Error('Restricted sharing is unavailable.')
  const auth = firebaseAuth()
  const account = ownerOf(auth.current())
  const token = await auth.idToken()
  checkAccount(account)
  if (!token) throw new Error('Sign in with Google.')
  const response = await askShareServiceFor('/restricted' + (id ? '/' + id : ''), {
    method: body ? 'POST' : 'GET', cache: 'no-store', redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  }, body ? WAIT_SEND : WAIT_READ)
  if (typeof response === 'string' || !response.ok) throw new Error('Check your account and refresh the link details.')
  const result: unknown = await response.json()
  checkAccount(account)
  if (!isRecord(result)) throw new Error('Unexpected reply.')
  return result
}

function details(value: unknown, id?: string): Restricted {
  if (!isRecord(value) || typeof value.id !== 'string' || !SHARE_ID.test(value.id) || (id && value.id !== id)
    || typeof value.madeAt !== 'string' || !isLinkMadeAt(value.madeAt) || typeof value.title !== 'string'
    || typeof value.expiresAt !== 'string' || !isLinkMadeAt(value.expiresAt)
    || !Number.isSafeInteger(value.version) || !Number.isSafeInteger(value.revision)
    || ![30, 90, 365].includes(Number(value.days)) || !Array.isArray(value.readers)
    || !value.readers.every(email => typeof email === 'string')) throw new Error('Unexpected link details.')
  const { image: _picture, ...metadata } = value
  return metadata as Restricted
}

export function restrictedUrl(id: string) {
  if (!SHARE_ID.test(id)) throw new Error('Invalid link.')
  return location.origin + location.pathname + '#restricted=' + id
}

export async function restrictedList() {
  const { links } = await request('')
  if (!Array.isArray(links)) throw new Error('Cannot load restricted links.')
  return links.map(link => details(link))
}

export async function restrictedImage(id: string) {
  const { image, title, expiresAt, version } = await request(id)
  if (typeof version !== 'number' || typeof image !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(image)
    || typeof title !== 'string' || typeof expiresAt !== 'string' || !isLinkMadeAt(expiresAt)) throw new Error('Cannot open drawing.')
  return { image, title, expiresAt, version }
}

export async function restrictedChange(link: Restricted, action: 'add' | 'remove' | 'stop', emails: string[] = []) {
  const { id, madeAt, revision } = link
  const result = await request(id, { action, madeAt, revision, ...(action !== 'stop' && { emails }) })
  return action === 'stop' ? link : details(result, id)
}

export async function prepareRestricted() {
  const account = ownerOf(firebaseAuth().current())
  checkAccount(account)
  const { snapshot } = await import('./restrictedSnapshot.ts')
  const { diagramId, image, title, source } = await snapshot()
  checkAccount(account)
  const key = 'sruja:restricted:' + JSON.stringify([account, diagramId])
  const storage = pageStorage()
  const previous = storage.getItem(key)
  const target = previous ? (await restrictedList()).find(link => JSON.stringify([link.id, link.madeAt]) === previous) : undefined
  checkAccount(account)
  const id = target?.id ?? newShareId()
  return {
    image, title, target,
    async publish(days: Restricted['days']) {
      checkAccount(account)
      if (previous !== storage.getItem(key)) throw new Error('Reopen Share to check the destination.')
      const body = target ? { action: 'publish', madeAt: target.madeAt, revision: target.revision } : { action: 'create', source }
      let link: Restricted
      try {
        link = details(await request(id, { ...body, image, title, days }), id)
      } catch (error) {
        // A timeout can hide a successful publish. Read only this exact destination.
        checkAccount(account)
        const saved = await request(id)
        link = details(saved, id)
        if (saved.image !== image || link.title !== title || link.days !== days ||
          link.version !== (target?.version ?? 0) + 1 || link.revision !== (target?.revision ?? 0) + 1 ||
          (target && link.madeAt !== target.madeAt)) throw error
      }
      try {
        storage.setItem(key, JSON.stringify([id, link.madeAt]))
      } catch {
        // The owner can still manage the publication in My links.
      }
      return link
    },
  }
}
