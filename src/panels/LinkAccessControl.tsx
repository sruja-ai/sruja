import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import type { AccessRequest } from '../io/linkAccess.ts'
import { LinkAccessOwner } from './LinkAccessOwner.tsx'
import { useLinkAccess } from './useLinkAccess.ts'
import type { LinkAccessState } from './useLinkAccess.ts'
import './link-access.css'

export function LinkAccess({ id, prepareOnRead, onManage, children }: {
  id: string
  prepareOnRead?: boolean
  onManage?: () => void
  children: (state: LinkAccessState, controls: ReactNode) => ReactNode
}) {
  const section = useRef<HTMLElement>(null)
  const beforeAccountChange = useCallback(() => {
    if (section.current?.contains(document.activeElement)) focusSheetClose(section.current)
  }, [])
  const state = useLinkAccess(id, prepareOnRead, beforeAccountChange)
  return children(state, state.uid ? <LinkAccessControl key={state.uid} state={state} sectionRef={section} onManage={onManage} /> : null)
}

function focusSheetClose(section: HTMLElement | null) {
  section?.closest('[role="dialog"]')?.querySelector<HTMLElement>('.dialog__header button')?.focus()
}

/** Shows the access the service disclosed to this account. With `onManage`, the owner gets the way to Link settings in place of the controls. */
export function LinkAccessControl({ state, sectionRef, onManage }: { state: LinkAccessState; sectionRef?: RefObject<HTMLElement | null>; onManage?: () => void }) {
  const heading = useId()
  const localSection = useRef<HTMLElement>(null)
  const section = sectionRef ?? localSection
  const { access, busy, trouble, retryable, change, retry } = state
  useEffect(() => {
    const element = section.current
    if (!busy && element && document.activeElement === element) {
      element.querySelector<HTMLElement>(trouble ? '[data-access-retry]' : '[data-access-next]')?.focus()
    }
  }, [access, busy, section, trouble])
  const keepFocus = () => section.current?.focus()
  const retryAccess = () => {
    focusSheetClose(section.current)
    retry()
  }
  const colleagueChange = (asked: AccessRequest) => {
    if (busy) return
    if ((asked.action === 'decline-invitation' && !access?.offeredBy) ||
        (asked.action === 'decline-ownership' && !access?.invitedBy && access?.part !== 'publisher') ||
        (asked.action === 'leave' && !access?.offeredBy)) focusSheetClose(section.current)
    else keepFocus()
    change(asked)
  }
  if (!trouble && (!access || (access.part === 'reader' && !access.offeredBy))) return null

  return (
    <section ref={section} tabIndex={-1} className="link-access" aria-labelledby={heading}>
      <h3 id={heading} className="link-access__heading">Link access</h3>
      {access?.part === 'owner' && onManage && (
        <p className="share__note link-access-settings">Manage who can publish in <button type="button" className="text-button" data-access-next onClick={onManage}>Link settings</button>.</p>
      )}
      {access?.part === 'owner' && access.owned && !onManage && <LinkAccessOwner owned={access.owned} busy={busy} change={change} />}
      {access?.invitedBy && (
        <div className="link-access__group">
          <p className="share__note">{access.invitedBy} invited you to publish updates to this link.</p>
          <AccessAnswer kind="invitation" busy={busy} change={colleagueChange} />
        </div>
      )}
      {access?.offeredBy && (
        <div className="link-access__group">
          <p className="share__note">{access.offeredBy} offered you ownership of this link.</p>
          <p className="share__note">As owner, you can publish and manage who publishes, the directory listing, channels and how long the link works. You can also stop the link.</p>
          <AccessAnswer kind="ownership" busy={busy} change={colleagueChange} />
        </div>
      )}
      {access?.part === 'publisher' && <LeavePublishing busy={busy} change={colleagueChange} />}
      {trouble && (
        <p className="share__note is-warning" role="status">
          {trouble}{' '}
          {retryable && <button type="button" className="text-button" data-access-retry onClick={retryAccess}>Try again</button>}
        </p>
      )}
      <span className="visually-hidden" role="status">{busy ? 'Checking link access…' : ''}</span>
    </section>
  )
}

function AccessAnswer({ kind, busy, change }: {
  kind: 'invitation' | 'ownership'
  busy: boolean
  change: (asked: AccessRequest) => void
}) {
  return (
    <div className="link-access__actions">
      <button type="button" className="button button--primary" data-access-next aria-disabled={busy} onClick={() => change({ action: `accept-${kind}` })}>
        Accept {kind}
      </button>
      <button type="button" className="button" aria-disabled={busy} onClick={() => change({ action: `decline-${kind}` })}>
        Decline {kind}
      </button>
    </div>
  )
}

function LeavePublishing({ busy, change }: { busy: boolean; change: (asked: AccessRequest) => void }) {
  const [confirm, setConfirm] = useState(false)
  const leave = useRef<HTMLButtonElement>(null)
  const focusKeep = useCallback((button: HTMLButtonElement | null) => { button?.focus() }, [])
  return (
    <div className="link-access__group">
      <p className="share__note">You can publish updates to this link.</p>
      <div className="link-access__actions">
        <button
          ref={leave} type="button" className="button" data-access-next aria-disabled={busy || confirm}
          onClick={() => { if (!busy && !confirm) setConfirm(true) }}
        >
          Leave publishing…
        </button>
      </div>
      {confirm && (
        <div className="link-access__group">
          <p className="share__note" role="status">Leave publishing? You keep your copy. If only named readers can open this link, you need to be one of them to open it again.</p>
          <div className="link-access__actions">
            <button type="button" className="button" ref={focusKeep} onClick={() => { leave.current?.focus(); setConfirm(false) }}>Keep publishing</button>
            <button type="button" className="button button--danger" onClick={() => { change({ action: 'leave' }); setConfirm(false) }}>Leave publishing</button>
          </div>
        </div>
      )}
    </div>
  )
}
