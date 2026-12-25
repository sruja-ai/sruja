import { useUi } from './ui.ts'

/** Listens for anything typed or chosen in a field of the page, until `stop` is called. `isHeard` returns true once there was any. */
export function watchForInput(): { isHeard: () => boolean; stop: () => void } {
  let heard = false
  if (typeof document === 'undefined') return { isHeard: () => heard, stop: () => undefined }
  const onInput = () => { heard = true }
  document.addEventListener('input', onInput, true)
  return { isHeard: () => heard, stop: () => document.removeEventListener('input', onInput, true) }
}

/** Runs `open` while listening for input on the page, which `isHeard` reports. */
export async function withInputWatched<T>(open: (isHeard: () => boolean) => Promise<T>): Promise<T> {
  const input = watchForInput()
  try {
    return await open(input.isHeard)
  } finally {
    input.stop()
  }
}

/** Tells the person that `what`, such as "Version 2", was not opened, since it would have replaced the diagram they were typing in. */
export function tellNotOpened(what: string): void {
  useUi.getState().toast('info', `${what} was not opened, because you made a change while it was loading. Open it again when you are done.`)
}
