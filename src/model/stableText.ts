/** Returns JSON text of a value that does not depend on the order of its keys, or "none" when there is no value. */
export function stableText(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'object' && item !== null && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).toSorted(([one], [other]) => (one < other ? -1 : 1))) : item,
  ) ?? 'none'
}

/** Returns a short mark of a value's content, to tell whether it has changed. Not for security: it is FNV-1a with the length of the text. */
export function contentChecksum(value: unknown): string {
  const text = stableText(value)
  let hash = 0x811c9dc5
  for (let at = 0; at < text.length; at += 1) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193)
  return `${(hash >>> 0).toString(16).padStart(8, '0')}-${text.length}`
}
