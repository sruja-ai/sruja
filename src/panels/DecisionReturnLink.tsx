import { useDiagram } from '../state/store.ts'
import { useDecisionPopover } from '../canvas/decisionPopoverState.ts'

/** Return-to-connection link loaded lazily so DecisionsSection stays tiny at startup (#1125). */
export function DecisionReturnLink() {
  const edgeReturn = useDecisionPopover((state) => state.edgeReturn)
  const edges = useDiagram((state) => state.model.edges)
  if (!edgeReturn || !edges.some((one) => one.id === edgeReturn.edgeId && one.from === edgeReturn.from && one.to === edgeReturn.to)) return null
  return (
    <button type="button" className="link-button decisions__return" onClick={() => useDecisionPopover.getState().requestReturn()}>
      Return to connection
    </button>
  )
}
