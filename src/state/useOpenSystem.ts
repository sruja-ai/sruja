import { useMemo } from 'react'
import { keptSaved, useDiagrams } from './diagrams.ts'

/** Returns the open diagram's system, or undefined when no diagram is open or it is standalone. */
export function useOpenSystem() {
  const openId = useDiagrams((state) => state.id)
  const listing = useDiagrams((state) => state.listing)
  return useMemo(() => {
    // Avoid reading storage before startup adopts the open diagram (which would run an undeferred migration backup).
    if (openId === '') return undefined
    const saved = keptSaved(listing)
    const diagram = saved.diagrams.find((item) => item.id === openId)
    return diagram && saved.systems[diagram.systemId]
  }, [listing, openId])
}
