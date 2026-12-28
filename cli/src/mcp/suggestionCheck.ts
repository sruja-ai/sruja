import { isRecord } from '../../../src/model/guards.ts'
import type { Model } from '../../../src/model/types.ts'
import { packRefsOf } from '../../../src/packs/registry.ts'
import { parseModel } from '../../../src/model/validate.ts'
import type { Registry } from '../../../src/packs/registry.ts'
import { applyPatch, isPatch, OperationError } from '../proposal.ts'
import { InputError } from '../readInput.ts'
import { operationRepair, patchRepair, propertyRepair } from './repair.ts'
import type { Repair } from './repair.ts'
import { shapeProblems } from '../limits.ts'

/*
 * The one check a suggestion's patch goes through, whether it comes from the suggest_change tool
 * or from a turn the person asked for: its shape, that it holds against the open diagram, and
 * that what it makes is a diagram the packs parse. Checked against a copy in memory: nothing is
 * written, and a suggestion that fails is refused with a repair rather than shown broken.
 */

/** Why a patch was refused, with the repair pointed at the `patch` it was given as. */
export type PatchProblem = { message: string; repair?: Repair }

/** The repair for a patch that is not one at all, or that cannot be read as a change. */
export const PATCH_REPAIR: Repair = { pointer: '/patch', expectedType: 'object', hint: 'Supply a version 1 patch with operations that hold against the open diagram, as review_preview takes it.' }

/** The repair a patch check returns, pointed at the `patch` argument rather than at a preview's `proposal`. */
const underPatch = (repair: Repair): Repair => ({ ...repair, pointer: repair.pointer.replace(/^\/proposal(?=\/|$)/, '/patch') })

/** The packs the open diagram runs with. Throws InputError when it lists one this command does not have. */
export async function packsOf(diagram: Record<string, unknown>, registry: Registry) {
  await registry.whenLoaded()
  const active = registry.activeFor(packRefsOf(diagram))
  if (active.leftOut.length > 0) throw new InputError(`the open diagram lists a pack this command does not have: ${active.leftOut.map((leftOut) => leftOut.id).join(', ')}`)
  return active.packs
}

/** What is wrong with a suggestion's patch, or null when it holds against the open diagram and makes a diagram the packs parse. Throws InputError for a pack the command does not have. */
export async function suggestionPatchProblem(patch: unknown, diagram: Record<string, unknown>, registry: Registry): Promise<PatchProblem | null> {
  if (!isRecord(patch) || !isPatch(patch)) return { message: '"patch" must be a patch, with a patchVersion and operations', repair: PATCH_REPAIR }
  // A patch is two fields and nothing else: evidence, decisions and packs are never an agent's to carry in on a suggestion.
  if (Object.keys(patch).some((key) => key !== 'patchVersion' && key !== 'operations')) {
    return { message: 'patch: keep only patchVersion and operations on it', repair: { pointer: '/patch', expectedType: 'object', hint: 'Keep only patchVersion and operations on the patch.' } }
  }
  const shape = shapeProblems(patch)
  if (shape.length > 0) return { message: shape.join('; ') }
  const packs = await packsOf(diagram, registry)
  const repair = patchRepair(patch, diagram as Model, packs)
  if (repair) return { message: `patch: ${repair.pointer} ${repair.hint}`, repair: underPatch(repair) }
  let proposed: Model
  try {
    proposed = applyPatch(diagram as Model, patch)
  } catch (error) {
    if (error instanceof OperationError) {
      const fix = operationRepair(error, patch)
      return { message: `patch: ${fix.pointer} ${fix.hint}`, repair: underPatch(fix) }
    }
    if (!(error instanceof InputError)) throw error
    return { message: error.message, repair: PATCH_REPAIR }
  }
  const parsed = await parseModel(proposed, packs)
  if (parsed.ok) return null
  const fix = propertyRepair(patch, diagram as Model, packs)
  return fix
    ? { message: `patch: ${fix.pointer} ${fix.hint}`, repair: underPatch(fix) }
    : { message: `patch: the change does not hold as a diagram (${parsed.errors[0] ?? 'it cannot be read'})`, repair: PATCH_REPAIR }
}
