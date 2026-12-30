import { useT } from '../i18n/useT.ts'
import { suggestedBlockType } from '../model/suggestedBlockType.ts'
import { useDiagram } from '../state/store.ts'

type Props = {
  name: string
  nodeId?: string
  choose: (type: string) => void
}

/** Only a strong match interrupts the blank canvas. In Properties a choice is staged for Apply. */
export function TypeSuggestions({ name, nodeId, choose }: Props) {
  const t = useT()
  const packs = useDiagram(state => state.packs)
  const edges = useDiagram(state => nodeId ? state.model.edges : undefined)
  const hint = suggestedBlockType(name, packs, nodeId && edges ? { id: nodeId, edges } : undefined)
  if (!hint) return null
  if (!nodeId) {
    if (hint.confidence !== 'high') return null
    const entry = hint.choices[0]!
    return (
      <button type="button" id="quick-add-suggestion" className="quick-add__suggestion" onClick={() => choose(entry.type)}>
        {t('quickAdd.useType', { type: entry.label })}
      </button>
    )
  }
  return (
    <div className="type-suggestions" role="group" aria-label={t('quickAdd.possibleTypes')}>
      <span className="field__hint">{t('quickAdd.possibleTypes')}</span>
      {hint.choices.map(entry => (
        <button key={entry.type} type="button" className="quick-add__suggestion" onClick={() => choose(entry.type)}>
          {entry.label}
        </button>
      ))}
    </div>
  )
}
