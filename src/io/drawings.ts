/*
 * The twenty drawings of the evaluation, kept in `examples/` at the root of the project and shipped with the app. Each is
 * a diagram file like one saved from the app, and is known by the name of its file: that is the name a link gives it,
 * as in `?example=order-saga`. Each is fetched from the build the first time it is asked for, and never as part of the
 * first page load.
 */
const files = import.meta.glob<unknown>('../../examples/*.json', { import: 'default' })

/** The name of every drawing shipped here, which is the name of its file without its ending. */
export const drawingIds: readonly string[] = Object.keys(files)
  .map((path) => path.slice(path.lastIndexOf('/') + 1, -'.json'.length))
  .sort()

/** The text of a drawing as its file holds it, or nothing where no drawing shipped here has that name. */
export async function drawingText(id: string): Promise<string | null> {
  // The name is only ever looked up among the files that are shipped: it can name nothing else.
  const file = files[`../../examples/${id}.json`]
  if (!file) return null
  return JSON.stringify(await file())
}

/** Words of a drawing's name that are said in capitals. */
const SHOUTED = new Map([
  ['api', 'API'],
  ['ci', 'CI'],
  ['ml', 'ML'],
])
/** The few that are not their file name as words. */
const NAMED = new Map([['multi-tenant-saas', 'Multi-tenant SaaS']])

/** What a drawing is called in the app: the name of its file as words, so "order-saga" is "Order saga". */
export function titleOf(id: string): string {
  return (
    NAMED.get(id) ??
    id
      .split('-')
      .map((word, at) => SHOUTED.get(word) ?? (at === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
      .join(' ')
  )
}
