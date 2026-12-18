import type { Model } from '../model/types.ts'
import { createRegistry, packsFor } from './registry.ts'
import type { Bundled, Registry } from './registry.ts'
import type { PackManifest } from './types.ts'

/*
 * Every pack folder except core has its manifest here. Each one becomes a file of its own in the
 * build, fetched the first time the registry needs it and never as part of the first page load.
 * Core is always on, so it is imported like any other module.
 *
 * This module is for the browser build only: `import.meta.glob` is Vite's. A headless run builds
 * its registry from the manifests it can import directly (see `cli/src/packs.ts`).
 */
const bundledPacks: readonly Bundled[] = Object.entries(
  import.meta.glob<unknown>(['./*/manifest.ts', '!./core/manifest.ts'], { import: 'manifest' }),
).map(([path, load]) => ({ folder: path.split('/')[1] ?? path, load }))

/** The packs that ship with the app. */
export const packRegistry = createRegistry(bundledPacks)

/**
 * The packs a model runs with: core and every pack of its list that can be used, and one made up for the block types
 * the drawing defines, so the panel, the inspector and the rules read those as they read any pack. What a model needs
 * before its review can be asked of it anywhere — the same packs follow it into a comparison.
 */
export function packsOfModel(model: Model, registry: Registry = packRegistry): PackManifest[] {
  return packsFor(model, registry)
}

/** What the other design runs: its packs, read after the packs of the build have been. */
export async function otherPacksOf(model: Model, registry: Registry = packRegistry): Promise<readonly PackManifest[]> {
  await registry.whenLoaded()
  return packsOfModel(model, registry)
}
