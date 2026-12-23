/**
 * The card of one question about one thing, known by its own words and by what it says it is about, and never by any text
 * in it: the way back says a question's words in the card it lands on (#509).
 */
export const cardOf = (page, question, about) =>
  page
    .locator('.finding')
    .filter({ has: page.locator('.finding__question', { hasText: question }) })
    .filter({ has: page.locator('.finding__target', { hasText: about }) })
