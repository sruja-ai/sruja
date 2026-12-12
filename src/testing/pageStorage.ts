/*
 * The page's own storages as a browser gives them when it is set to block what sites keep: to be read at all is to
 * throw, which Chrome and Firefox do. The app has to go on without them, so the tests of that put these in place of
 * the real ones, which the test runner does not have.
 */

/** Makes both throw to be read. Gives back what puts whatever was there back. */
export function refusePageStorage(): () => void {
  const names = ['localStorage', 'sessionStorage'] as const
  const before = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      },
    })
  }
  return () => {
    for (const [name, was] of before) {
      if (was) Object.defineProperty(globalThis, name, was)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
}
