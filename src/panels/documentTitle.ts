import { useEffect } from 'react'
import { useDiagrams } from '../state/diagrams.ts'
import { useOpenSystem } from '../state/useOpenSystem.ts'

const MAX_TITLE_NAME_LENGTH = 60

function titleName(name: string): string {
  const line = name.replace(/\s+/g, ' ').trim()
  const characters = Array.from(line)
  return characters.length > MAX_TITLE_NAME_LENGTH ? characters.slice(0, MAX_TITLE_NAME_LENGTH).join('').trimEnd() + '…' : line
}

export function pageTitle(diagram: string | null, system: string | null, overview: boolean): string {
  const name = titleName(diagram ?? '')
  if (!name) return 'Sruja'
  const systemName = titleName(system ?? '')
  if (overview) return systemName ? `${systemName} Overview — Sruja` : 'Overview — Sruja'
  return systemName && systemName !== name ? `${name} · ${systemName} — Sruja` : `${name} — Sruja`
}

export function useDocumentTitle(ready: boolean, overview: boolean): void {
  const name = useDiagrams((state) => state.id ? state.name : null)
  const system = useOpenSystem()?.name
  useEffect(() => {
    document.title = pageTitle(ready ? name : null, system ?? null, overview)
  }, [ready, name, system, overview])
}
