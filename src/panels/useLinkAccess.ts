import { useEffect, useRef, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { changeLinkAccess, fetchLinkAccess } from '../io/teamAccess.ts'
import type { AccessRequest, LinkAccess } from '../io/linkAccess.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import { withToken } from '../io/withToken.ts'
import { forgetTeamLinkRecord } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { rememberLinkPublishBase } from './linkPublishBase.ts'

type AccessState = {
  id: string
  uid: string
  access: LinkAccess | null
  busy: boolean
  trouble: string | null
  retryable: boolean
  denied?: boolean
  remaining?: Extract<AccessRequest, { action: 'invite' | 'offer' }>
}

export type LinkAccessState = Omit<AccessState, 'id' | 'uid'> & {
  uid: string | null
  change: (asked: AccessRequest) => void
  retry: () => void
}

const EMPTY = { access: null, busy: false, trouble: null, retryable: false }

type Refused = Extract<Awaited<ReturnType<typeof fetchLinkAccess>>, { ok: false }>

function accessTrouble(refused: Refused, asked?: AccessRequest): Pick<AccessState, 'trouble' | 'retryable'> {
  const { reason, status } = refused
  if (reason === 'readers-full') return { trouble: shareRefusalReason(reason, 'open'), retryable: false }
  if (status === 409 && asked?.action === 'remove-reader') return { trouble: 'That reader is no longer on the list.', retryable: true }
  if (status === 400 && asked?.action === 'add-reader') return { trouble: 'Use a teammate’s email in your Workspace, different from your own.', retryable: false }
  if (status === 404 && !asked) return { trouble: null, retryable: false }
  if (status === 404) return { trouble: 'This link has stopped working.', retryable: true }
  if (status === 409) return { trouble: 'That invitation or offer is no longer open.', retryable: true }
  if (status === 401) return { trouble: 'Sign in again to check access.', retryable: true }
  if (status === 403) return { trouble: 'You can’t make that change to this link.', retryable: true }
  if (reason === 'often') return { trouble: 'Too many changes just now. Wait a moment and try again.', retryable: true }
  if (reason === 'full') return { trouble: 'A team link can have up to 20 publishers and invitations in all.', retryable: false }
  if (status === 400) {
    const hasAddress = asked && 'email' in asked
    return {
      trouble: hasAddress ? 'Check the teammate’s email address. Use an address other than your own and sign in with a verified email.' : 'Use a Workspace sign-in with a verified email to make this change.',
      retryable: false,
    }
  }
  return { trouble: 'Could not check access with the share service.', retryable: true }
}

export function needsReader(owned: LinkAccess['owned'], address: string): boolean {
  const email = address.trim().toLowerCase()
  return owned?.audience === 'named' && email !== '' &&
    !owned.readers.some((reader) => reader.email === email) &&
    !owned.publishers.some((publisher) => publisher.accepted && publisher.email === email)
}

/**
 * Follows access for one link and one account. Only the newest request of the current session may commit.
 * `prepareOnRead` is false for the Publish sheet, which already has a published base: reading access fetches none, and
 * drops the kept one when this account may no longer publish.
 */
export function useLinkAccess(id: string | null, prepareOnRead = true, beforeAccountChange?: () => void): LinkAccessState {
  const auth = firebaseAuth()
  const uid = auth.current()?.hd ? auth.current()?.uid ?? null : null
  const [state, setState] = useState<AccessState | null>(null)
  const run = useRef<(asked?: AccessRequest, confirmed?: LinkAccess | null, retrying?: boolean) => void>(() => {})

  useEffect(() => {
    if (!id || !auth.available) return
    let session = 0
    let person: string | null | undefined
    let busy = false
    let live = true
    let prepareAcceptedBase = false

    run.current = (asked, confirmed, retrying) => {
      if (!live || !person || (busy && asked)) return
      const current = person
      const diagram = useDiagrams.getState().id
      const at = ++session
      const isCurrent = () => live && at === session && auth.current()?.uid === current && useDiagrams.getState().id === diagram
      busy = true
      setState((previous) => ({
        ...(previous?.uid === current && previous.id === id ? previous : EMPTY), id, uid: current, busy: true, trouble: null, retryable: false, remaining: undefined,
      }))
      void (async () => {
        let token = ''
        const invitation = asked?.action === 'invite' || asked?.action === 'offer' ? asked : null
        const grant = invitation && needsReader(confirmed?.owned, invitation.email)
          ? { action: 'add-reader', email: invitation.email } as const : null
        let added = retrying ? confirmed : null
        const reply = await withToken<LinkAccess | null>(async (word) => {
          token = word
          if (!isCurrent()) return { ok: false, reason: 'no-answer' }
          if (grant) {
            const first = await changeLinkAccess(id, grant, word)
            if (!isCurrent() || !first.ok) return first
            added = first.value
          }
          return asked ? changeLinkAccess(id, asked, word) : fetchLinkAccess(id, word)
        }) ?? { ok: false, reason: 'word', status: 401 } as const
        if (!isCurrent()) return
        if (!reply.ok && reply.reason !== 'restricted') {
          busy = false
          if (added && invitation) {
            const kind = invitation.action === 'invite' ? 'invitation' : 'ownership offer'
            const outcome = reply.status && reply.status < 500 ? 'was refused' : 'could not be confirmed'
            setState({
              id, uid: current, access: added, busy, retryable: true, remaining: invitation,
              trouble: `Added ${invitation.email} as a reader. The ${kind} ${outcome}.`,
            })
            return
          }
          const trouble = accessTrouble(reply, grant ?? asked)
          setState((previous) => ({
            ...(previous ?? EMPTY), ...trouble, id, uid: current, busy: false, ...(reply.status === 404 ? { access: null } : {}),
          }))
          return
        }

        if (!reply.ok || !reply.value) {
          busy = false
          forgetTeamLinkRecord(id, current)
          // An empty answer confirms that leaving also ended the right to open the link, so there is nothing to try again.
          setState({
            ...EMPTY, id, uid: current, denied: true, retryable: !reply.ok,
            trouble: reply.ok ? 'You left this link. Only its named readers can open it now. Your copy is still here.' : shareRefusalReason('restricted', 'open'),
          })
          return
        }
        const { value } = reply
        if (asked?.action === 'leave') forgetTeamLinkRecord(id, current)
        const accepted = asked?.action === 'accept-invitation' || asked?.action === 'accept-ownership'
        prepareAcceptedBase ||= accepted
        const mayPublish = value.part === 'owner' || value.part === 'publisher'
        // The open Publish sheet has just withdrawn its button, so no later press is left to drop the base and end the offer.
        if (!mayPublish && !prepareOnRead) forgetTeamLinkRecord(id, current)
        const prepared = !mayPublish || (!prepareOnRead && !prepareAcceptedBase) ||
          await rememberLinkPublishBase(id, diagram, current, token, isCurrent, prepareAcceptedBase)
        if (!isCurrent()) return
        if (prepared) prepareAcceptedBase = false
        busy = false
        setState({
          id, uid: current, access: value, busy,
          trouble: prepared ? null : 'Could not read the published version this copy came from.',
          retryable: !prepared,
        })
      })()
    }

    const follow = () => {
      if (!live) return
      const who = auth.current()
      const next = who?.hd ? who.uid : null
      if (next === person) return
      if (person) beforeAccountChange?.()
      person = next
      ++session
      busy = false
      prepareAcceptedBase = false
      setState(null)
      if (next) run.current()
    }
    follow()
    const unsubscribe = auth.whenChanged(follow)
    return () => {
      live = false
      unsubscribe()
    }
  }, [auth, beforeAccountChange, id, prepareOnRead])

  const visible: Omit<AccessState, 'id' | 'uid'> = state !== null && state.id === id && state.uid === uid ? state : EMPTY
  return {
    ...visible, uid,
    change: (asked) => run.current(asked, visible.access),
    retry: () => run.current(visible.remaining, visible.access, Boolean(visible.remaining)),
  }
}
