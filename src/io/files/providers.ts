import { driveProvider } from './driveProvider.ts'
import { localFileProvider } from './localFile.ts'
import type { FileProvider, ProviderId } from './types.ts'

/*
 * The places a diagram file can be opened from and saved back to, in the order they are offered:
 * this computer first, then Google Drive. Tests can swap the list in place through `useProviders`.
 */

const ORDER: readonly ProviderId[] = ['local', 'drive']

let override: readonly FileProvider[] | null = null
let built: readonly FileProvider[] | null = null
/** The places a page was started with, which the Library does not offer but a save reaches. */
let started: readonly FileProvider[] = []

function active(): readonly FileProvider[] {
  const base = override ?? (built ??= [localFileProvider(), driveProvider()])
  return [...base, ...started]
}

/** The places the Library offers right now, in the order local then drive. A place a page was started with is left out. */
export function availableProviders(): FileProvider[] {
  return [...active()]
    .filter((provider) => provider.available() && provider.inLibrary !== false)
    .sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
}

/** Looks up a provider by id, whether or not it is available in this browser. */
export function providerOf(id: ProviderId): FileProvider | undefined {
  return active().find((provider) => provider.id === id)
}

/** Adds the place a page was started with, such as the local link's file: a save to it reaches it, and the Library never offers it. */
export function registerProvider(provider: FileProvider): void {
  started = [...started.filter((one) => one.id !== provider.id), provider]
}

/** Test seam: replaces the provider list, or puts the real ones back when given null. Either way nothing started with the page stays. */
export function useProviders(list: readonly FileProvider[] | null): void {
  override = list
  started = []
}
