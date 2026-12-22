import { commentDate } from './commentDate.ts'

/** When a comment was written, as a local date and time. A stored value that is not a timestamp is shown as it stands. */
export function CommentTime({ at }: { at: string }) {
  const written = commentDate(at)
  if (written === null) return <span className="comments__when">{at}</span>
  return (
    <time className="comments__when" dateTime={at}>
      {written}
    </time>
  )
}
