import { useUi } from '../state/ui.ts'
import { ShareForm } from './ShareForm.tsx'

/**
 * The sheet for sharing the open diagram as a link. Nothing is sent until a link is asked for. The
 * service calls and the state behind the sheet live in shareTeam.ts; this file draws the sheet.
 */

export function ShareDialog() {
  const open = useUi((state) => state.sharing)
  // Each time it opens, it starts again from what is known now.
  if (!open) return null
  return <ShareForm />
}
