import { Play } from 'lucide-react'
import { useMemo } from 'react'
import { playableOf, present } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** The way into a presentation: one button on the canvas whenever a flow has something to play. */
export function PlayButton() {
  const model = useDiagram((state) => state.model)
  const flowId = useUi((state) => state.flowId)
  const playable = useMemo(() => playableOf(model), [model])
  // The flow open in the Flows tab is the one played, when it has steps.
  const chosen = playable.find((flow) => flow.id === flowId) ?? playable[0]
  if (!chosen) return null

  const label = playable.length === 1 ? `Play "${chosen.name}"` : `Play "${chosen.name}". ${playable.length} flows can be played, and the Flows tab picks another.`
  return (
    <button type="button" className="canvas-play" title={label} aria-label={label} onClick={() => present(chosen.id)}>
      <Play size={16} aria-hidden="true" />
      <span>{chosen.name}</span>
      {playable.length > 1 && <span className="canvas-play__count">{playable.length}</span>}
    </button>
  )
}
