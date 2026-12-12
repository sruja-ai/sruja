/*
 * For a test that draws a component once, the way a server draws a page: with nothing to answer.
 *
 * A server reads each store as it was made, and not as it is after a test has set it up. So the hook of each store is
 * replaced by a plain read of the state as it is now. The stores themselves are the real ones, made by the real library.
 *
 * In a test file: `vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))`
 */
export async function drawnOnce(original: () => Promise<typeof import('zustand')>): Promise<typeof import('zustand')> {
  const zustand = await original()
  const createStore = zustand.createStore as unknown as (maker: () => object) => { getState: () => object }
  const create = (maker?: () => object) => {
    const make = (init: () => object) => {
      const store = createStore(init)
      const read = (selector: (state: never) => unknown = (state) => state) => selector(store.getState() as never)
      return Object.assign(read, store)
    }
    // The maker of the state comes at once, or in a second call after the type of the state.
    return maker === undefined ? make : make(maker)
  }
  return { ...zustand, create } as typeof zustand
}
