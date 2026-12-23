import type { BlockLibraryDetails } from './blockLibrary.ts'
import { sourceOf } from './blockLibraryPlan.ts'
import type { Model } from './types.ts'

/** Whether every block type of the diagram is unchanged since it came from this version of this library. */
const isExactly = (model: Model, library: string, version: string): boolean =>
  (model.blocks ?? []).every((entry) => {
    const source = sourceOf(model, entry)
    return source?.library === library && source.version === version
  })

/**
 * Returns the library details to start from when the types of a diagram are saved, or undefined when they did not
 * come from one library. The version is empty when the types are not exactly those of one version.
 */
export function suggestedLibraryDetails(model: Model): Pick<BlockLibraryDetails, 'id' | 'name' | 'version'> | undefined {
  const [first, ...others] = Object.values(model.blockSources ?? {})
  if (first === undefined || others.some((source) => source.library !== first.library)) return undefined
  return { id: first.library, name: first.name, version: isExactly(model, first.library, first.version) ? first.version : '' }
}

/** Returns why the types cannot be saved under this id and version, or null when they can: one version must not name two different contents. */
export function versionTakenProblem(model: Model, { id, version }: BlockLibraryDetails): string | null {
  const isKnown = Object.values(model.blockSources ?? {}).some((source) => source.library === id && source.version === version)
  if (!isKnown || isExactly(model, id, version)) return null
  return `Version ${version} of this library has different types from this diagram. Give it a new version.`
}
