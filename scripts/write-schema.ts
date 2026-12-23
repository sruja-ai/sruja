// Writes src/model/schema.json: the diagram schema for the core pack alone, published for
// editors and assistants, and block-library.schema.json. A test fails if either falls behind the packs.
// Run with "npm run schema".
import { writeFileSync } from 'node:fs'
import { core } from '../src/packs/core/manifest.ts'
import { buildBlockLibrarySchema } from '../src/model/blockLibrarySchema.ts'
import { buildModelSchema } from '../src/model/schema.ts'

const target = new URL('../src/model/schema.json', import.meta.url)
writeFileSync(target, `${JSON.stringify(buildModelSchema([core]), null, 2)}\n`)
console.log(`Wrote ${target.pathname}`)

const libraryTarget = new URL('../src/model/block-library.schema.json', import.meta.url)
writeFileSync(libraryTarget, `${JSON.stringify(buildBlockLibrarySchema(), null, 2)}\n`)
console.log(`Wrote ${libraryTarget.pathname}`)
