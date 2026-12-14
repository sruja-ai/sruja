import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { runRules } from '../rules/engine.ts'
import { openedTrap } from './fixtures.ts'

/*
 * The trap drawing of the fix plan: a connected design that looks careful, and that the rules once asked nothing about. Each
 * check the plan asked for has its own tests; this holds the drawing to the plan's own "done when".
 */
describe('the trap drawing', () => {
  it('is asked the seven questions the fix plan wrote rules for, and the two gentle ones about its open door and its shared store', async () => {
    const rules = [...new Set(runRules(await openedTrap(), [core]).map((finding) => finding.ruleId))].toSorted()

    expect(rules).toEqual([
      'core-access-unsaid',
      'core-call-loop',
      'core-client-reaches-store',
      'core-dual-write',
      'core-load-balancer-one-instance',
      'core-retry-amplification',
      'core-shared-database',
      'core-tenancy-unsaid',
      'core-timeout-budget',
    ])
  })
})
