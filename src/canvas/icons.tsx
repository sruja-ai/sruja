import { OPENS_MARK, UNKNOWN_ICON, icons } from './iconSet.ts'

type BlockIconProps = {
  /** The key a pack gives this block type. Left out for a type no pack defines. */
  icon?: string
  size?: number
}

/** The icon of a block type, or a question mark for a type no active pack defines. */
export function BlockIcon({ icon, size = 18 }: BlockIconProps) {
  const Glyph = icon ? (icons[icon] ?? UNKNOWN_ICON) : UNKNOWN_ICON
  return <Glyph size={size} strokeWidth={1.75} />
}

/** The mark that says a block or a group opens another diagram. */
export function OpensIcon() {
  const Mark = OPENS_MARK.icon
  return <Mark size={OPENS_MARK.size} strokeWidth={OPENS_MARK.strokeWidth} aria-hidden="true" />
}
