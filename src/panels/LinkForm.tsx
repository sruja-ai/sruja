import { ArrowUpDown } from 'lucide-react'
import { Suspense, type CSSProperties } from 'react'
import { useReactFlow } from '@xyflow/react'
import { revealTarget } from '../canvas/focus.ts'
import { requestRemoval } from '../canvas/remove.ts'
import { hasRecordedRetries } from '../io/lostRetryEvidence.ts'
import { describeConnection, interactionOf } from '../model/connections.ts'
import { DEFAULT_INTERACTION } from '../model/connections.ts'
import { joinsLikeBlock } from '../model/groups.ts'
import { DEFAULT_LINE, LINE_STYLES, lineOf } from '../model/lines.ts'
import type { JsonValue, LineStyle, ModelNode, Props } from '../model/types.ts'
import { defaultsOfEdge, sectionKeyOf, sectionsOfEdge } from '../packs/properties.ts'
import type { PropField } from '../packs/types.ts'
import { BackToReviewSkip, ReviewReturn } from './ReviewNavigation.tsx'
import { useUi } from '../state/ui.ts'
import { useDiagram } from '../state/store.ts'
import { FormSection, PropertyField } from './fields.tsx'
import { DesignQuestions, RetryReview } from './RetryReview.tsx'
import { EvidenceLine } from './EvidenceLine.tsx'
import { DecisionsSection } from './DecisionsSection.tsx'
import { ExternalLinksSection } from './ExternalLinksSection.tsx'
import { OpenQuestions } from './OpenQuestions.tsx'
import { CommentsSection } from './CommentsSection.tsx'
import type { FieldState } from './fields.tsx'
import { IconButton } from './IconButton.tsx'
import { DeleteButton } from './DeleteButton.tsx'
import { editableConnectionField, isSet } from './shared.ts'
import { lazyPart } from './lazyPart.ts'

const SlowDependency = lazyPart(() => import('./SlowDependency.tsx').then(part => ({ default: part.SlowDependency })))

export function LinkForm({ id }: { id: string }) {
  const reviewField = useUi(state => state.reviewField)
  const edge = useDiagram((state) => state.model.edges.find((candidate) => candidate.id === id))
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const flow = useReactFlow()
  if (!edge) return null

  // What a connection does is read from what is stored, or from the call type a file written earlier has. Left at that, it is shown as a default.
  const defaults: Props = { ...defaultsOfEdge(packs), interaction: DEFAULT_INTERACTION }
  const { updateConnection, updateEdge, setEdgeLayout, confirmEvidence } = useDiagram.getState()
  const hasManualRoute = Boolean(model.edgeLayout?.[id])
  const nameOf = (blockId: string) => model.nodes.find((node) => node.id === blockId)?.name ?? blockId
  const shown = (key: string) => (key === 'interaction' ? interactionOf(edge) : (edge.props[key] ?? defaults[key]))

  // Two blocks with the same name are told apart by their ids.
  const named = new Map<string, number>()
  for (const node of model.nodes) named.set(node.name, (named.get(node.name) ?? 0) + 1)
  const shownAs = (node: ModelNode) => ((named.get(node.name) ?? 0) > 1 ? `${node.name} (${node.id})` : node.name)
  // A connection cannot join a block to itself, so the block at the other end is not offered, and neither is anything that cannot be joined, such as a note.
  const others = (not: string) => model.nodes.filter((node) => node.id !== not && joinsLikeBlock(node))

  const set = (key: string, value: JsonValue) => {
    const cleared = value === '' || value === null
    updateConnection(id, cleared ? {} : { [key]: value }, cleared ? [key] : [])
  }
  const stateOf = (key: string): FieldState => ({
    automatic: defaults[key] !== undefined && !isSet(edge.props[key], defaults[key]),
    onReset: isSet(edge.props[key], defaults[key]) ? () => updateConnection(id, {}, [key]) : undefined,
  })
  const sentence = describeConnection(edge, nameOf(edge.from), nameOf(edge.to))

  return (
    <form className="form" onSubmit={(event) => event.preventDefault()}>
      {/* A finding opened these properties: the way back to it stands at the top, over the fields as they scroll. */}
      {reviewField !== undefined && <ReviewReturn />}
      <header className="form__header">
        <span className="form__icon form__icon--link" style={{ '--block': 'var(--accent)' } as CSSProperties}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <path d="M3.5 9h11M11 5.5 14.5 9 11 12.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="form__heading">
          <span className="form__kind">Connection</span>
          <button type="button" className="form__id form__id--button" onClick={() => revealTarget(id, flow, model)}>
            {nameOf(edge.from)} → {nameOf(edge.to)}
          </button>
        </div>
      </header>

      <OpenQuestions targetId={id} />
      <Suspense fallback={null}>
        <SlowDependency key={id} edge={edge} route={[nameOf(edge.from), nameOf(edge.to)].join(' → ')} />
      </Suspense>
      {edge.evidence?.[''] && <EvidenceLine entry={edge.evidence['']} what="the connection itself" onConfirm={() => confirmEvidence(id, '')} />}
      <FormSection title="Joins">
        <div className="link-ends">
          <label className="field">
            <span className="field__label">From</span>
            <select id="connection-from" className="text-input" value={edge.from} onChange={(event) => updateEdge(id, { from: event.target.value })}>
              {others(edge.to).map((node) => (
                <option key={node.id} value={node.id}>
                  {shownAs(node)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">To</span>
            <select id="connection-to" className="text-input" value={edge.to} onChange={(event) => updateEdge(id, { to: event.target.value })}>
              {others(edge.from).map((node) => (
                <option key={node.id} value={node.id}>
                  {shownAs(node)}
                </option>
              ))}
            </select>
          </label>
          <span className="link-ends__swap">
            <IconButton label="Swap the two ends" onClick={() => updateEdge(id, { from: edge.to, to: edge.from })}>
              <ArrowUpDown size={16} />
            </IconButton>
          </span>
        </div>
        {/* There is no one rule for which way an arrow points, so the connection says what it means, in a sentence. */}
        <p className="form__notice">{sentence}.</p>
        <PropertyField field={LABEL_FIELD} value={edge.label ?? ''} onChange={(value) => updateEdge(id, { label: String(value) })} />
      </FormSection>

      {sectionsOfEdge(packs, edge, model).map((section) => (
        <FormSection key={sectionKeyOf(section)} title={section.title}>
          {section.fields.map((field) => {
            const evidence = edge.evidence?.[field.key]
            // A missing count is shown empty, not as 0, so that entering 0 is an edit that records it.
            const retryCount = field.key === 'retries' && field.type === 'number'
            return (
              <div key={field.key} className="field-with-evidence" data-review-field={reviewField === field.key || undefined}>
                <PropertyField
                  field={editableConnectionField(field)}
                  value={retryCount && !hasRecordedRetries(edge) ? null : shown(field.key)}
                  onChange={(value: JsonValue) => set(field.key, value)}
                  state={retryCount ? undefined : stateOf(field.key)}
                />
                {reviewField === field.key && <BackToReviewSkip />}
                {retryCount && <RetryReview key={id} edge={edge} />}
                {evidence && (!retryCount || !evidence.certainty) && <EvidenceLine entry={evidence} what={field.label} onConfirm={() => confirmEvidence(id, field.key)} />}
              </div>
            )
          })}
          {section.notice && <p className="form__notice">{section.notice}</p>}
        </FormSection>
      ))}

      <DesignQuestions key={edge.id} target={edge} />
      <CommentsSection target={edge.id} about={edge.id} />
      <DecisionsSection target={edge.id} />
      <ExternalLinksSection target={{ kind: 'connection', id }} />

      <FormSection title="Appearance">
        <PropertyField
          field={LINE_FIELD}
          value={lineOf(edge)}
          // The usual way of drawing is left out of the file, so choosing it takes the key away again.
          onChange={(value) => updateEdge(id, { line: value === DEFAULT_LINE ? null : (value as LineStyle) })}
          state={{ automatic: edge.line === undefined, onReset: edge.line !== undefined && edge.line !== DEFAULT_LINE ? () => updateEdge(id, { line: null }) : undefined }}
        />
        {hasManualRoute && (
          <div className="form__row">
            <button type="button" className="button button--quiet" onClick={() => setEdgeLayout(id, null)}>
              Reset route
            </button>
          </div>
        )}
      </FormSection>

      <DeleteButton label="Delete connection" onDelete={() => requestRemoval([], [id])} />
    </form>
  )
}

/** The line of a connection, as a property the inspector can edit. These are the app's, not a pack's. */
const LINE_FIELD: PropField = { key: 'line', label: 'Line', type: 'enum', options: LINE_STYLES, hint: 'How the line runs between the two blocks.' }
const LABEL_FIELD: PropField = { key: 'label', label: 'Label', type: 'text', hint: 'A few words on the connection, such as what it carries.' }
