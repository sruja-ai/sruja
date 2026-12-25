import { ArrowRight, Building2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { canLinkSystem, linkedSystemOf } from '../model/linkedSystems.ts'
import type { ModelNode } from '../model/types.ts'
import { useLinkedSystemNames } from '../state/linkedSystemNames.ts'
import { openLinkedSystem } from '../state/openLinkedSystem.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { FormSection } from './fields.tsx'
import { linkedSystemWords } from './linkedSystemWords.ts'
import './linked-system.css'

/** The published system of another team that a block stands for: what it is, and buttons to open, change and remove the link. */
export function LinkedSystemSection({ node }: { node: ModelNode }) {
  const link = useDiagram((state) => linkedSystemOf(state.model, node.id))
  if (link !== undefined) return <LinkedSystem key={link} block={node.id} link={link} />
  // Without a sign-in there is no directory to choose from.
  if (!canLinkSystem(node) || !firebaseAuth().available) return null
  return (
    <FormSection title="Another team’s system">
      <button type="button" className="button" data-link-system="" onClick={() => useUi.getState().setLinkingSystem(node.id)}>
        <Building2 size={14} aria-hidden="true" />
        Link to a published system
      </button>
    </FormSection>
  )
}

function LinkedSystem({ block, link }: { block: string; link: string }) {
  const state = useLinkedSystemNames()
  const opening = state.opening !== null
  const hasSignIn = firebaseAuth().available
  const { title, team, note, canOpen, canRetry } = linkedSystemWords(link, state, hasSignIn)
  const isUnchecked = state.unlisted[link] === null
  const { checkAccess, tryAgain } = state
  const section = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => void tryAgain(), [tryAgain, link])
  useEffect(() => {
    if (isUnchecked) void checkAccess(link)
  }, [isUnchecked, checkAccess, link])

  const remove = () => {
    const form = section.current?.closest('form')
    useDiagram.getState().setLinkedSystem(block, null)
    useUi.getState().toast('info', 'The block no longer stands for that system. The system itself is unchanged.')
    // The button that was pressed is gone, so the focus goes to the one that took its place.
    requestAnimationFrame(() => form?.querySelector<HTMLElement>('[data-link-system]')?.focus())
  }

  return (
    <FormSection title="Another team’s system">
      <div className="linked-system" ref={section}>
        {title !== undefined && (
          <p className="linked-system__name">
            {title}
            <span className="linked-system__team">{team}</span>
            <span className="linked-system__team">Declared dependency · Version {state.names[link]?.version}</span>
          </p>
        )}
        <div role="status">
          {note !== undefined && <p className="linked-system__note">{note}</p>}
        </div>
        <div className="linked-system__actions">
          {canOpen && (
            <button type="button" className="button" aria-disabled={opening} onClick={() => void openLinkedSystem(link, block)}>
              <ArrowRight size={14} aria-hidden="true" />
              {opening ? 'Opening…' : 'Open system'}
            </button>
          )}
          {canRetry && (
            <button type="button" className="button" onClick={() => void tryAgain()}>
              Try again
            </button>
          )}
          {hasSignIn && (
            <button type="button" className="button" data-link-system="" onClick={() => useUi.getState().setLinkingSystem(block)}>
              Change
            </button>
          )}
          <button type="button" className="button" onClick={remove}>
            Remove link
          </button>
        </div>
        <p className="linked-system__note">Files you save and team links keep this link, without the system’s name. Public links and pictures leave it out.</p>
      </div>
    </FormSection>
  )
}
