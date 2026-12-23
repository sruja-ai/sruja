import { Check } from 'lucide-react'
import type { ReactNode, Ref } from 'react'

/*
 * The small fields the editor of a block type is built from. Each writes into the draft as it is typed, and says
 * under it what is still wrong with it, once a save has been tried.
 */

/** What names a field's hint and its problem to the control, for assistive technology. */
function describedBy(id: string, hint: string | undefined, problem: string | undefined): string | undefined {
  const ids = [hint === undefined ? null : `${id}-hint`, problem === undefined ? null : `${id}-problem`].filter((one) => one !== null)
  return ids.length > 0 ? ids.join(' ') : undefined
}

/** What is still wrong with a field, in a sentence under it, read out as it appears. */
export function CustomBlockProblem({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span className="field__problem" id={id} role="alert">
      {children}
    </span>
  )
}

/** A single line of text. */
export function CustomBlockTextField({
  id,
  label,
  value,
  placeholder,
  hint,
  problem,
  fieldRef,
  onChange,
}: {
  id: string
  label: string
  value: string
  placeholder?: string
  hint?: string
  /** What is still wrong with the field after a save was tried. */
  problem?: string
  fieldRef?: Ref<HTMLInputElement>
  onChange: (value: string) => void
}) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={id}
        type="text"
        className="text-input"
        value={value}
        placeholder={placeholder}
        ref={fieldRef}
        aria-invalid={problem !== undefined}
        aria-describedby={describedBy(id, hint, problem)}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint !== undefined && (
        <span className="field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {problem !== undefined && (
        <CustomBlockProblem id={`${id}-problem`}>{problem}</CustomBlockProblem>
      )}
    </div>
  )
}

/** One of a few kinds, chosen from a list. */
export function CustomBlockSelectField({
  id,
  label,
  value,
  hint,
  problem,
  disabled = false,
  onChange,
  children,
}: {
  id: string
  label: string
  value: string
  hint?: string
  problem?: string
  disabled?: boolean
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        name={id}
        className="text-input"
        value={value}
        disabled={disabled}
        aria-invalid={problem !== undefined}
        aria-describedby={describedBy(id, hint, problem)}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
      {hint !== undefined && (
        <span className="field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {problem !== undefined && (
        <CustomBlockProblem id={`${id}-problem`}>{problem}</CustomBlockProblem>
      )}
    </div>
  )
}

/**
 * One tile of a group where one is chosen, as the colours and the icons are. A native radio sits under the tile,
 * so the arrow keys move and choose, and the chosen tile carries a mark beside its colour.
 */
export function CustomBlockChoice({
  id,
  group,
  value,
  checked,
  title,
  name,
  hideName = false,
  onLook,
  onChange,
  children,
}: {
  id: string
  /** The name every radio of the group shares. */
  group: string
  value: string
  checked: boolean
  /** What the tile stands for, read where a pointer rests on it. */
  title?: string
  /** The tile's name. Hidden only where the picture alone says it, and still read by assistive technology. */
  name?: string
  hideName?: boolean
  /** Told the name of the tile the focus came to, and null when it left. */
  onLook?: (name: string | null) => void
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <label className={checked ? 'custom-block-choice is-chosen' : 'custom-block-choice'} title={title}>
      <input
        type="radio"
        id={id}
        name={group}
        className="visually-hidden"
        value={value}
        checked={checked}
        onFocus={() => onLook?.(name ?? null)}
        onBlur={() => onLook?.(null)}
        onChange={() => onChange(value)}
      />
      <span className="custom-block-choice__tile">
        {children}
        {checked && <Check className="custom-block-choice__mark" size={12} strokeWidth={2.5} aria-hidden="true" />}
      </span>
      {name !== undefined && <span className={hideName ? 'visually-hidden' : 'custom-block-choice__name'}>{name}</span>}
    </label>
  )
}
