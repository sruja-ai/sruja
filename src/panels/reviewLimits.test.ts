import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { WAITING } from './reviewLimits.ts'

// The review says which cases are not asked about yet. It has to stop saying so of a case the moment a rule asks it.
it('lists as not asked about yet only what no rule asks', () => {
  const written = new Set(core.rules.map((rule) => rule.id))

  for (const waiting of WAITING) expect(written.has(waiting.rule), waiting.said).toBe(false)
})
