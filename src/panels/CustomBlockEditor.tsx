import type { FocusEvent, KeyboardEvent } from 'react'
import { fieldIdOf, NAME_MAX_LENGTH, newProp, PROPS_MAX } from './customBlockDraft.ts'
import type { BlockDraft, KindChoice } from './customBlockDraft.ts'
import type { BlockShape } from '../model/blockShapes.ts'
import { GENERAL_KIND } from '../packs/generalKind.ts'
import { CustomBlockShapePicker } from './CustomBlockShapePicker.tsx'
import type { HeldValues } from '../model/customTypeValues.ts'
import { CustomBlockProblem, CustomBlockSelectField, CustomBlockTextField } from './CustomBlockFields.tsx'
import { CustomBlockColourPicker } from './CustomBlockColourPicker.tsx'
import { CustomBlockIconPicker } from './CustomBlockIconPicker.tsx'
import { CustomBlockPropertyEditor } from './CustomBlockPropertyEditor.tsx'
import { FormSection } from './fields.tsx'

/**
 * Scrolls a control that takes the focus wholly into view: WebKit leaves one that is only partly cut off where it is. A
 * button pressed with a pointer is left alone, since one that moves from under the pointer is not clicked.
 */
function showFocused({ target }: FocusEvent<HTMLElement>) {
  if (!target.matches('button:not(:focus-visible)')) target.scrollIntoView({ block: 'nearest' })
}

/**
 * The form a block type is written in: its name, the kind it extends, its colour and icon, where it sits in the
 * blocks panel, and its properties. The fields scroll on their own, so the actions under them stay on show. Enter
 * saves. Escape leaves for the list; the sheet itself is left open, since Escape on the card is what closes it.
 */
export function CustomBlockEditor({
  heading,
  draft,
  problems,
  held,
  kinds,
  kindIcon,
  kindShape,
  trouble,
  onChange,
  onSave,
  onCancel,
}: {
  /** What the form is for, as the type was named when it was opened. */
  heading: string
  draft: BlockDraft
  /** What is still wrong with each field after a save was tried. */
  problems: Readonly<Record<string, string>>
  /** What the blocks drawn of the saved type hold. */
  held: HeldValues
  kinds: readonly KindChoice[]
  /** The icon key of the kind it extends, where that kind has one of its own. */
  kindIcon: string | undefined
  kindShape?: BlockShape
  /** Why the drawing could not take the type, in a sentence. */
  trouble: string | null
  onChange: (draft: BlockDraft) => void
  onSave: () => void
  onCancel: () => void
}) {
  const kind = kinds.find((one) => one.type === draft.extends)
  const general = draft.extends === GENERAL_KIND
  const add = fieldIdOf('prop-add')
  const tooMany = draft.props.length >= PROPS_MAX
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onCancel()
  }
  return (
    <form
      className="custom-block-editor"
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
      onKeyDown={onKeyDown}
    >
      <div className="custom-block-editor__fields" onFocus={showFocused}>
        <h3 className="form-section__title">{heading}</h3>
        {trouble !== null && (
          <p className="form__notice is-warning" role="alert">
            {trouble}
          </p>
        )}
        <CustomBlockTextField
          id={fieldIdOf('label')}
          label="Name"
          value={draft.label}
          placeholder={`What it is called, up to ${NAME_MAX_LENGTH} characters`}
          problem={problems.label}
          onChange={(label) => onChange({ ...draft, label })}
        />
        <CustomBlockSelectField
          id={fieldIdOf('extends')}
          label="Is a kind of"
          value={draft.extends}
          hint={general ? 'Choose General when no built-in type describes this concept. Built-in questions do not cover this kind. Your team’s policies can.' : undefined}
          problem={problems.extends}
          onChange={(kind) => onChange({ ...draft, extends: kind })}
        >
          {kinds.map((one) => (
            <option key={one.type} value={one.type}>
              {one.label}
            </option>
          ))}
        </CustomBlockSelectField>
        <CustomBlockColourPicker id={fieldIdOf('colour')} value={draft.colour} problem={problems.colour} onChange={(colour) => onChange({ ...draft, colour })} />
        <CustomBlockIconPicker
          id={fieldIdOf('icon')}
          value={draft.icon}
          colour={draft.colour}
          kindLabel={kind?.label ?? draft.extends}
          kindIcon={kindIcon}
          onChange={(icon) => onChange({ ...draft, icon })}
        />
        <CustomBlockShapePicker id={fieldIdOf('shape')} value={draft.shape} inherited={kindShape} onChange={(shape) => onChange({ ...draft, shape })} />
        <CustomBlockTextField
          id={fieldIdOf('category')}
          label="Category"
          value={draft.category}
          placeholder="Where it sits in the blocks panel"
          hint={draft.category.trim() === '' ? `Leave it empty and it sits under ${kind?.category || 'Custom blocks'}${kind && !general ? `, with the ${kind.label} blocks` : ''}.` : undefined}
          onChange={(category) => onChange({ ...draft, category })}
        />

        <FormSection title="Properties of its own">
          <p className="field__hint">{general ? 'Shown on every block of this type.' : 'Asked of every block of this type, after the fields of the kind it extends.'}</p>
          {draft.props.map((prop, at) => (
            <CustomBlockPropertyEditor
              key={prop.id}
              at={at}
              prop={prop}
              held={held}
              problems={problems}
              onChange={(next) => onChange({ ...draft, props: draft.props.map((one) => (one.id === next.id ? next : one)) })}
              onRemove={() => onChange({ ...draft, props: draft.props.filter((one) => one.id !== prop.id) })}
            />
          ))}
          <button
            type="button"
            id={add}
            className="link-button"
            disabled={tooMany}
            aria-describedby={problems['prop-add'] !== undefined ? `${add}-problem` : tooMany ? `${add}-hint` : undefined}
            onClick={() => onChange({ ...draft, props: [...draft.props, newProp(draft)] })}
          >
            Add a property
          </button>
          {problems['prop-add'] !== undefined ? (
            <CustomBlockProblem id={`${add}-problem`}>{problems['prop-add']}</CustomBlockProblem>
          ) : (
            tooMany && (
              <span className="field__hint" id={`${add}-hint`}>
                A block type has eight properties at most.
              </span>
            )
          )}
        </FormSection>
      </div>

      <div className="custom-block-editor__actions">
        <button type="submit" className="button button--primary">
          Save changes
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
