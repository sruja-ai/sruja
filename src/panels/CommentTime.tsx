import { commentDate, relativeCommentDate } from './commentDate.ts'

/** Either the exact words, or how long ago with the exact local date and time as its accessible name. `now` is the moment the list holding this stamp was heard. A stored value that is not a timestamp is shown as it stands. */
export function CommentTime({ at, relative, now }: { at: string; relative?: false; now?: number } | { at: string; relative: true; now: number }) {
  const written = commentDate(at)
  if (written === null) return <span className="comments__when">{at}</span>
  const said = relative === true ? relativeCommentDate(at, now) : null
  return (
    <time className="comments__when" dateTime={at} aria-label={said !== null ? written : undefined}>
      {said !== null ? said : written}
    </time>
  )
}
