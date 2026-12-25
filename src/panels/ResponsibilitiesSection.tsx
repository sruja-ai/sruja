import { Suspense } from 'react'
import { responsibilitiesOf } from '../model/responsibilities.ts'
import { useDiagram } from '../state/store.ts'
import { FoldingSection } from './FoldingSection.tsx'
import { lazyPart } from './lazyPart.ts'

const ResponsibilitiesEditor = lazyPart(() => import('./ResponsibilitiesEditor.tsx').then((part) => ({ default: part.ResponsibilitiesEditor })))

/** The section of Properties that says who is responsible for each aspect. Its content is fetched when the section is first open. */
export function ResponsibilitiesSection() {
  const count = useDiagram((state) => responsibilitiesOf(state.model.responsibilities).length)
  return (
    <FoldingSection title="Who is responsible" count={count} defaultOpen={count > 0}>
      <Suspense fallback={null}>
        <ResponsibilitiesEditor />
      </Suspense>
    </FoldingSection>
  )
}
