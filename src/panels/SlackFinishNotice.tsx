import { useEffect, useRef, useState } from 'react'
import { finishSlackConnect, slackFinishOutcome, type SlackFinishHandoff, type SlackFinishOutcome } from '../io/linkSlack.ts'
import { withToken } from '../io/withToken.ts'
import { Dialog } from './Dialog.tsx'
import { SignInButtons } from './SignInButtons.tsx'
import { slackFinishWords } from './versionReviewSlack.ts'

type Props = {
  outcome: SlackFinishOutcome
  onOutcome: (next: SlackFinishOutcome) => void
  onClose: () => void
}

/**
 * What the window Slack sent back shows once the owner's session has finished the connect: the workspace, or why none was
 * connected. With nobody signed in it offers the sign-in, and finishes again as the owner. It decides nothing and sends no message.
 */
export function SlackFinishNotice({ outcome, onOutcome, onClose }: Props) {
  const [finishing, setFinishing] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const finishAgain = async (handoff: SlackFinishHandoff) => {
    if (finishing) return
    setFinishing(true)
    const reply = await withToken((token) => finishSlackConnect(handoff.link, handoff.code, handoff.state, token))
    if (!mounted.current) return
    setFinishing(false)
    onOutcome(slackFinishOutcome(reply, handoff))
  }
  return (
    <Dialog title="Connect Slack to Sruja" onClose={onClose}>
      <p className="dialog__text" role="status">{finishing ? 'Finishing Slack connection…' : slackFinishWords(outcome)}</p>
      {outcome.kind === 'signed-out' && !finishing && <SignInButtons googleOnly then={() => void finishAgain(outcome.handoff)} />}
      <div className="dialog__actions">
        <button type="button" className="button" onClick={onClose}>Close window</button>
      </div>
    </Dialog>
  )
}
