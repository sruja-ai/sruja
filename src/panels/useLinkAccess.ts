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
  if (reason === 'restricted') return { trouble: shareRefusalReason(reason, 'open'), retryable: true }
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

/**
 * Follows access for one link and one account. Only the newest request of the current session may commit.
 * `prepareOnRead` is false for the Publish sheet, which already has a published base: reading access fetches none, and
 * drops the kept one when this account may no longer publish.
 */
export function useLinkAccess(id: string | null, prepareOnRead = true, beforeAccountChange?: () => void): LinkAccessState {
  const auth = firebaseAuth()
  const uid = auth.current()?.hd ? auth.current()?.uid ?? null : null
  const [state, setState] = useState<AccessState | null>(null)
  const run = useRef<(asked?: AccessRequest) => void>(() => {})

  useEffect(() => {
    if (!id || !auth.available) return
    let session = 0
    let person: string | null | undefined
    let busy = false
    let live = true
    let prepareAcceptedBase = false

    run.current = (asked) => {
      if (!live || !person || (busy && asked)) return
      const current = person
      const diagram = useDiagrams.getState().id
      const at = ++session
      const isCurrent = () => live && at === session && auth.current()?.uid === current
      busy = true
      setState((previous) => ({
        ...(previous?.uid === current && previous.id === id ? previous : EMPTY), id, uid: current, busy: true, trouble: null, retryable: false,
      }))
      void (async () => {
        let token = ''
        const reply = await withToken<LinkAccess | null>(async (word) => {
          token = word
          if (!isCurrent()) return { ok: false, reason: 'no-answer' }
          return asked ? changeLinkAccess(id, asked, word) : fetchLinkAccess(id, word)
        }) ?? { ok: false, reason: 'word', status: 401 } as const
        if (!isCurrent()) return
        if (!reply.ok) {
          busy = false
          const trouble = accessTrouble(reply, asked)
          const isShutOut = reply.reason === 'restricted'
          if (isShutOut) forgetTeamLinkRecord(id, current)
          setState((previous) => ({
            ...(previous ?? EMPTY), ...trouble, id, uid: current, busy: false, ...(isShutOut || (reply.status === 404 && !asked) ? { access: null } : {}),
          }))
          return
        }

        const { value } = reply
        if (asked?.action === 'leave') forgetTeamLinkRecord(id, current)
        if (value === null) {
          busy = false
          setState({ ...EMPTY, id, uid: current, trouble: 'You left this link. Only its named readers can open it now. Your copy is still here.' })
          return
        }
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

  const visible = state !== null && state.id === id && state.uid === uid ? state : EMPTY
  return { ...visible, uid, change: (asked) => run.current(asked), retry: () => run.current() }
}
