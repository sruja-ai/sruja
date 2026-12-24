/** Holds a test operation until the test releases it. */
export function promiseGate() {
  let resolve = () => {}
  const promise = new Promise<void>((release) => { resolve = release })
  return { promise, resolve }
}
