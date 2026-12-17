import { MessageCircleQuestionMark } from 'lucide-react'

/** The review's empty state: what it says instead of the questions. */
export function EmptyReview({ text }: { text: string }) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <MessageCircleQuestionMark size={18} />
      </span>
      <p className="empty-state__text">{text}</p>
    </div>
  )
}
