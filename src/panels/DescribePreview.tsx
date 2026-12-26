import { BlockIcon } from '../canvas/icons.tsx'
import { core } from '../packs/core/manifest.ts'

/** The kinds a thing can be said to be: the core's own, without the annotations. */
const KINDS = core.palette.filter((entry) => !entry.baseOnly && entry.type !== 'note' && entry.type !== 'group')

/** The mark that shows how deep a line sits, said once for each step. */
const KIND_MARK = '· '

/**
 * One thing of a system said in words, its kind beside it, and every kind to change it to. Shown by the sheets that
 * guess the kinds from names before anything is drawn, so a guess can be changed while it is still only words.
 * An outline's first choice is the guess itself; a flowchart's boxes have no depth to mark.
 */
export function DescribePreview({
  lines,
  overrides,
  onKind,
  outline = true,
}: {
  lines: { name: string; kind: string; depth: number }[]
  overrides: readonly string[]
  onKind: (at: number, kind: string) => void
  outline?: boolean
}) {
  return (
    <ul className="describe__kinds">
      {lines.map((line, at) => {
        const kind = overrides[at] || line.kind
        const said = KINDS.find((one) => one.type === kind)
        const guess = KINDS.find((one) => one.type === line.kind)?.label ?? line.kind
        return (
          <li key={at} className="describe__kind">
            <span className="describe__kind-name">
              {KIND_MARK.repeat(line.depth)}
              {line.name}
            </span>
            {said && <BlockIcon icon={said.icon} />}
            <select
              id={`describe-kind-${at}`}
              className="describe__kind-select"
              aria-label={`Kind of ${line.name}`}
              value={outline ? (overrides[at] ?? '') : kind}
              onChange={(event) => onKind(at, event.target.value)}
            >
              {outline && <option value="">{guess} (guessed)</option>}
              {KINDS.filter((one) => outline || one.type !== 'unclassified').map((one) => (
                <option key={one.type} value={one.type}>
                  {one.type === 'unclassified' ? 'Decide later' : one.label}
                </option>
              ))}
            </select>
          </li>
        )
      })}
    </ul>
  )
}
