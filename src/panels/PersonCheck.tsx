import { useEffect, useRef, useState } from 'react'
import { personCheck } from '../io/personCheck.ts'
import type { PersonCheck as CheckApi } from '../io/personCheck.ts'
import { resolvedTheme, systemPrefersDark } from '../state/theme.ts'
import { useUi } from '../state/ui.ts'

/** The Cloudflare proof-of-person check widget, rendered where the share service requires one. */
export function PersonCheck({ site, onProof, askAgain, action }: { action?: string; site: string; onProof: (proof: string | null) => void; askAgain: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const loaded = useRef<CheckApi | null>(null)
  const widget = useRef<string | null>(null)
  const [couldNotLoad, setCouldNotLoad] = useState(false)

  useEffect(() => {
    const at = holder.current
    if (!at) return
    let live = true
    const theme = resolvedTheme(useUi.getState().theme, systemPrefersDark()) === 'dark' ? 'dark' : 'light'
    void personCheck()
      .then((check) => {
        if (!live) return
        loaded.current = check
        // With nothing to show for a while, or when the check itself goes wrong, there is no proof to send.
        // Cloudflare can still call back after the check is taken off the page, so a late answer is dropped.
        const answer = (proof: string | null) => { if (live) onProof(proof) }
        const compact = action === 'drawing' && at.clientWidth < 300
        widget.current = check.render(at, { sitekey: site, ...(compact && { size: 'compact' }), ...(action && { action }), theme, callback: answer, 'expired-callback': () => answer(null), 'error-callback': () => answer(null) })
      })
      .catch(() => {
        if (live) setCouldNotLoad(true)
      })
    return () => {
      live = false
      if (loaded.current && widget.current !== null) loaded.current.remove(widget.current)
    }
  }, [site, onProof, action])

  // A proof was used: the check is made again, and says so when there is another.
  useEffect(() => {
    if (askAgain > 0 && loaded.current && widget.current !== null) loaded.current.reset(widget.current)
  }, [askAgain])

  return couldNotLoad ? (
    <p className="share__note is-warning" role="status">
      The check that a person is here could not be loaded. Check the connection, close or cancel this, then try again.
    </p>
  ) : (
    <div className="share__check" ref={holder} />
  )
}
