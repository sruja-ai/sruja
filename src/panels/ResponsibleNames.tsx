import { responsibilityLines } from '../model/responsibilities.ts'
import type { Responsibility } from '../model/types.ts'

/** Who is responsible for each aspect of a diagram, one line each. Nothing where nobody is named. */
export function ResponsibleNames({ responsibilities }: { responsibilities: readonly Responsibility[] | undefined }) {
  const lines = responsibilityLines(responsibilities)
  if (lines.length === 0) return null
  return (
    <ul className="responsible-names" aria-label="Who is responsible">
      {lines.map((line, at) => (
        <li key={at}>{line}</li>
      ))}
    </ul>
  )
}
