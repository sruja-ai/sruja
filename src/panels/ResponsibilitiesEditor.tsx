import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { RESPONSIBILITY_LIMIT, RESPONSIBILITY_TEXT_LIMIT, responsibilitiesOf, responsibilityLines, responsibilityText } from '../model/responsibilities.ts'
import type { Responsibility } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useEditingLocked } from '../state/editingLock.ts'
import { IconButton } from './IconButton.tsx'

const SUGGESTED_ASPECTS = ['security', 'cost', 'reliability', 'data', 'operations']
/** The place of an entry that is not in the list yet. */
const NEW = -1

/** The list of who is responsible for each aspect, and the form that changes it. It is information only: nothing here gives anyone rights, and no question reads it. */
export function ResponsibilitiesEditor() {
  const saved = useDiagram((state) => state.model.responsibilities)
  const locked = useEditingLocked()
  const list = useMemo(() => responsibilitiesOf(saved), [saved])
  // The form of an entry belongs to the list it was opened from: after an undo, the same place may hold another entry.
  // `opening` is the key of the form: a new one for each opening, so no form starts with the text of another.
  const [form, setForm] = useState<{ at: number; saved: unknown; opening: number; blocked?: boolean } | null>(null)
  const openings = useRef(0)
  const hasUnsavedText = useRef(false)
  const page = useRef<HTMLDivElement>(null)
  const focusNext = useRef<string | null>(null)
  const id = useId()
  const addId = `${id}-add`
  /** The control that stands for an entry: its Change button, or the first field of its form while that is open. */
  const changeId = (at: number) => (at === NEW ? addId : `${id}-change-${at}`)
  const isOpen = (at: number) => form?.at === at && (at === NEW || form.saved === saved)

  // The control that had the focus is gone after saving, cancelling or removing.
  useEffect(() => {
    if (focusNext.current === null) return
    page.current?.ownerDocument.getElementById(focusNext.current)?.focus()
    focusNext.current = null
  })

  const open = (at: number) => {
    if (form && isOpen(form.at) && hasUnsavedText.current) {
      focusNext.current = changeId(form.at)
      return setForm({ ...form, blocked: true })
    }
    openings.current += 1
    hasUnsavedText.current = false
    setForm({ at, saved, opening: openings.current })
  }
  const close = (at: number) => {
    focusNext.current = changeId(at)
    setForm(null)
  }
  const save = (at: number, entry: Responsibility) => {
    useDiagram.getState().setResponsibilities(at === NEW ? [...list, entry] : list.map((one, place) => (place === at ? { ...one, ...entry } : one)))
    close(at)
  }
  const remove = (at: number) => {
    useDiagram.getState().setResponsibilities(list.filter((_one, place) => place !== at))
    useUi.getState().toast('info', 'Removed from the diagram. Undo brings it back.')
    if (!form || !isOpen(form.at)) return close(NEW)
    // The form of another entry stays open with what is typed in it, though its entry may have moved up a place.
    const moved = form.at > at ? form.at - 1 : form.at
    focusNext.current = changeId(moved)
    setForm({ ...form, at: moved, saved: useDiagram.getState().model.responsibilities })
  }

  const unsaved = {
    blocked: form?.blocked === true,
    onUnsavedText: (has: boolean) => {
      hasUnsavedText.current = has
    },
  }

  return (
    <div ref={page} className="responsibilities">
      <p className="form__notice">A person or a team for each aspect of the system. It is information only, gives nobody any rights, and goes with the diagram when it is shared.</p>
      {list.length > 0 && (
        <ul className="responsibilities__list">
          {responsibilityLines(list).map((line, at) =>
            form && isOpen(at) && !locked ? (
              // The key stays while the entry moves up a place, so what is typed stays when an entry before it is removed.
              <li key={`form-${form.opening}`}>
                <ResponsibilityForm firstFieldId={changeId(at)} entry={list[at]} {...unsaved} onSave={(entry) => save(at, entry)} onClose={() => close(at)} />
              </li>
            ) : (
              <li key={at} className="responsibilities__row">
                <span className="responsibilities__line">{line}</span>
                {!locked && (
                  <>
                    <IconButton id={changeId(at)} label={`Change: ${line}`} tip="Change" onClick={() => open(at)}>
                      <Pencil size={14} aria-hidden="true" />
                    </IconButton>
                    <IconButton label={`Remove: ${line}`} tip="Remove" onClick={() => remove(at)}>
                      <Trash2 size={14} aria-hidden="true" />
                    </IconButton>
                  </>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {locked ? (
        list.length === 0 && <p className="form__notice">Nobody is named yet.</p>
      ) : list.length >= RESPONSIBILITY_LIMIT ? (
        <p id={addId} tabIndex={-1} className="form__notice">{RESPONSIBILITY_LIMIT} is the most a diagram keeps.</p>
      ) : isOpen(NEW) ? (
        <ResponsibilityForm key={form?.opening} firstFieldId={addId} {...unsaved} onSave={(entry) => save(NEW, entry)} onClose={() => close(NEW)} />
      ) : (
        <button id={addId} type="button" className="button" onClick={() => open(NEW)}>
          <Plus size={14} aria-hidden="true" />
          Add who is responsible
        </button>
      )}
    </div>
  )
}

/** Returns why a text cannot be kept, or null when it can. */
function problemOf(text: string, missing: string, what: string): string | null {
  if (responsibilityText(text)) return null
  return text.trim().length > RESPONSIBILITY_TEXT_LIMIT ? `Keep the ${what} to ${RESPONSIBILITY_TEXT_LIMIT} characters.` : missing
}

type FormProps = {
  firstFieldId: string
  entry?: Responsibility
  /** Another entry was asked for while this form holds text that is not saved. */
  blocked: boolean
  onUnsavedText: (has: boolean) => void
  onSave: (entry: Responsibility) => void
  onClose: () => void
}

function ResponsibilityForm({ firstFieldId, entry, blocked, onUnsavedText, onSave, onClose }: FormProps) {
  const [aspect, setAspect] = useState(entry?.aspect ?? '')
  const [responsible, setResponsible] = useState(entry?.responsible ?? '')
  const [problem, setProblem] = useState<{ field: 'aspect' | 'responsible'; said: string } | null>(null)
  const aspectField = useRef<HTMLInputElement>(null)
  const responsibleField = useRef<HTMLInputElement>(null)
  const id = useId()

  useEffect(() => aspectField.current?.focus(), [])
  const hasUnsavedText = aspect !== (entry?.aspect ?? '') || responsible !== (entry?.responsible ?? '')
  useEffect(() => onUnsavedText(hasUnsavedText))

  const refuse = (field: 'aspect' | 'responsible', said: string) => {
    setProblem({ field, said })
    const input = field === 'aspect' ? aspectField : responsibleField
    input.current?.focus()
  }
  const save = () => {
    const aspectProblem = problemOf(aspect, 'Name the aspect, or choose one.', 'aspect')
    if (aspectProblem !== null) return refuse('aspect', aspectProblem)
    const nameProblem = problemOf(responsible, 'Name a person or a team.', 'name')
    if (nameProblem !== null) return refuse('responsible', nameProblem)
    onSave({ aspect, responsible })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || (event.key !== 'Escape' && event.key !== 'Enter')) return
    // Enter on a button presses that button.
    if (event.key === 'Enter' && !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    // Escape puts this form away, and not the selection or the panel around it.
    event.stopPropagation()
    if (event.key === 'Enter') save()
    else onClose()
  }
  const inputProps = (field: 'aspect' | 'responsible') => ({
    className: 'text-input',
    autoComplete: 'off',
    'aria-invalid': problem?.field === field,
    'aria-describedby': problem?.field === field ? `${id}-problem` : undefined,
  })
  const said = (field: 'aspect' | 'responsible') =>
    problem?.field === field && (
      <p id={`${id}-problem`} className="responsibilities__problem" role="alert">
        {problem.said}
      </p>
    )

  return (
    <div className="responsibilities__form" role="group" aria-label="Who is responsible for an aspect" onKeyDown={onKeyDown}>
      <label className="field" htmlFor={firstFieldId}>
        <span className="field__label">Aspect</span>
        <input
          id={firstFieldId}
          name="aspect"
          {...inputProps('aspect')}
          ref={aspectField}
          value={aspect}
          onChange={(event) => {
            setAspect(event.target.value)
            setProblem(null)
          }}
        />
      </label>
      {said('aspect')}
      <span className="chips" role="group" aria-label="Suggested aspects">
        {SUGGESTED_ASPECTS.map((one) => (
          <button
            key={one}
            type="button"
            className={one === aspect ? 'chip is-on' : 'chip'}
            aria-pressed={one === aspect}
            onClick={() => {
              setAspect(one)
              setProblem(null)
              responsibleField.current?.focus()
            }}
          >
            {one}
          </button>
        ))}
      </span>
      <label className="field" htmlFor={`${id}-responsible`}>
        <span className="field__label">Person or team</span>
        <input
          id={`${id}-responsible`}
          name="responsible"
          {...inputProps('responsible')}
          ref={responsibleField}
          value={responsible}
          onChange={(event) => {
            setResponsible(event.target.value)
            setProblem(null)
          }}
        />
      </label>
      {said('responsible')}
      {blocked && hasUnsavedText && (
        <p className="responsibilities__problem" role="alert">
          Save or cancel this entry before you open another.
        </p>
      )}
      <div className="responsibilities__actions">
        <button type="button" className="button button--primary" onClick={save}>
          {entry ? 'Save' : 'Add'}
        </button>
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  )
}
