/*
 * When a copy asks after its link. Kept apart from the bar so a page can be edited without taking the one pure piece
 * of the asking with it, the way the other panels' reckonings are (`more.ts`, `tips.ts`).
 */

/** How long to leave a link alone between asks after its head: a minute. */
export const A_MINUTE = 60_000

/** Whether the head of a link is to be asked for again: never asked yet, or the minute since the last ask has gone by. */
export function headCheckDue(last: number | null, now: number, gap = A_MINUTE): boolean {
  return last === null || now - last >= gap
}
