import { pageStorage } from './storage.ts'
import type { StorageLike } from './storage.ts'

/*
 * Whether the tips of a first visit were put away in this browser. Kept apart from the diagrams, as the preferences of the
 * interface are: they belong to the browser and to no diagram.
 *
 * Every reaching of the browser's storage can go wrong: it can be full, or closed to the page. So each is wrapped here, and
 * where nothing can be kept the tips are simply shown again next time.
 */

const TIPS_KEY = 'sruja:tips'

/** Whether the tips were put away in this browser. Where nothing can be read, they were not. */
export function tipsPutAway(storage: StorageLike = pageStorage()): boolean {
  try {
    return storage.getItem(TIPS_KEY) === 'put away'
  } catch {
    return false
  }
}

/** Whether the tips were shown on a first visit and have not been put away yet. */
export function tipsStillOpen(storage: StorageLike = pageStorage()): boolean {
  try {
    return storage.getItem(TIPS_KEY) === 'shown'
  } catch {
    return false
  }
}

/** Remembers that the tips were shown on a first visit, so a reload keeps them until they are put away. */
export function markTipsShown(storage: StorageLike = pageStorage()): void {
  try {
    storage.setItem(TIPS_KEY, 'shown')
  } catch {
    // Nothing is kept, and nothing is lost: the tips are shown again on the next visit.
  }
}

/** Remembers that the tips were put away. Says nothing where the browser could not keep it: the tips come back then. */
export function putTipsAway(storage: StorageLike = pageStorage()): void {
  try {
    storage.setItem(TIPS_KEY, 'put away')
  } catch {
    // Nothing is kept, and nothing is lost: the tips are shown again on the next visit.
  }
}
