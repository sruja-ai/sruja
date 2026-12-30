import { Suspense, type ComponentProps } from 'react'
import { lazyPart } from './lazyPart.ts'
import type { TypeSuggestions } from './TypeSuggestions.tsx'

const Suggestions = lazyPart(() => import('./TypeSuggestions.tsx').then(part => ({ default: part.TypeSuggestions })))

/** An unavailable suggestion must never block naming a block or choosing its type manually. */
export function TypeHints(props: ComponentProps<typeof TypeSuggestions>) {
  return (
    <Suspense fallback={null}>
      <Suggestions {...props} renderUnavailable={() => null} />
    </Suspense>
  )
}
