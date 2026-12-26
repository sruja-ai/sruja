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
 */
export function CopyAgentContext({ gather, label = 'Copy context for an agent' }: { gather: () => Promise<string | null>; label?: string }) {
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

  return (
    <IconButton
      label={copying === 'copied' ? 'Copied the context for an agent' : copying === 'refused' ? 'The browser would not allow the copy' : label}
      onClick={() => void run()}
    >
      {copying === 'copied' ? <Check size={16} /> : copying === 'refused' ? <CircleAlert size={16} /> : <Copy size={16} />}
    </IconButton>
  )
}
