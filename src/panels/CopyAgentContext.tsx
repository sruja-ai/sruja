import { CircleAlert, Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { copyText } from '../io/systemClipboard.ts'
import { IconButton } from './IconButton.tsx'

/** How long the Copy button says what came of the copy. */
const COPIED_FOR = 2000

/**
 * The Copy context for an agent action: one press gathers the recorded facts of what is on screen —
 * its owner, the joins at either end, the rules that apply, the decisions and what stands on a guess
 * — and puts them on the clipboard as plain text. `gather` is called only by the press, so the heavy
 * half of the gathering is fetched then and costs the page's opening nothing. Nothing is sent
 * anywhere; the clipboard is the whole of it, and what came of the copy is said where the press was.
 *
 * `words` draws it as a row action of a review card, with a short word beside the icon: there the icon
 * alone was taken for copying the question or for a duplicate (#977). The word begins the name a screen
 * reader gives, and hover says the whole of it. Without `words` it is the icon alone, as the block and
 * scenario panels have it.
 */
export function CopyAgentContext({
  gather,
  label = 'Copy context for an agent',
  words,
}: {
  gather: () => Promise<string | null>
  label?: string
  words?: string
}) {
  const [copying, setCopying] = useState<'idle' | 'copied' | 'refused'>('idle')

  useEffect(() => {
    if (copying === 'idle') return
    const timer = setTimeout(() => setCopying('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copying])

  const run = async () => {
    try {
      const text = await gather()
      setCopying(text === null ? 'refused' : (await copyText(text)) ? 'copied' : 'refused')
    } catch {
      setCopying('refused')
    }
  }

  // What the button is called follows what came of the press, so a screen reader hears it where the icon changed.
  const said = copying === 'copied' ? 'Copied the context for an agent' : copying === 'refused' ? 'The browser would not allow the copy' : label
  const icon = copying === 'copied' ? <Check size={16} /> : copying === 'refused' ? <CircleAlert size={16} /> : <Copy size={16} />
  return words === undefined ? (
    <IconButton label={said} onClick={() => void run()}>
      {icon}
    </IconButton>
  ) : (
    // The word stays as it is, so the row does not move; what came of the press is said by the icon and the name.
    <button type="button" className="finding__action" title={label} aria-label={said} onClick={() => void run()}>
      {icon}
      {words}
    </button>
  )
}
