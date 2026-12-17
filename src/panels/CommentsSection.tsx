import { Pencil, Trash } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { questionsAbout, questionKey, runRules } from '../rules/engine.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { FoldingSection, TextAreaField, TextField } from './fields.tsx'
import { IconButton } from './IconButton.tsx'

/**
 * The comments pinned to one block or connection, at the end of its properties: what has been said,
 * each with who wrote it and when, and a box to say more. The name of whoever comments is typed once
 * and remembered by this browser; nothing says an author is who they say. One undo step for adding,
 * changing or taking a comment away — the store sees to that.
 */

/** When a comment was written, shortly: "13 Dec, 10:15". */
function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function CommentsSection({ target, about }: { target: string; about?: string }) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  // The questions this block or connection is asked, so that the answers given to them are read here
  // beside it too (spec 15): an answer lives on its card in the review, and beside what it answers.
  const answeredHere = useMemo(() => {
    if (about === undefined) return []
    const included = runRules(model, packs, { includeDismissed: true })
    return questionsAbout(included, about).map((question) => questionKey(question))
  }, [model, packs, about])
  // Shallow, so that the list is not rebuilt to a new array on every look at the store.
  const comments = useDiagram(useShallow((state) => (state.model.comments ?? []).filter((comment) => comment.target === target || answeredHere.includes(comment.target))))
  const remembered = useUi((state) => state.author)
  const { addComment, updateComment, removeComment } = useDiagram.getState()
  // The words of the comment being changed, and which one it is. Nothing is being changed while it is null.
  const [changing, setChanging] = useState<string | null>(null)
  const [words, setWords] = useState('')
  // What the box to say more holds. Both are wanted: the file names whoever wrote a comment.
  const [who, setWho] = useState(remembered)
  const [text, setText] = useState('')

  const add = () => {
    if (text.trim() === '') return
    addComment(target, who.trim() === '' ? 'Someone' : who.trim(), text.trim())
    useUi.getState().setAuthor(who.trim())
    setText('')
  }

  return (
    <FoldingSection title="Comments" count={comments.length} defaultOpen={comments.length > 0}>
      <section className="comments" aria-label="Comments">
      {comments.length > 0 && (
        <ul className="comments__list">
          {comments.map((comment) => (
            <li key={comment.id} className="comments__row">
              <span className="comments__meta">
                <span className="comments__author">{comment.author}</span>
                <span className="comments__when">{when(comment.at)}</span>
              </span>
              {changing === comment.id ? (
                <>
                  <TextAreaField label="The words" value={words} onChange={setWords} />
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      if (words.trim() !== '') updateComment(comment.id, words.trim())
                      setChanging(null)
                    }}
                  >
                    Keep these words
                  </button>
                </>
              ) : (
                <>
                  <p className="comments__words">{comment.text}</p>
                  <span className="comments__actions">
                    <IconButton
                      label={`Change these words of ${comment.author}`}
                      onClick={() => {
                        setChanging(comment.id)
                        setWords(comment.text)
                      }}
                    >
                      <Pencil size={14} />
                    </IconButton>
                    <IconButton label={`Take this comment away from ${comment.author}`} onClick={() => removeComment(comment.id)}>
                      <Trash size={14} />
                    </IconButton>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="comments__add">
        <TextField label="Your name" value={who} placeholder="Who is saying this" onChange={setWho} />
        <TextAreaField label="What is worth saying?" value={text} placeholder="Words that stay with the drawing, in up to 500 characters" onChange={setText} />
        <button type="button" className="link-button" onClick={add}>
          Add the comment
        </button>
      </div>
    </section>
    </FoldingSection>
  )
}
