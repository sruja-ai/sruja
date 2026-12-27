import { useEffect, useRef, useState } from 'react'
import { canUseTeamLinks, firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import type { LinkAccess, LinkAccessChange } from '../io/linkAccess.ts'
import { forgetTeamLinkRecord } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { askLinkAccess } from './linkAccessRequest.ts'
import { rememberLinkPublishBase } from './linkPublishBase.ts'

type AccessState = {
  id: string
  /** The sign-in this belongs to, from `ownerOf`. */
  signIn: string
  access: LinkAccess | null
  busy: boolean
  trouble: string | null
  retryable: boolean
  denied?: boolean
  /** The service rejected the audience shown. Publish needs a fresh answer before it can send again. */
  audienceUnconfirmed?: boolean
  /** What was shown is withdrawn until the service has said who has access. */
  checking?: boolean
}

export type LinkAccessState = Omit<AccessState, 'id' | 'signIn'> & {
  /** Null when this account cannot use team links. */
  uid: string | null
  signIn: string | null
  change: (asked: LinkAccessChange) => void
  retry: (reason?: 'access-lost' | 'audience-changed') => void
}

const EMPTY = { access: null, busy: false, trouble: null, retryable: false }

/**
 * Follows access for one link and one account. Only the newest request of the current session may commit.
 * `prepareOnRead` is false for the Publish sheet, which already has a published base: reading access fetches none, and
 * drops the kept one when this account may no longer publish.
 */
export function useLinkAccess(id: string | null, prepareOnRead = true, beforeAccountChange?: () => void): LinkAccessState {
  const auth = firebaseAuth()
  const account = auth.current()
  const uid = canUseTeamLinks(account) ? account.uid : null
  const signIn = uid === null ? null : ownerOf(account)
  const [state, setState] = useState<AccessState | null>(null)
  const run = useRef<(asked?: LinkAccessChange, shown?: LinkAccess | null, reason?: Parameters<LinkAccessState['retry']>[0]) => void>(() => {})

  useEffect(() => {
    if (!id || !auth.available) return
    let session = 0
    let uid = ''
    let person: string | null | undefined
    let busy = false
    let live = true
    let prepareAcceptedBase = false

    run.current = (asked, shown, reason) => {
      if (!live || !person || (busy && asked)) return
      const current = uid
      const signIn = person
      const diagram = useDiagrams.getState().id
      const at = ++session
      const isCurrent = () => live && at === session && ownerOf(auth.current()) === signIn && useDiagrams.getState().id === diagram
      busy = true
      setState((previous) => {
        if (reason === 'access-lost') return { ...EMPTY, id, signIn, busy: true, denied: true, checking: true }
        if (reason === 'audience-changed') return { ...EMPTY, id, signIn, busy: true, audienceUnconfirmed: true }
        const before = previous?.signIn === signIn && previous.id === id ? previous : EMPTY
        return { ...before, id, signIn, busy: true, trouble: null, retryable: false, checking: before.access === null && before.trouble !== null }
      })
      const withdraw = () => {
        if (isCurrent()) setState({ ...EMPTY, id, signIn, busy: true, checking: true })
      }
      void (async () => {
        const heard = await askLinkAccess(id, current, asked, shown ?? null, isCurrent, withdraw, !prepareOnRead)
        if (!heard || !isCurrent()) return
        const { answer, token } = heard
        const { isDone, trouble, retryable } = answer
        if (answer.denied || (isDone && !answer.access)) {
          busy = false
          forgetTeamLinkRecord(id, current)
          // An empty answer confirms that leaving also ended the right to open the link, so there is nothing to try again.
          setState({
            ...EMPTY, id, signIn, denied: true, retryable: !isDone,
            trouble: isDone ? 'You left this link. Only its named readers can open it now. Your copy is still here.' : trouble,
          })
          return
        }
        if (!answer.access) {
          busy = false
          setState((previous) => ({
            ...(previous ?? EMPTY), trouble, retryable, id, signIn, busy, checking: false, ...(answer.access === null ? { access: null } : {}),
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
        setState((previous) => {
          const audienceUnconfirmed = previous?.audienceUnconfirmed === true && (value.owned?.audience ?? value.audience) === undefined
          return {
            id, signIn, access: value, busy, audienceUnconfirmed,
            trouble: isUnprepared ? 'Could not read the published version this copy came from.' :
              trouble ?? (audienceUnconfirmed ? 'Could not check access with the share service.' : null),
            retryable: isUnprepared || audienceUnconfirmed || retryable,
          }
        })
      })()
    }

    const follow = () => {
      if (!live) return
      const who = auth.current()
      const next = canUseTeamLinks(who) ? ownerOf(who) : null
      if (next === person) return
      if (person) beforeAccountChange?.()
      person = next
      uid = who?.uid ?? ''
      ++session
      busy = false
      prepareAcceptedBase = false
      setState(null)
      if (next) run.current()
    }
    follow()
    const unsubscribe = auth.whenChanged(follow)
    // Publish stays open while the latest version opens as another diagram. An answer asked for before that is dropped, so it is asked for again.
    const unsubscribeDiagram = useDiagrams.subscribe((now, before) => {
      if (busy && now.id !== before.id) run.current()
    })
    return () => {
      live = false
      unsubscribe()
      unsubscribeDiagram()
    }
  }, [auth, beforeAccountChange, id, prepareOnRead])

  const visible: Omit<AccessState, 'id' | 'signIn'> = state !== null && state.id === id && state.signIn === signIn ? state : EMPTY
  return {
    ...visible, uid, signIn,
    change: (asked) => run.current(asked, visible.access),
    retry: (reason) => run.current(undefined, undefined, reason),
  }
}
