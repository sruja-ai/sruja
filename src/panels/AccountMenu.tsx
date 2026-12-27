import { UserRound } from 'lucide-react'
import { Suspense } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/share.ts'
import { signedInAs, useAccount } from '../state/account.ts'
import { lazyPart } from './lazyPart.ts'
import { Popover } from './Popover.tsx'
import { usePopover } from './popover.ts'

const AccountPanel = lazyPart(() => import('./AccountPanel.tsx').then((part) => ({ default: part.AccountPanel })))

/** The account button of the top bar and its sheet. Draws nothing in a build without sign-in or team links. */
export function AccountMenu() {
  return firebaseAuth().available && sharingOn() ? <AccountPopover /> : null
}

function AccountPopover() {
  const { account } = useAccount()
  const popover = usePopover()
  const email = signedInAs(account)?.email
  const isSignedOut = account.state === 'signed-out'
  // An unknown account keeps the room of "Sign in", unseen, until the browser has answered.
  const className = isSignedOut ? 'account is-signed-out' : account.state === 'unknown' ? 'account is-signed-out is-unknown' : 'account'
  return (
    <Popover
      popover={popover}
      className={className}
      label={isSignedOut ? 'Sign in' : email ? `Account: ${email}` : 'Account'}
      sheetName={isSignedOut ? 'Sign in' : 'Account'}
      icon={isSignedOut || account.state === 'unknown' ? 'Sign in' : email ? <span className="account__initial" aria-hidden="true">{email[0]!.toUpperCase()}</span> : <UserRound size={16} />}
    >
      <AccountPage onDone={popover.close} />
    </Popover>
  )
}

/** What the account sheet holds, which a narrow window shows as a page of More. */
export function AccountPage({ onDone }: { onDone: () => void }) {
  const { account, checkAgain } = useAccount()
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <AccountPanel account={account} checkAgain={checkAgain} onDone={onDone} />
    </Suspense>
  )
}
