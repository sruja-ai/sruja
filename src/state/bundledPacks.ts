import { useEffect, useState } from 'react'
import { packRegistry } from '../packs/appRegistry.ts'
import type { PackManifest } from '../packs/types.ts'

/**
 * Every pack this copy of the app has that can be used, whether or not the diagram runs with it, or null until they
 * have arrived. For a surface that speaks of a pack that is switched off, which the packs the diagram runs with cannot
 * say: it asks the registry for them, so opening it fetches the bundled packs when nothing else has.
 */
export function useBundledPacks(): readonly PackManifest[] | null {
  const [packs, setPacks] = useState<readonly PackManifest[] | null>(null)
  useEffect(() => {
    let gone = false
    void packRegistry.list().then((listed) => {
      if (!gone) setPacks(listed.flatMap((entry) => (entry.pack ? [entry.pack] : [])))
    })
    return () => {
      gone = true
    }
  }, [])
  return packs
}
