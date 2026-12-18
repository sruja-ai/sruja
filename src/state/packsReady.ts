import { useEffect, useState } from 'react'
import { packRegistry } from '../packs/appRegistry.ts'
import { besidesCore } from '../packs/registry.ts'
import { keptSaved, useDiagrams } from './diagrams.ts'
import type { StoredDiagram } from '../io/storage.ts'

/** Whether any kept diagram lists a pack besides core, so the registry's loading is worth waiting for. A browser that runs on core alone never fetches the bundled packs. */
export function listsBundledPacks(diagrams: readonly StoredDiagram[]): boolean {
  return diagrams.some((diagram) => besidesCore(diagram.model.packs).length > 0)
}

let ready = false
const arrived = new Set<() => void>()

/**
 * Whether the bundled packs have all arrived — the one signal every surface that says a count
 * shares, so none keeps a number another has outgrown (the PR #135 review caught the drill-in
 * markers keeping theirs). The registry is asked to load only when a kept diagram lists a pack
 * besides core — a browser that runs on core alone never fetches them — and once everything is
 * here, it is here for good, so a surface mounted later reads the answer without asking again.
 */
export function usePacksReady(): boolean {
  const listing = useDiagrams((state) => state.listing)
  const [isReady, setReady] = useState(ready)
  useEffect(() => {
    const notify = () => setReady(true)
    arrived.add(notify)
    return () => {
      arrived.delete(notify)
    }
  }, [])
  useEffect(() => {
    if (ready) return
    if (!listsBundledPacks(keptSaved(listing).diagrams)) return
    let gone = false
    void packRegistry.whenLoaded().then(() => {
      if (gone || ready) return
      ready = true
      for (const notify of arrived) notify()
    })
    return () => {
      gone = true
    }
  }, [listing])
  return isReady
}
