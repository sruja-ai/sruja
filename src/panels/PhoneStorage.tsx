import { useWhereItLives } from './whereItLives.ts'

/** In view mode there is no editing row. The Library button carries a short cue and the sheet gives the full status. */
export function PhoneStorage() {
  const { said } = useWhereItLives()
  return (
    <span id="phone-storage" className="topbar__storage">
      {said.compact ?? said.words}
    </span>
  )
}
