/** Listens for anything typed or chosen in a field of the page, until `stop` is called. `isHeard` returns true once there was any. */
export function watchForInput(): { isHeard: () => boolean; stop: () => void } {
  let heard = false
  if (typeof document === 'undefined') return { isHeard: () => heard, stop: () => undefined }
  const onInput = () => { heard = true }
  document.addEventListener('input', onInput, true)
  return { isHeard: () => heard, stop: () => document.removeEventListener('input', onInput, true) }
}
