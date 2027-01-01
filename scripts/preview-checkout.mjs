// Regenerate the README example through the same renderer as More → Illustrate.
import { readFileSync, writeFileSync } from 'node:fs'
import { parseModel } from '../src/model/validate.ts'
import { core } from '../src/packs/core/manifest.ts'
import { runRules } from '../src/rules/engine.ts'
import { illustrateRetries } from '../src/io/illustrate/retries.ts'

const input = JSON.parse(readFileSync('docs/examples/checkout-incident.json', 'utf8'))
const result = await parseModel(input, [core])
if (!result.ok || result.warnings.length) throw Error(JSON.stringify(result.errors ?? result.warnings))
const finding = runRules(result.model, [core]).find((f) => f.ruleId === 'core-retry-amplification' && f.targetId === 'e2')
const exportFile = finding && illustrateRetries(result.model, [core], finding)
if (!exportFile) throw Error('The checkout finding changed. Review it before updating the README.')
writeFileSync('docs/images/checkout-review.svg', exportFile.svg)
