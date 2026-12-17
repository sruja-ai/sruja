/**
 * The crash the walk of a crashed page asks for. A build made for that walk (`VITE_SMOKE_CRASH=1`,
 * which `npm run smoke:crash` makes) answers a switch a check sets on the window: the next time the
 * app draws, the drawing throws, and the net under the page catches it. Any other build holds
 * nothing at all — the ask is read only where the build was made for it.
 */
export function throwIfTheWalkAsked(): void {
  if (import.meta.env.VITE_SMOKE_CRASH !== '1') return
  if ((globalThis as { srujaSmokeCrash?: boolean }).srujaSmokeCrash !== true) return
  throw new Error('The walk of a crashed page asked this one to go wrong.')
}
