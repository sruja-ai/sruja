import { UNKNOWN_ICON, icons } from '../canvas/iconSet.ts'

/**
 * An icon the canvas knows, drawn the way the canvas draws it. It reads the icon set directly and not through the
 * canvas's own component: a sheet fetched on demand that imports that component has every icon moved out of the
 * icons file, which keeps from one release to the next, and into the chunk the page loads first.
 */
export function CustomBlockIcon({ icon, size = 16 }: { icon: string | undefined; size?: 12 | 14 | 16 | 18 }) {
  const Picture = icons[icon ?? ''] ?? UNKNOWN_ICON
  return <Picture size={size} strokeWidth={1.75} />
}
