import { manifest as aws } from '../../src/packs/aws/manifest.ts'
import { manifest as azure } from '../../src/packs/azure/manifest.ts'
import { manifest as componentDesign } from '../../src/packs/componentDesign/manifest.ts'
import { core } from '../../src/packs/core/manifest.ts'
import { manifest as gcpDataLake } from '../../src/packs/gcpDataLake/manifest.ts'
import { manifest as healthcareIndia } from '../../src/packs/healthcareIndia/manifest.ts'
import { createRegistry } from '../../src/packs/registry.ts'
import type { Registry } from '../../src/packs/registry.ts'
import type { PackManifest } from '../../src/packs/types.ts'

/*
 * The packs a headless run can load. The browser finds them with Vite's `import.meta.glob`;
 * on Node each manifest is imported directly, so the same pack objects are read by the same
 * rules. Core is listed by the registry itself, so it is not repeated here.
 */
const bundledManifests: readonly PackManifest[] = [aws, azure, componentDesign, gcpDataLake, healthcareIndia]

const bundled = bundledManifests.map((pack) => ({ folder: pack.id, load: () => Promise.resolve(pack) }))

/** A registry over every pack shipped in the repository, for a command that runs outside a browser. */
export function nodeRegistry(): Registry {
  return createRegistry(bundled)
}

export { core }
