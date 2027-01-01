/*
 * The twenty drawings of the evaluation, kept in `examples/` at the root of the project and shipped with the app. Each is
 * a diagram file like one saved from the app, and is known by the name of its file: that is the name a link gives it,
 * as in `?example=order-saga`. Each is fetched from the build the first time it is asked for, and never as part of the
 * first page load.
 */
const files = import.meta.glob<unknown>('../../examples/*.json', { import: 'default' })

/** Sruja's own architecture, opened by `?example=sruja`. It is kept apart because the evaluation did not draw it. */
const OWN_ARCHITECTURE = 'sruja'
const ownArchitecture = import.meta.glob<unknown>('../../architecture/system.json', { import: 'default' })

/** The name of every drawing shipped here, which is the name of its file without its ending. */
export const drawingIds: readonly string[] = Object.keys(files)
  .map((path) => path.slice(path.lastIndexOf('/') + 1, -'.json'.length))
  .sort()

/** The words the name of a drawing shipped here is made of: lower-case letters, digits, and the dash that joins them. */
const IS_A_FILE_NAME = /^[a-z0-9-]+$/

/** The text of a drawing as its file holds it, or nothing where no drawing shipped here has that name. */
export async function drawingText(id: string): Promise<string | null> {
  // The name comes from a link, and is held to the words these files are called by before it picks one: a name of
  // other words is not a drawing here, whatever it reads like.
  if (!IS_A_FILE_NAME.test(id)) return null
  if (id.startsWith('system-')) return (await import('./systemDrawing.ts')).systemDrawing(id)
  if (id.startsWith('learn-')) return (await import('./lessonDrawing.ts')).lessonDrawing(id.slice(6))
  if (id === 'shared-document') return (await import('../../docs/examples/editing-together.json?raw')).default
  // The retry walkthrough links to the same incident used by the CLI walkthrough.
  if (id === 'checkout-incident') return (await import('../../docs/examples/checkout-incident.json?raw')).default
  // The reroute preview's example proposal is written against this drawing, which is a feature example and not one of the evaluation's.
  if (id === 'reporting-reroute') return (await import('../../docs/examples/reporting-reroute.json?raw')).default
  const file = id === OWN_ARCHITECTURE ? ownArchitecture['../../architecture/system.json'] : files[`../../examples/${id}.json`]
  if (!file) return null
  return JSON.stringify(await file())
}

/** Words of a drawing's name that are said in capitals. */
const SHOUTED = new Map([
  ['ai', 'AI'],
  ['api', 'API'],
  ['ci', 'CI'],
  ['ml', 'ML'],
])
/** The few that are not their file name as words. */
const NAMED = new Map([
  ['multi-tenant-saas', 'Multi-tenant SaaS'],
  [OWN_ARCHITECTURE, 'How Sruja works'],
])

/** What a drawing is called in the app: the name of its file as words, so "order-saga" is "Order saga". */
export function titleOf(id: string): string {
  return (
    NAMED.get(id) ??
    id.replace(/^(learn|system)-/, '')
      .split('-')
      .map((word, at) => SHOUTED.get(word) ?? (at === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
      .join(' ')
  )
}
