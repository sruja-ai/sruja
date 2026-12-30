import { Suspense } from 'react'
import type { ComponentProps } from 'react'
import { lazyPart } from './lazyPart.ts'

const DecisionCheckCoveragePart = lazyPart(() => import('./DecisionCheckCoveragePart.tsx').then((part) => ({ default: part.DecisionCheckCoveragePart })))

/** The review's section on the bound decisions of a drawing (#1124). Its content is fetched when a binding is first shown. */
export function DecisionCheckCoverage(props: ComponentProps<typeof DecisionCheckCoveragePart>) {
  return (
    <Suspense fallback={null}>
      <DecisionCheckCoveragePart {...props} />
    </Suspense>
  )
}
