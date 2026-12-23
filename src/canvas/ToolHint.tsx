import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/**
 * What the next click or drag of the tool in use does, floating over the canvas near the work instead of standing in the
 * line under it: a word of it in the line stretched that line onto a second row, and the stretch moved every block on
 * the canvas in the middle of a connect. It takes no pointer events, so it never stands between the tool and the canvas.
 */
export function ToolHint() {
  const tool = useUi((state) => state.tool)
  const linkFrom = useUi((state) => state.linkFrom)
  const linkFromName = useDiagram((state) => (linkFrom === null ? null : (state.model.nodes.find((node) => node.id === linkFrom)?.name ?? linkFrom)))

  if (tool === 'connect') {
    return (
      <div className="tool-hint" role="status">
        {linkFromName
          ? `Link from ${linkFromName}: click another block to join it, or choose one with the arrow keys and press Enter. Esc gives up.`
          : 'Connect: click the block the link starts from, or choose it with the arrow keys and press Enter. Esc to finish.'}
      </div>
    )
  }
  if (tool === 'box') {
    return (
      <div className="tool-hint" role="status">
        Box select: drag on empty canvas. Hold Space to pan.
      </div>
    )
  }
  return null
}
