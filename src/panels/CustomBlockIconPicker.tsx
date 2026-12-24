import { useState } from 'react'
import type { CSSProperties } from 'react'
import { ICON_CHOICES, iconTileOf } from './customBlocks.ts'
import { CustomBlockIcon } from './CustomBlockIcon.tsx'
import { CustomBlockChoice } from './CustomBlockFields.tsx'

/** Scrolls the icons, as they are first drawn, to the one that is chosen. */
function scrollToChosen(icons: HTMLElement | null) {
  const tile = icons?.querySelector(':checked')?.parentElement
  if (icons && tile) icons.scrollTop = tile.offsetTop - (icons.clientHeight - tile.offsetHeight) / 2
}

/**
 * The icon a block type is drawn with: every picture the canvas can draw, and the icon of the kind it extends. A tile
 * shows its picture alone. Its name is read where a pointer rests on it, by assistive technology, and under the group
 * while the focus is on it. The tiles scroll in a part of their own, so that the fields after them are not pushed far down.
 */
export function CustomBlockIconPicker({
  id,
  value,
  colour,
  kindLabel,
  kindIcon,
  onChange,
}: {
  id: string
  /** The key of the icon in the draft. Empty for the icon of the kind it extends. */
  value: string
  /** The colour the type is drawn in. */
  colour: string
  kindLabel: string
  /** The icon key of the kind it extends, where that kind has one of its own. */
  kindIcon: string | undefined
  onChange: (icon: string) => void
}) {
  // The name of the tile the focus is on, so a keyboard reads each picture as it moves.
  const [looked, setLooked] = useState<string | null>(null)
  const tile = iconTileOf(value)
  const same = `Same as ${kindLabel}`
  return (
    <fieldset className="field custom-block-choice-group" id={id}>
      <legend className="field__label">Icon</legend>
      <div className="custom-block-choice__options custom-block-icons" ref={scrollToChosen}>
        <CustomBlockChoice id={`${id}-same`} group={id} value="" checked={value === ''} title={same} name={same} hideName onLook={setLooked} onChange={onChange}>
          <span className="palette__icon" style={{ '--block': colour } as CSSProperties}>
            <CustomBlockIcon icon={kindIcon} />
          </span>
        </CustomBlockChoice>
        {ICON_CHOICES.map(({ key, label, picture }, at) => {
          const Picture = picture
          return (
            <CustomBlockChoice key={key} id={`${id}-${at}`} group={id} value={key} checked={tile === key} title={label} name={label} hideName onLook={setLooked} onChange={onChange}>
              <Picture size={16} strokeWidth={1.75} aria-hidden="true" />
            </CustomBlockChoice>
          )
        })}
      </div>
      <span className="field__hint">{looked ?? (value === '' ? same : `Chosen: ${ICON_CHOICES.find((one) => one.key === tile)?.label ?? value}`)}</span>
    </fieldset>
  )
}
