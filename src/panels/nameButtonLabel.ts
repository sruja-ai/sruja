const newsOf = (unseen: number, waiting: number): string =>
  [unseen > 0 ? ` — ${unseen} watched ${unseen === 1 ? 'link' : 'links'} with news` : '', waiting > 0 ? ` — ${waiting} ${waiting === 1 ? 'version waits' : 'versions wait'} for your review` : ''].join('')

/** What the name button says to ears: the Library it opens, how many watched links have news, and how many versions wait for this person's review. */
export const nameButtonLabel = (name: string, unseen: number, waiting = 0): string => `Library — ${name}${newsOf(unseen, waiting)}`

/** What the desktop brand button says to ears: starts with its visible "Sruja" wordmark, then the Library it opens and any news. */
export const brandButtonLabel = (unseen: number, waiting = 0): string => `Sruja — Library${newsOf(unseen, waiting)}`
