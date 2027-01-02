import { readFileSync } from 'node:fs'

/*
 * The brand's own picture: the card with nothing written on it. It is drawn once by the worker and
 * kept beside this file, and a test holds the two together. A caller gets it when not even the
 * stock card could be drawn, so no one ever goes without a picture.
 */
const KEPT = readFileSync(new URL('./stock-card.png', import.meta.url))

/** The brand-only picture, as a new buffer each time so no caller can change it for the next. */
export function bareCardPng(): Buffer {
  return Buffer.from(KEPT)
}
