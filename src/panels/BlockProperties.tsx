import { Suspense, useState } from 'react'
import { isConfirmed } from '../model/evidence.ts'
import { isFromPartialSource, isServiceSetting, isUnknownSetting } from '../model/serviceSettings.ts'
import type { JsonValue, ModelNode } from '../model/types.ts'
import { GENERAL_KIND } from '../packs/generalKind.ts'
import { defaultsOfNode, sectionKeyOf, sectionsOfNode } from '../packs/properties.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { EvidenceLine } from './EvidenceLine.tsx'
import { changeAndFocusField } from './fieldFocus.ts'
import { FormSection, PropertyField, type FieldState } from './fields.tsx'
import { lazyPart } from './lazyPart.ts'
import { BackToReviewSkip, ReviewBlockName } from './ReviewNavigation.tsx'
import { isSet } from './shared.ts'

const GeneralBlockNotice = lazyPart(() => import('./GeneralBlockNotice.tsx').then(({ GeneralBlockNotice }) => ({ default: GeneralBlockNotice })))

export function BlockProperties({ node, packs, reviewField }: {
  node: ModelNode
  packs: readonly PackManifest[]
  reviewField: string | undefined
}) {
  const { id } = node
  const [pendingInstances, setPendingInstances] = useState(false)
  const defaults = defaultsOfNode(packs, node.type)
  const { updateBlock, confirmEvidence } = useDiagram.getState()

  // An empty text or a cleared number means the property is not set, so it is taken away rather than stored as "" or null.
  const set = (key: string, value: JsonValue) => {
    const cleared = value === '' || value === null
    updateBlock(id, cleared ? { removeProps: [key] } : { props: { [key]: value } })
  }

  // A property left at its default is marked as such, and one that was changed can go back to it.
  const stateOf = (key: string): FieldState => {
    const stored = isServiceSetting(packs, node.type, key) || isFromPartialSource(node.evidence) ? node.props[key] !== undefined : isSet(node.props[key], defaults[key])
    return {
      automatic: defaults[key] !== undefined && !stored,
      onReset: stored ? () => updateBlock(id, { removeProps: [key] }) : undefined,
    }
  }

  return (
    <>
      {isKindOf(packs, node.type, GENERAL_KIND) && <Suspense fallback={null}><GeneralBlockNotice /></Suspense>}
      {/* The settings of the block's kind come first: a question points at them, and the links and
          the ownership below are filled in once, when the drawing is settled (spec 19, N.5). */}
      {sectionsOfNode(packs, node.type).map((section) => (
        <FormSection key={sectionKeyOf(section)} title={section.title}>
          {section.fields.map((field) => {
            const evidence = node.evidence?.[field.key]
            const setting = isServiceSetting(packs, node.type, field.key)
            const unknown = isUnknownSetting(packs, node, field.key)
            const confirmed = isConfirmed(evidence)
            const instances = setting && field.key === 'instances' && field.type === 'number'
            const canConfirm = !confirmed && !(instances && pendingInstances)
            const fieldState = stateOf(field.key)
            const reset = setting ? fieldState.onReset : undefined
            return (
              <div key={field.key} className="field-with-evidence" data-review-field={reviewField === field.key || undefined}>
                {reviewField === field.key && <ReviewBlockName name={node.name || node.id} />}
                <PropertyField
                  field={field}
                  value={node.props[field.key] ?? defaults[field.key]}
                  onChange={(value: JsonValue) => set(field.key, value)}
                  state={setting ? { automatic: fieldState.automatic, onNumberDraftChange: instances ? setPendingInstances : undefined } : fieldState}
                />
                {reviewField === field.key && <BackToReviewSkip />}
                {evidence && <EvidenceLine entry={evidence} what={field.label} onConfirm={setting ? undefined : () => confirmEvidence(id, field.key)} />}
                {unknown && <span className="field__hint">Unknown. The control shows the suggested default.</span>}
                {(setting || unknown) && (
                  <span className="evidence">
                    <button
                      type="button"
                      className="evidence__confirm evidence__confirm--setting"
                      aria-label={`Confirm ${field.label}`}
                      aria-disabled={!canConfirm}
                      onClick={() => { if (canConfirm) confirmEvidence(id, field.key) }}
                    >
                      {confirmed ? 'Confirmed' : 'Confirm this value'}
                    </button>
                    {reset && (
                      <button type="button" className="evidence__confirm evidence__confirm--setting" aria-label={`Reset ${field.label}`}
                        onClick={(event) => changeAndFocusField(event.currentTarget, reset)}>
                        Reset
                      </button>
                    )}
                  </span>
                )}
              </div>
            )
          })}
          {section.notice && <p className="form__notice">{section.notice}</p>}
        </FormSection>
      ))}
    </>
  )
}
