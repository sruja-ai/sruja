/** What the name button says to ears: the Library it opens, and how many watched links have news. */
export function nameButtonLabel(name: string, unseen: number): string {
  const library = `Library — ${name}`
  return unseen > 0 ? `${library} — ${unseen} watched ${unseen === 1 ? 'link' : 'links'} with news` : library
}

/** What the desktop brand button says to ears: starts with its visible "Sruja" wordmark, then the Library it opens and any news. */
export function brandButtonLabel(unseen: number): string {
  const library = 'Sruja — Library'
  return unseen > 0 ? `${library} — ${unseen} watched ${unseen === 1 ? 'link' : 'links'} with news` : library
}
