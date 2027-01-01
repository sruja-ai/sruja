import { useMemo } from 'react'
import { assumptionCount } from '../canvas/factState.ts'
import type { Model } from '../model/types.ts'
import { useUi } from '../state/ui.ts'

export function AssumptionToggle({ model }: { model: Model }) {
  const count = useMemo(() => assumptionCount(model, true), [model])
  const shown = useUi(state => state.showAssumptions)
  if (!count) return null
  return (
    <label className="review__assumptions">
      <input name="showAssumptions" type="checkbox" checked={shown} onChange={event => useUi.setState({ showAssumptions: event.target.checked })} />
      Show assumptions on {count} {count === 1 ? 'item' : 'items'}
    </label>
  )
}
