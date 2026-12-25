/** How much waits in the Library, by kind: watched links with news, versions to review, and discussions with a question or a reply. */
export type LibraryNews = { links: number; reviews: number; discussions: number }

export const hasNews = ({ links, reviews, discussions }: LibraryNews): boolean => links + reviews + discussions > 0

function withNews(library: string, { links, reviews, discussions }: LibraryNews): string {
  return [
    library,
    ...(links > 0 ? [`${links} watched ${links === 1 ? 'link' : 'links'} with news`] : []),
    ...(reviews > 0 ? [`${reviews} ${reviews === 1 ? 'version waits' : 'versions wait'} for your review`] : []),
    ...(discussions > 0 ? [`${discussions} ${discussions === 1 ? 'discussion' : 'discussions'} waiting for you`] : []),
  ].join(' — ')
}

/** What the name button says to ears: the Library it opens, and what waits there. */
export const nameButtonLabel = (name: string, news: LibraryNews): string => withNews(`Library — ${name}`, news)

/** What the desktop brand button says to ears: starts with its visible "Sruja" wordmark, then the Library it opens and what waits there. */
export const brandButtonLabel = (news: LibraryNews): string => withNews('Sruja — Library', news)
