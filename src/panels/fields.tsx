import { useId, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { JsonValue } from '../model/types.ts'
import type { Option, PropField } from '../packs/types.ts'
import { changeAndFocusField } from './fieldFocus.ts'
import { numberProblem } from './numberField.ts'
import type { NumberField } from './numberField.ts'
import { useDraft } from './useDraft.ts'

/*
 * The controls the inspector is built from. Each one edits a value that lives in the diagram
 * store, and writes it there when the person is done (on blur or Enter for typing, at once
 * for switches and choices), so one edit is one undo step. Escape puts the old value back.
 */

/** Where the value a field shows comes from, and what else can be done with it. */
export type FieldState = {
  /** Nothing is stored for this property, so what is shown is its default. */
  automatic?: boolean
  /** The items being edited together do not all hold the same value. */
  mixed?: boolean
  /** Puts the property back to its default. Given only when it has one. */
  onReset?: () => void
  onNumberDraftChange?: (pending: boolean) => void
}

/** The name of a property, and what is known about its value. */
function FieldName({ label, state, htmlFor }: { label: string; state?: FieldState; htmlFor?: string }) {
  const onReset = state?.onReset
  return (
    <span className="field__heading">
      {htmlFor ? <label className="field__label" htmlFor={htmlFor}>{label}</label> : <span className="field__label">{label}</span>}
      {state?.mixed ? (
        <span className="field__tag">Mixed</span>
      ) : state?.automatic ? (
        <span className="field__tag">default</span>
      ) : onReset ? (
        // The button is named for the field it resets, and for nothing more: its description is the label's own.
        <button type="button" className="field__reset" aria-label={`Reset ${label}`} onClick={(event) => changeAndFocusField(event.currentTarget, onReset)}>
          Reset
        </button>
      ) : null}
    </span>
  )
}

/** A single line of text. */
export function TextField({ label, value, placeholder, hint, onChange, state }: Field<string> & { state?: FieldState }) {
  const { draft, setDraft, changed } = useDraft(value)
  const id = useId()
  // A value that is only the default is shown quietly, so it can be told from one that was set.
  const quiet = state?.automatic === true && !changed ? ' text-input--automatic' : ''
  return (
    <label className="field">
      <FieldName label={label} state={state} />
      <input
        id={id}
        className={`text-input${quiet}`}
        value={draft}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (changed) onChange(draft)
        }}
        onKeyDown={(event) => {
          // These save and restore directly. They must not also blur: the blur handler would run
          // before this component renders again, see the old text, and save it a second time.
          if (event.key === 'Enter' && changed) onChange(draft)
          if (event.key === 'Escape') setDraft(value)
        }}
      />
      {hint && <span className="field__hint">{hint}</span>}
    </label>
  )
}

/** Several lines of text. An empty text removes the property. */
export function TextAreaField({ label, value, placeholder, hint, onChange }: Field<string>) {
  const { draft, setDraft, changed } = useDraft(value)
  const id = useId()
  return (
    <label className="field">
      <FieldName label={label} />
      <textarea
        id={id}
        className="text-input text-area"
        rows={3}
        value={draft}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (changed) onChange(draft)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && changed) onChange(draft)
          if (event.key === 'Escape') setDraft(value)
        }}
      />
      {hint && <span className="field__hint">{hint}</span>}
    </label>
  )
}

type Field<T> = {
  label: string
  value: T
  placeholder?: string
  hint?: string
  onChange: (value: T) => void
}

/** One property, edited with the control that suits its type. */
export function PropertyField({
  field,
  value,
  onChange,
  state,
}: {
  field: PropField
  /** What is stored, or else its default. Undefined when it has neither. */
  value: JsonValue | undefined
  onChange: (value: JsonValue) => void
  state?: FieldState
}) {
  const hint = field.hint && <span className="field__hint">{field.hint}</span>
  const mixed = state?.mixed === true
  const text = !mixed && typeof value === 'string' ? value : ''
  const id = useId()

  switch (field.type) {
    case 'boolean':
      return (
        <label className="field field--switch">
          <span className="field__text">
            <FieldName label={field.label} state={state} />
            {hint}
          </span>
          <Switch checked={value === true} mixed={mixed} onChange={onChange} label={field.label} />
        </label>
      )
    case 'enum':
      return field.options.length === 2 ? (
        <fieldset className="field">
          <legend className="field__label">
            <FieldName label={field.label} state={state} />
          </legend>
          <Segmented options={field.options} value={text} onChange={onChange} />
          {hint}
        </fieldset>
      ) : (
        <div className="field">
          <FieldName htmlFor={id} label={field.label} state={state} />
          <select id={id} className={state?.automatic && !mixed ? 'text-input text-input--automatic' : 'text-input'} value={text} onChange={(event) => onChange(event.target.value)}>
            {mixed && (
              <option value="" disabled>
                Mixed
              </option>
            )}
            {/* Without this the browser shows the first option as chosen, and choosing that one changes nothing. */}
            {!mixed && !field.options.some((option) => option.value === text) && (
              <option value={text} disabled>
                {text || 'Not set'}
              </option>
            )}
            {field.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {hint}
        </div>
      )
    case 'multienum':
      return (
        <fieldset className="field">
          <legend className="field__label">
            <FieldName label={field.label} state={state} />
          </legend>
          <Chips options={field.options} value={Array.isArray(value) ? value.filter(isString) : []} onChange={onChange} />
          {hint}
        </fieldset>
      )
    case 'text':
      return <TextField label={field.label} value={text} placeholder={mixed ? 'Mixed' : 'Not set'} hint={field.hint} onChange={onChange} state={state} />
    case 'number':
      return (
        <label className="field">
          <FieldName label={field.label} state={state} />
          <NumberInput field={field} value={!mixed && typeof value === 'number' ? value : null} onChange={onChange} mixed={mixed} automatic={state?.automatic === true && !mixed} onDraftChange={state?.onNumberDraftChange} />
          {hint}
        </label>
      )
  }
}

const isString = (item: JsonValue): item is string => typeof item === 'string'

function NumberInput({
  field,
  value,
  onChange,
  mixed = false,
  automatic = false,
  onDraftChange,
}: {
  field: NumberField
  value: number | null
  onChange: (value: number | null) => void
  mixed?: boolean
  automatic?: boolean
  onDraftChange?: (pending: boolean) => void
}) {
  const shown = value === null ? '' : String(value)
  const { draft, setDraft, changed } = useDraft(shown)
  // What is wrong with the text is said after an attempt to save it, so typing is not interrupted.
  const [attempted, setAttempted] = useState(false)
  const issue = numberProblem(draft, field)
  const problem = attempted ? issue : null
  const trimmed = draft.trim()
  const next = trimmed === '' ? null : Number(trimmed)
  const pending = changed && (issue !== null || next !== value)
  useLayoutEffect(() => {
    onDraftChange?.(pending)
  }, [onDraftChange, pending])
  const id = useId()
  const message = useId()

  const commit = () => {
    if (!changed) return
    if (issue !== null) {
      setAttempted(true)
      return
    }
    onChange(next)
  }

  return (
    <>
      <span className="number-input">
        <input
          id={id}
          className={automatic && !changed ? 'text-input text-input--automatic' : 'text-input'}
          inputMode="decimal"
          value={draft}
          placeholder={mixed ? 'Mixed' : field.nullable ? 'Not set' : undefined}
          aria-label={field.label}
          aria-invalid={problem !== null}
          aria-describedby={problem === null ? undefined : message}
          onChange={(event) => {
            setDraft(event.target.value)
            if (attempted) setAttempted(false)
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit()
            if (event.key === 'Escape') setDraft(shown)
          }}
        />
        {field.nullable && value !== null && (
          <button type="button" className="number-input__clear" aria-label={`Clear ${field.label}`} onClick={(event) => changeAndFocusField(event.currentTarget, () => onChange(null))}>
            Clear
          </button>
        )}
      </span>
      {problem !== null && (
        <span className="field__problem" id={message} role="alert">
          {problem}
        </span>
      )}
    </>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  mixed = false,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  disabled?: boolean
  /** The items edited together hold both values. Choosing either sets it on all of them. */
  mixed?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={mixed ? 'mixed' : checked}
      aria-label={label}
      className={mixed ? 'switch is-mixed' : checked ? 'switch is-on' : 'switch'}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__knob" />
    </button>
  )
}

/** A short list of choices side by side, one chosen: the review's scopes, a format, a size. */
export function Segmented({ options, value, onChange, ariaLabel }: { options: readonly Option[]; value: string; onChange: (value: string) => void; ariaLabel?: string }) {
  const active = options.findIndex((option) => option.value === value)
  const tabStop = active >= 0 ? active : 0
  const move = (index: number, key: string, el: HTMLButtonElement) => {
    const n = options.length
    const next = key === 'ArrowRight' || key === 'ArrowDown' ? (index + 1) % n
      : key === 'ArrowLeft' || key === 'ArrowUp' ? (index - 1 + n) % n
      : key === 'Home' ? 0 : key === 'End' ? n - 1 : -1
    if (next < 0 || !options[next]) return false
    onChange(options[next]!.value)
    el.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
    return true
  }
  return (
    <span className="segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={index === tabStop ? 0 : -1}
          className={option.value === value ? 'segmented__option is-active' : 'segmented__option'}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => { if (move(index, event.key, event.currentTarget)) event.preventDefault() }}
        >
          {option.label}
        </button>
      ))}
    </span>
  )
}

/** A property that is a list of choices: one chip per choice, pressed in when it is in the list. */
function Chips({ options, value, onChange }: { options: readonly Option[]; value: readonly string[]; onChange: (value: JsonValue) => void }) {
  const toggle = (option: string) => onChange(value.includes(option) ? value.filter((item) => item !== option) : [...value, option])
  return (
    <span className="chips" role="group">
      {options.map((option) => {
        const on = value.includes(option.value)
        return (
          <button
            key={option.value}
            type="button"
            role="checkbox"
            aria-checked={on}
            aria-label={option.label}
            className={on ? 'chip is-on' : 'chip'}
            onClick={() => toggle(option.value)}
          >
            {option.label}
          </button>
        )
      })}
    </span>
  )
}

/** A titled group of controls. */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="form-section">
      <h3 className="form-section__title">{title}</h3>
      {children}
    </section>
  )
}

/**
 * A section that folds. What it holds decides whether it stands open at first: a section with
 * something in it is open, an empty one starts put away, and either is the person's to fold.
 */
export function FoldingSection({
  title,
  count,
  defaultOpen = false,
  children,
}: {
  title: string
  /** How many the section holds, said on its header where there are any. */
  count?: number
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="form-section form-section--folding">
      <button type="button" className="form-section__fold" aria-expanded={open} onClick={() => setOpen((shown) => !shown)}>
        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
        {title}
        {count !== undefined && count > 0 && <span className="questions__count">{count}</span>}
      </button>
      {open && children}
    </section>
  )
}
