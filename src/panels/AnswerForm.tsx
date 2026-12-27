import { useEffect, useRef } from 'react'
import type { Question } from '../rules/engine.ts'
import { questionKey } from '../rules/engine.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { answerEffect } from './answerEffect.ts'
import { TextAreaField, TextField } from './fields.tsx'

/** The form that answers a question with a comment. The words stay in the review's store until they are saved or cancelled. */
export function AnswerForm({ question }: { question: Question }) {
  const key = questionKey(question)
  const draft = useUi((state) => state.reviewDrafts[key])
  const remembered = useUi((state) => state.author)
  const words = draft?.words ?? ''
  const who = draft?.who ?? remembered
  const form = useRef<HTMLDivElement>(null)

  // Only when the form opens, so the focus is not pulled back from the name or the buttons on a later render.
  useEffect(() => {
    form.current?.querySelector('textarea')?.focus()
  }, [])

  const write = (next: { words?: string; who?: string }) =>
    useUi.getState().setReviewDraft(key, { words, who, ...next, answering: true })
  // Read from the fields: a tap in Firefox does not blur them before the click.
  const typed = () => ({
    words: form.current?.querySelector('textarea')?.value ?? words,
    who: form.current?.querySelector('input')?.value ?? who,
  })

  const save = () => {
    const said = typed().words.trim()
    const author = typed().who.trim()
    if (said === '') return
    useDiagram.getState().addComment(key, author === '' ? 'Someone' : author, said)
    useUi.getState().setAuthor(author)
    useUi.getState().setReviewDraft(key, undefined)
  }

  const cancel = () => {
    const given = typed()
    useUi.getState().setReviewDraft(key, undefined)
    if (given.words.trim() === '') return
    useUi.getState().toast('info', 'Answer discarded.', {
      action: { label: 'Undo', run: () => useUi.getState().setReviewDraft(key, { ...given, answering: true }) },
    })
  }

  return (
    // Each keystroke is kept, because the fields hand their words over only on blur and Escape would drop them.
    <div className="finding__answer-form" ref={form} onInput={() => write(typed())}>
      <TextAreaField label="The answer" value={words} placeholder="The decision, for the design notes" hint={answerEffect(question)} onChange={(said) => write({ words: said })} />
      <TextField label="Your name" value={who} placeholder="Who is answering" onChange={(said) => write({ who: said })} />
      <div className="finding__answer-actions">
        <button type="button" className="link-button" onClick={save}>
          Save answer
        </button>
        <button type="button" className="link-button" onClick={cancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}
