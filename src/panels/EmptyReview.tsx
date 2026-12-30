import { useReactFlow } from '@xyflow/react'
import { MessageCircleQuestionMark } from 'lucide-react'
import type { ReactNode } from 'react'
import { revealTarget } from '../canvas/focus.ts'
import { useT } from '../i18n/useT.ts'
import { supportsTypeChange } from '../model/changeBlockType.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { useUi } from '../state/ui.ts'
import { emptyReview } from './reviewWords.ts'

/** A name-only sketch can have no questions because the type-specific checks cannot run yet. */
export function EmptyDiagramReview({ model, packs, ...status }: {
  model: Model
  packs: readonly PackManifest[]
  putAside: number
  answered: number
  canEdit: boolean
}) {
  const t = useT()
  const flow = useReactFlow()
  const block = status.canEdit && !status.answered && !status.putAside
    ? model.nodes.find(node => node.type === 'unclassified' && supportsTypeChange(node, packs))
    : undefined
  if (!block) return <EmptyReview text={emptyReview(model, status)} />

  const chooseType = () => {
    revealTarget(block.id, flow, model, { fromReview: true })
    useUi.getState().setTab('properties')
    requestAnimationFrame(() => document.getElementById('block-type')?.focus())
  }
  return (
    <EmptyReview text={t('empty.reviewTypeHint', { name: block.name })}>
      <button type="button" className="button" onClick={chooseType}>
        {t('quickAdd.setType')}
      </button>
    </EmptyReview>
  )
}

/** The review's empty state: what it says instead of the questions. */
export function EmptyReview({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <MessageCircleQuestionMark size={18} />
      </span>
      <p className="empty-state__text">{text}</p>
      {children}
    </div>
  )
}
