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

function active(): readonly FileProvider[] {
  if (override !== null) return override
  if (built === null) built = [localFileProvider(), driveProvider()]
  return built
}

/** The providers this browser can use right now, in the order local then drive. */
export function availableProviders(): FileProvider[] {
  return [...active()]
    .filter((provider) => provider.available())
    .sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
}

/** Looks up a provider by id, whether or not it is available in this browser. */
export function providerOf(id: ProviderId): FileProvider | undefined {
  return active().find((provider) => provider.id === id)
}

/** Test seam: replaces the provider list, or puts the real ones back when given null. */
export function useProviders(list: readonly FileProvider[] | null): void {
  override = list
}
