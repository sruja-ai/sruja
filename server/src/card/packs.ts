import { manifest as aws } from '../../../src/packs/aws/manifest.ts'
import { manifest as azure } from '../../../src/packs/azure/manifest.ts'
import { manifest as componentDesign } from '../../../src/packs/componentDesign/manifest.ts'
import { core } from '../../../src/packs/core/manifest.ts'
import { manifest as gcpDataLake } from '../../../src/packs/gcpDataLake/manifest.ts'
import { manifest as healthcareIndia } from '../../../src/packs/healthcareIndia/manifest.ts'
import type { PackManifest } from '../../../src/packs/types.ts'

/*
 * Every pack shipped in the repository, core first, for a run outside a browser. The browser finds
 * them with Vite's import.meta.glob; here each manifest is imported directly, as the command line
 * does, so a card reads the same pack objects a review does.
 */
export const cardPacks: readonly PackManifest[] = [core, aws, azure, componentDesign, gcpDataLake, healthcareIndia]
