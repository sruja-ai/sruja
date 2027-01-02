import { Bell } from 'lucide-react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/share.ts'
import { signedInAs, useAccount } from '../state/account.ts'
import { useUi } from '../state/ui.ts'
import { IconButton } from './IconButton.tsx'
import { inboxButtonLabel } from './inboxButtonLabel.ts'
import type { LibraryNews } from './nameButtonLabel.ts'

/**
 * The bell of the top bar: the one way into the inbox, counting the versions that wait for the signed-in account's
 * review and the discussions that wait for it. Watched-link news stays on the Library buttons. Draws nothing signed out.
 */
export function InboxButton({ news }: { news: LibraryNews }) {
  const { account } = useAccount()
  if (!firebaseAuth().available || !sharingOn() || signedInAs(account) === null) return null
  const waiting = news.reviews + news.discussions
  return (
    <IconButton label={inboxButtonLabel(waiting)} hasPopup="dialog" onClick={() => useUi.getState().setInbox(true)}>
      <Bell size={16} aria-hidden="true" />
      {waiting > 0 && <span className="icon-button__count" aria-hidden="true">{waiting > 9 ? '9+' : waiting}</span>}
    </IconButton>
  )
}
