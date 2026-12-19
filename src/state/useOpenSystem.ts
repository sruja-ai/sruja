import { useMemo } from 'react'
import { useDiagrams, useDiagramsKept, useSystemsKept } from './diagrams.ts'

/** Returns the open diagram's system, or undefined for a standalone diagram. */
export function useOpenSystem() {
  const openId = useDiagrams((state) => state.id)
  const kept = useDiagramsKept()
  const systems = useSystemsKept()
  return useMemo(() => {
    const diagram = kept.find((item) => item.id === openId)
    return diagram && systems[diagram.systemId]
  }, [kept, systems, openId])
}
