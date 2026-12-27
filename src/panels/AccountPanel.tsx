import { useEffect, useRef, useState } from 'react'
import { firebaseAuth, ownerOf } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import type { Account } from '../state/account.ts'
import { useUi } from '../state/ui.ts'
import type { LibraryPlace } from '../state/uiSheets.ts'
import { keepDialogFocus } from './keepDialogFocus.ts'
import { scrollMessageIntoView } from './scrollMessageIntoView.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { useSignOut } from './useSignOut.ts'

/** What the account sheet says. The top bar shows it in a sheet of its own, and a narrow window shows it as a page of More. */
export function AccountPanel({ account, checkAgain, onDone }: { account: Account; checkAgain: () => void; onDone: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dialog = panel.current?.closest<HTMLElement>('[role="dialog"]')
    const focused = document.activeElement
    // The panel can load after the sheet opened. Focus that has moved on by then stays where it is.
    if (dialog && !dialog.contains(focused) && (focused === document.body || dialog.parentElement?.contains(focused))) dialog.focus()
  }, [])

  return (
    <div className="account__panel" ref={panel}>
      {account.state === 'signed-in' ? (
        <SignedInRows key={ownerOf(account.who)} who={account.who} onDone={onDone} />
      ) : account.state === 'signed-out' ? (
        <SignedOut />
      ) : account.state === 'unreachable' ? (
        <p className="share__note is-warning" role="alert">
          We could not check whether you are signed in. Check the connection.{' '}
          <button type="button" className="text-button" ref={keepDialogFocus} onClick={checkAgain}>
            Try again
          </button>
        </p>
      ) : (
        <p className="share__note" role="status">Checking your sign-in…</p>
      )}
      <p className="share__note account__backup">
        Signing in does not back up your diagrams. They stay in this browser unless you save them to a file or share them.
      </p>
    </div>
  )
}

function SignedOut() {
  // Loads Firebase before the press. A browser can block a sign-in window that opens long after it.
  useEffect(() => firebaseAuth().whenChanged(() => {}), [])
  return (
    <>
      <p className="popover__text">Sign in to make and open team links, and to see your links on any device.</p>
      <SignInButtons />
    </>
  )
}

function SignedInRows({ who, onDone }: { who: SignedIn; onDone: () => void }) {
  const unseen = useUi((state) => state.unseenWatched)
  const [trouble, setTrouble] = useState<string | null>(null)
  const { signingOut, signOut } = useSignOut(setTrouble)

  const openLibrary = (event: React.MouseEvent<HTMLElement>, place: LibraryPlace) => {
    // The row goes away with the sheet. The Library gives the focus back to what had it, so the sheet's button has it first.
    event.currentTarget.closest('.popover-anchor')?.querySelector<HTMLButtonElement>('button')?.focus()
    useUi.getState().setLibrary(true, place)
    onDone()
  }

  return (
    <div className="account__signed-in" ref={keepDialogFocus}>
      <div className="share__account">
        <span className="share__account-name">Signed in as {who.email ?? who.uid}</span>
        {who.hd && <span className="share__badge share__badge--team">Workspace {who.hd}</span>}
      </div>
      {who.provider !== 'unknown' && (
        <p className="share__note">Signs in with {who.hasBothProviders ? 'Google and GitHub' : who.provider === 'github' ? 'GitHub' : 'Google'}</p>
      )}
      {who.sessionFailed && !who.hd && (
        <p className="share__note is-warning">
          {who.provider === 'unknown'
            ? 'We could not finish checking your account, so team links stay off. Check your connection, then reload the page.'
            : 'We could not confirm your account, so team links stay off. Open My links to try again.'}
        </p>
      )}
      <ul className="more">
        <li>
          <button type="button" className="more__row" onClick={(event) => openLibrary(event, 'my-links')}>
            <span className="menu__label">My links</span>
          </button>
        </li>
        <li>
          <button type="button" className="more__row" onClick={(event) => openLibrary(event, 'watching')}>
            <span className="more__text">
              <span className="menu__label">Watched links</span>
              {unseen > 0 && <span className="menu__hint">{unseen} with a version you have not seen</span>}
            </span>
          </button>
        </li>
        <li>
          <button type="button" className="more__row" aria-disabled={signingOut} onClick={() => void signOut()}>
            <span className="menu__label">{signingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </li>
      </ul>
      {trouble !== null && <p className="share__note is-warning" role="alert" ref={scrollMessageIntoView}>{trouble}</p>}
    </div>
  )
}
