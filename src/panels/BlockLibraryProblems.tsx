/** How many problems are listed before the rest are counted. */
const SHOWN = 6

/** The problems of a block library, or nothing when it has none. */
export function BlockLibraryProblems({ title, problems }: { title: string; problems: readonly string[] }) {
  if (problems.length === 0) return null
  const rest = problems.length - SHOWN
  return (
    <div className="form__notice is-warning" role="alert">
      <p>{title}</p>
      <ul className="block-library__lines">
        {problems.slice(0, SHOWN).map((problem) => <li key={problem}>{problem}</li>)}
        {rest > 0 && <li>{rest} more.</li>}
      </ul>
    </div>
  )
}
