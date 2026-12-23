import { useEffect, useRef, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { AccessRequest, LinkAccess } from '../io/linkAccess.ts'
import { forgetTeamLinkRecord } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { askLinkAccess } from './linkAccessRequest.ts'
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
        const heard = await askLinkAccess(id, asked, confirmed ?? null, retrying === true, isCurrent)
        if (!heard || !isCurrent()) return
        const { answer, token } = heard
        const { isDone, trouble, retryable, remaining } = answer
        if (answer.denied || (isDone && !answer.access)) {
          busy = false
          forgetTeamLinkRecord(id, current)
          // An empty answer confirms that leaving also ended the right to open the link, so there is nothing to try again.
          setState({
            ...EMPTY, id, uid: current, denied: true, retryable: !isDone,
            trouble: isDone ? 'You left this link. Only its named readers can open it now. Your copy is still here.' : trouble,
          })
          return
        }
        if (!answer.access) {
          busy = false
          setState((previous) => ({
            ...(previous ?? EMPTY), trouble, retryable, remaining, id, uid: current, busy, ...(answer.access === null ? { access: null } : {}),
          }))
          return
        }
        const value = answer.access
        if (isDone && asked?.action === 'leave') forgetTeamLinkRecord(id, current)
        const accepted = isDone && (asked?.action === 'accept-invitation' || asked?.action === 'accept-ownership')
        prepareAcceptedBase ||= accepted
        const mayPublish = value.part === 'owner' || value.part === 'publisher'
        // The open Publish sheet has just withdrawn its button, so no later press is left to drop the base and end the offer.
        if (!mayPublish && !prepareOnRead) forgetTeamLinkRecord(id, current)
        const prepared = !mayPublish || (!prepareOnRead && !prepareAcceptedBase) ||
          await rememberLinkPublishBase(id, diagram, current, token, isCurrent, prepareAcceptedBase)
        if (!isCurrent()) return
        if (prepared) prepareAcceptedBase = false
        busy = false
        const isUnprepared = !prepared && trouble === null
        setState({
          id, uid: current, access: value, busy, remaining,
          trouble: isUnprepared ? 'Could not read the published version this copy came from.' : trouble,
          retryable: isUnprepared || retryable,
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
