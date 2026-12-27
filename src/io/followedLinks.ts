import type { SlackFinishOutcome } from './linkSlack.ts'
import type { TeamsFinishOutcome } from './linkTeams.ts'

/** What came of the links a page was reached by. */
export type Followed = {
  /** Whether a talk is to start once the diagram is on screen. */
  talk: boolean
  /** Whether a link opened a diagram: then nothing of a first visit is to stand in its place. */
  opened: boolean
  /** What came of the Slack connect a window Slack sent back finished, where the address carried one. */
  slack?: SlackFinishOutcome
  /** What came of the Microsoft Teams connect or account-binding callback, when `VITE_TEAMS_NOTIFY=1`. */
  teams?: TeamsFinishOutcome
}
