/** What the name button says to ears: the Library it opens, and how many watched links have news. */
export function nameButtonLabel(name: string, unseen: number): string {
  const library = `Library — ${name}`
  return unseen > 0 ? `${library} — ${unseen} watched ${unseen === 1 ? 'link' : 'links'} with news` : library
}
