/*
 * The app's mark, as public/favicon.svg draws it. It is written out here rather than read where
 * the service runs, so a card needs no file from outside the service to carry it. A test holds
 * it to that drawing, so the two cannot drift apart.
 */

export const MARK =
  '<rect x="2" y="2" width="60" height="60" rx="15" fill="#4F46E5"/><g transform="translate(9 10.5) scale(0.72)"><rect x="6" y="6" width="20" height="20" rx="5" fill="#FFFFFF"/><rect x="38" y="38" width="20" height="20" rx="5" fill="#FFFFFF"/><path d="M26 16 H40 A8 8 0 0 1 40 32 H24 A8 8 0 0 0 24 48 H38" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round"/><circle cx="26" cy="6" r="6.5" fill="#F59E0B" stroke="#4F46E5" stroke-width="3"/></g>'

/** The mark at (x, y) in a square of `size`, for placing inside another drawing. */
export function markSvg(x: number, y: number, size: number): string {
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 64 64">${MARK}</svg>`
}
