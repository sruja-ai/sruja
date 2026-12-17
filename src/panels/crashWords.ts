export function crashWords(name: string | null): string {
  if (name === null) return 'The page could not finish opening. Reload to try again.'
  return `Download "${name}" to keep a copy of your latest edits. Reloading will discard any unsaved changes.`
}
