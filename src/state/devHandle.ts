import { overlapsOf } from '../model/overlaps.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/**
 * Puts the stores on `globalThis.sruja`, but only in a development build, so the app can be looked
 * into from the browser console and driven by automated checks, which can also ask what sits on
 * top of what. A production build leaves it out.
 */
export function exposeStoresInDevelopment(): void {
  if (!import.meta.env.DEV) return
  Object.assign(globalThis, {
    sruja: { diagram: useDiagram, diagrams: useDiagrams, ui: useUi, overlaps: () => overlapsOf(useDiagram.getState().model) },
  })
}
