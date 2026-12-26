import type { ReviewDelta } from '../io/reviewDelta.ts'

/** What changed between two states of a diagram, in named groups. An empty group is left out. */
export function DeltaGroups({ delta }: { delta: ReviewDelta }) {
  const groups: { title: string; lines: string[] }[] = [
    { title: 'New questions', lines: delta.questions.new },
    { title: 'Unverified: a retry count is no longer recorded', lines: delta.questions.unverified },
    { title: 'Questions no longer asked', lines: delta.questions.resolved },
    { title: 'Blocks added', lines: delta.additions.map((name) => `${name} added`) },
    { title: 'Blocks removed', lines: delta.removals.map((name) => `${name} removed`) },
    { title: 'Renamed', lines: delta.renames.map((pair) => `${pair.from} is now ${pair.to}`) },
    { title: 'Connections', lines: delta.connections },
    { title: 'Settings retyped', lines: delta.propertyEdits },
    { title: 'Ownership', lines: delta.ownership },
    { title: 'Rules and policies', lines: delta.ruleChanges },
  ]
  return (
    <ul className="review-changes__groups">
      {groups
        .filter((group) => group.lines.length > 0)
        .map((group) => (
          <li key={group.title}>
            <strong>{group.title}</strong>
            <ul>
              {group.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </li>
        ))}
    </ul>
  )
}
