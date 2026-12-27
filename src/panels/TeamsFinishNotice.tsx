import { useEffect, useRef, useState } from 'react'
import { finishTeamsBind, finishTeamsConnect, teamsFinishOutcome, type TeamsFinishOutcome } from '../io/linkTeams.ts'
import type { TeamsFinishHandoff } from '../io/teamsFinishAddress.ts'
import { withToken } from '../io/withToken.ts'
import { Dialog } from './Dialog.tsx'
import { SignInButtons } from './SignInButtons.tsx'
import { teamsFinishWords } from './versionReviewTeams.ts'

type Props = {
  outcome: TeamsFinishOutcome
  onOutcome: (next: TeamsFinishOutcome) => void
  onClose: () => void
}

/** Displays the outcome of finishing a Microsoft Teams installation or account-binding callback. */
export function TeamsFinishNotice({ outcome, onOutcome, onClose }: Props) {
  const [finishing, setFinishing] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const finishAgain = async (handoff: TeamsFinishHandoff) => {
    if (finishing) return
    setFinishing(true)
    const reply = await withToken<{ tenantId: string } | { bound: true }>((token) =>
      handoff.purpose === 'connect'
        ? finishTeamsConnect(handoff.link, handoff.code, handoff.state, token)
        : finishTeamsBind(handoff.link, handoff.code, handoff.state, token),
    )
    if (!mounted.current) return
    setFinishing(false)
    onOutcome(teamsFinishOutcome(reply, handoff))
  }
  return (
    <Dialog title="Connect Microsoft Teams to Sruja" onClose={onClose}>
      <p className="dialog__text" role="status">{finishing ? 'Finishing Microsoft Teams verification…' : teamsFinishWords(outcome)}</p>
      {outcome.kind === 'signed-out' && !finishing && <SignInButtons googleOnly then={() => void finishAgain(outcome.handoff)} />}
      <div className="dialog__actions">
        <button type="button" className="button" onClick={onClose}>Close window</button>
      </div>
    </Dialog>
  )
}
