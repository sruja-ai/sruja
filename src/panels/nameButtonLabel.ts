/** What waits in the Library, in words: the watched links with news, and the discussions with a question or reply for this person. */
function withNews(library: string, unseen: number, waiting: number): string {
  return [
    library,
    ...(unseen > 0 ? [`${unseen} watched ${unseen === 1 ? 'link' : 'links'} with news`] : []),
    ...(waiting > 0 ? [`${waiting} ${waiting === 1 ? 'discussion' : 'discussions'} waiting for you`] : []),
  ].join(' — ')
}

/** What the name button says to ears: the Library it opens, and what waits there. */
export const nameButtonLabel = (name: string, unseen: number, waiting = 0): string => withNews(`Library — ${name}`, unseen, waiting)

/** What the desktop brand button says to ears: starts with its visible "Sruja" wordmark, then the Library it opens and what waits there. */
export const brandButtonLabel = (unseen: number, waiting = 0): string => withNews('Sruja — Library', unseen, waiting)
