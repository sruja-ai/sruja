import { Check, CircleAlert, Link } from 'lucide-react'
import { useEffect, useState } from 'react'
import { copyText } from '../io/systemClipboard.ts'
import { useUi } from '../state/ui.ts'
import { IconButton } from './IconButton.tsx'

/** How long the button says what came of the copy. */
const COPIED_FOR = 2000

/**
 * The way to a link to one finding of the published version, which the card hands it ready made: one press puts it on the
 * clipboard and does nothing else. The link names the version and the finding by their ids alone, so nothing is published,
 * no access is given and no share is made by it. What came of the copy is said where the press was, and the focus stays on
 * the button, though the browser's fallback way of copying takes it to the page for a moment. `compact` draws it the size of
 * the row it stands in, beside a block a card about several things lists.
 */
export function CopyFindingLink({ link, label, compact = false }: { link: string; label: string; compact?: boolean }) {
  const [copying, setCopying] = useState<'idle' | 'copied' | 'refused'>('idle')

  useEffect(() => {
    if (copying === 'idle') return
    const timer = setTimeout(() => setCopying('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copying])

  const run = async () => {
    const focused = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null
    let ok = false
    try {
      ok = await copyText(link)
    } catch {
      ok = false
    }
    // The fallback selects a textarea on the body, which goes once it has copied: the focus goes back to the button.
    if (focused && focused.isConnected && document.activeElement === document.body) focused.focus()
    setCopying(ok ? 'copied' : 'refused')
    useUi.getState().toast(ok ? 'info' : 'error', ok ? 'Link copied. Nothing was sent.' : 'Could not copy the link. Your browser did not allow the copy.')
  }

  // What the button is called follows what came of the press, so a screen reader hears it where the icon changed.
  const said = copying === 'copied' ? 'Link copied' : copying === 'refused' ? 'The browser would not allow the copy of the link' : label
  const size = compact ? 14 : 16
  const icon = copying === 'copied' ? <Check size={size} /> : copying === 'refused' ? <CircleAlert size={size} /> : <Link size={size} />
  return compact ? (
    <button type="button" className="finding__row-action" aria-label={said} title={label} onClick={() => void run()}>
      {icon}
    </button>
  ) : (
    <IconButton label={said} onClick={() => void run()}>
      {icon}
    </IconButton>
  )
}
