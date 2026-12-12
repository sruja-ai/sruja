// Writes src/model/schema.json: the diagram schema for the core pack alone, published for
// editors and assistants. A test fails if this file falls behind the packs.
// Run with "npm run schema".
import { writeFileSync } from 'node:fs'
import { core } from '../src/packs/core/manifest.ts'
import { buildModelSchema } from '../src/model/schema.ts'

const target = new URL('../src/model/schema.json', import.meta.url)
writeFileSync(target, `${JSON.stringify(buildModelSchema([core]), null, 2)}\n`)
console.log(`Wrote ${target.pathname}`)
