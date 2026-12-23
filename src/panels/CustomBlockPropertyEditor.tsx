import { fieldIdOf, newOption, OPTIONS_MAX, PROP_KINDS, withKind } from './customBlockDraft.ts'
import type { PropDraft } from './customBlockDraft.ts'
import type { HeldValues } from '../model/customTypeValues.ts'
import { CustomBlockProblem, CustomBlockSelectField, CustomBlockTextField } from './CustomBlockFields.tsx'

/**
 * One property of a block type: its label, its kind, and for a choice its options. What the file fixes once the
 * property is saved — its key, the value of each option — is kept while the words change.
 */
export function CustomBlockPropertyEditor({
  at,
  prop,
  held,
  problems,
  onChange,
  onRemove,
}: {
  /** Where the property stands in the list, counted from zero. */
  at: number
  prop: PropDraft
  /** What the blocks drawn of the saved type hold. */
  held: HeldValues
  /** What is still wrong with each field after a save was tried. */
  problems: Readonly<Record<string, string>>
  onChange: (prop: PropDraft) => void
  onRemove: () => void
}) {
  const base = `prop-${prop.id}`
  const add = fieldIdOf(`${base}-option-add`)
  // A block on the canvas holds a value under this key: a value of another kind could not be read there.
  const kindLocked = prop.key !== '' && held.keys.has(prop.key)
  const chosen = prop.key === '' ? undefined : held.options.get(prop.key)
  const tooMany = prop.options.length >= OPTIONS_MAX
  return (
    <fieldset className="custom-block-prop">
      <legend className="field__label">Property {at + 1}</legend>

      <CustomBlockTextField
        id={fieldIdOf(`${base}-label`)}
        label="Label"
        value={prop.label}
        problem={problems[`${base}-label`]}
        onChange={(label) => onChange({ ...prop, label })}
      />
      <CustomBlockSelectField
        id={fieldIdOf(`${base}-kind`)}
        label="Kind"
        value={prop.kind}
        disabled={kindLocked}
        problem={problems[`${base}-kind`]}
        hint={kindLocked ? 'A block on the canvas has a value for this property, so its kind cannot change. Clear the value on that block first.' : undefined}
        onChange={(kind) => onChange(withKind(prop, PROP_KINDS.find((one) => one.value === kind)?.value ?? prop.kind))}
      >
        {PROP_KINDS.map((one) => (
          <option key={one.value} value={one.value}>
            {one.label}
          </option>
        ))}
      </CustomBlockSelectField>

      {prop.kind === 'number' && (
        <label className="choice custom-block-prop__nullable">
          <input
            id={fieldIdOf(`${base}-nullable`)}
            name={fieldIdOf(`${base}-nullable`)}
            type="checkbox"
            checked={prop.nullable}
            onChange={(event) => onChange({ ...prop, nullable: event.target.checked })}
          />
          May be left empty
        </label>
      )}

      {prop.kind === 'enum' && (
        <fieldset className="custom-block-options">
          <legend className="field__label">Options</legend>
          {prop.options.map((option, index) => {
            // A block on the canvas has this option chosen, and would be left with a value that is not an option.
            const inUse = option.value !== null && (chosen?.has(option.value) ?? false)
            const said = `${base}-option-${option.id}`
            return (
              <div className="custom-block-options__row" key={option.id}>
                <CustomBlockTextField
                  id={fieldIdOf(said)}
                  label={`Option ${index + 1}`}
                  value={option.label}
                  hint={inUse ? 'A block on the canvas has this option chosen, so it cannot be removed.' : undefined}
                  problem={problems[said]}
                  onChange={(label) => onChange({ ...prop, options: prop.options.map((one) => (one.id === option.id ? { ...one, label } : one)) })}
                />
                <button
                  type="button"
                  className="link-button"
                  aria-label={`Remove option ${index + 1}`}
                  disabled={inUse}
                  onClick={() => onChange({ ...prop, options: prop.options.filter((one) => one.id !== option.id) })}
                >
                  Remove
                </button>
              </div>
            )
          })}
          <button
            type="button"
            id={add}
            className="link-button"
            disabled={tooMany}
            aria-describedby={problems[`${base}-option-add`] === undefined ? undefined : `${add}-problem`}
            onClick={() => onChange({ ...prop, options: [...prop.options, newOption(prop)] })}
          >
            Add an option
          </button>
          {tooMany && problems[`${base}-option-add`] === undefined && (
            <span className="field__hint">A choice has eight options at most.</span>
          )}
          {problems[`${base}-option-add`] !== undefined && (
            <CustomBlockProblem id={`${add}-problem`}>{problems[`${base}-option-add`]}</CustomBlockProblem>
          )}
        </fieldset>
      )}

      <button type="button" className="link-button custom-block-prop__remove" aria-label={`Remove property ${at + 1}`} onClick={onRemove}>
        Remove
      </button>
    </fieldset>
  )
}
