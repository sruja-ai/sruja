/** Escapes words people typed, so that Markdown shows them as they are and on one line. */
export function escapeMarkdownWords(text: string): string {
  return text.replace(/([\\`*_[\]<>#|])/g, '\\$1').replace(/\r?\n/g, ' ')
}

/** Returns an address that reads as one address in Markdown: a bracket in it could otherwise start a link of its own. It opens the same page. */
export function markdownHref(href: string): string {
  return href.replace(/[[\]()<>`\\]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
}
