import { isRecord } from '../../../src/model/guards.ts'
import type { Model } from '../../../src/model/types.ts'
import { packRefsOf } from '../../../src/packs/registry.ts'
import { parseModel } from '../../../src/model/validate.ts'
import type { Registry } from '../../../src/packs/registry.ts'
import { MAX_REASON_CHARS, MAX_SOURCE_FILE_CHARS } from '../link/limits.ts'
import type { LinkSession } from '../link/session.ts'
import { shapeProblems } from '../limits.ts'
import { applyPatch, isPatch, OperationError } from '../proposal.ts'
import { InputError } from '../readInput.ts'
import { schema, toolOf, TRUST } from './contract.ts'
import { operationRepair, patchRepair, propertyRepair } from './repair.ts'
import type { Repair } from './repair.ts'
import { boundedText, refused } from './tools.ts'
import type { McpContext, ToolResult } from './tools.ts'

/*
 * The three tools the server has only while the local link is on. They read what the editor page
 * shared, hold one suggestion for the person, and end the link. None of them writes a file, and
 * none of them can accept, answer or put aside anything: that stays the person's, on the page.
 */

const { $defs, object, string, strings, filledText, revision, trust, patch } = schema

const REVISION = /^sha256:[0-9a-f]{64}$/

/** Where a suggestion comes from: a file, and a line in it. */
const source = object({ file: filledText, line: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } }, ['file'])
/** A suggestion as it is held and as it comes back. */
const suggestion = object({ baseRevision: revision, patch, reason: filledText, source })

const inputs = {
  open_diagram: object({}),
  suggest_change: { $defs, ...suggestion },
  stop_link: object({}),
}

const outputs = {
  // The open diagram and the waiting suggestion are left out until the page has shared one.
  open_diagram: { $defs, ...object({
    trust, file: string, fileRevision: { anyOf: [revision, { type: 'null' }] },
    revision, name: string, selection: object({ nodes: strings, edges: strings }), diagram: { type: 'object' }, suggestion,
  }, ['trust', 'file', 'fileRevision']) },
  suggest_change: { $defs, ...object({ trust, file: string, revision, held: { const: true }, suggestion }) },
  stop_link: object({ trust, file: string, stopped: { const: true } }),
}

export const LINK_TOOLS = [
  toolOf(
    'open_diagram',
    'Read the diagram the person has open in the local editor as it is now, with their unsaved changes, its selection and its revision, and the suggestion waiting for them. Read-only. While the person has another diagram open, the diagram, its name, the selection and the revision are left out.',
    inputs.open_diagram, outputs.open_diagram,
  ),
  toolOf(
    'suggest_change',
    'Hold one patch as a suggestion for the person, made against the revision open_diagram returned and with its reason and source. Nothing is applied: the person chooses. One waits at a time.',
    inputs.suggest_change, outputs.suggest_change,
  ),
  toolOf(
    'stop_link',
    'End the local link now. The editor page loses its access at once, and nothing more can be read or suggested. Use it when the person asks to stop.',
    inputs.stop_link, outputs.stop_link,
  ),
]

type LinkContext = McpContext & { link: LinkSession }

const PATCH_REPAIR: Repair = { pointer: '/patch', expectedType: 'object', hint: 'Supply a version 1 patch with operations that hold against the open diagram, as review_preview takes it.' }

/** The repair a patch check returns, pointed at the `patch` argument of this tool rather than at a preview's `proposal`. */
const underPatch = (repair: Repair): Repair => ({ ...repair, pointer: repair.pointer.replace(/^\/proposal(?=\/|$)/, '/patch') })

const stopped = (): ToolResult => refused('the link was stopped, so the editor is no longer connected. Start the command again to open it.', 'input_error')

/** What is wrong with a suggestion's reason or source, as a repair, or null. */
function wordsProblem(args: Record<string, unknown>): Repair | null {
  if (typeof args.reason !== 'string' || args.reason.trim() === '' || args.reason.length > MAX_REASON_CHARS) {
    return { pointer: '/reason', expectedType: 'string', hint: `Say why the change is suggested, in at most ${MAX_REASON_CHARS} characters.` }
  }
  const from = args.source
  if (!isRecord(from) || typeof from.file !== 'string' || from.file.trim() === '' || from.file.length > MAX_SOURCE_FILE_CHARS) {
    return { pointer: '/source', expectedType: 'object', hint: 'Name the file the suggestion comes from, and its line when it has one.' }
  }
  if (from.line !== undefined && (typeof from.line !== 'number' || !Number.isSafeInteger(from.line) || from.line < 1)) {
    return { pointer: '/source/line', expectedType: 'integer', hint: 'The line is a whole number from 1.' }
  }
  return null
}

/** The packs the open diagram runs with. Throws InputError when it lists one this command does not have. */
async function packsOf(diagram: Record<string, unknown>, registry: Registry) {
  await registry.whenLoaded()
  const active = registry.activeFor(packRefsOf(diagram))
  if (active.leftOut.length > 0) throw new InputError(`the open diagram lists a pack this command does not have: ${active.leftOut.map((leftOut) => leftOut.id).join(', ')}`)
  return active.packs
}

const openDiagram = (link: LinkSession): ToolResult =>
  boundedText({
    trust: TRUST,
    file: link.file,
    fileRevision: link.fileRevision,
    ...(link.opened === null
      ? {}
      : { revision: link.opened.revision, name: link.opened.name, selection: link.opened.selection, diagram: link.opened.diagram }),
    ...(link.suggestion === null ? {} : { suggestion: link.suggestion }),
  })

async function suggestChange(args: Record<string, unknown>, context: LinkContext): Promise<ToolResult> {
  const { link, registry } = context
  if (link.stopped) return stopped()
  const shape = shapeProblems(args)
  if (shape.length > 0) return refused(shape.join('; '))
  const opened = link.opened
  if (opened === null) return refused('nothing is open in the editor for the agent: the person has another diagram open, or the page has shared none. Ask the person to open the linked diagram first.')
  if (typeof args.baseRevision !== 'string' || !REVISION.test(args.baseRevision)) {
    return refused('"baseRevision" must be the revision open_diagram returned for the open diagram', 'input_error', {
      pointer: '/baseRevision', expectedType: 'string', hint: 'Read the open diagram with open_diagram and use its revision.',
    })
  }
  if (args.baseRevision !== opened.revision) {
    return refused(`stale revision: the open diagram is now ${opened.revision}, and the suggestion was made for ${args.baseRevision}. Read it again with open_diagram.`, 'stale_revision')
  }
  const words = wordsProblem(args)
  if (words !== null) return refused('the suggestion needs a reason and a source', 'input_error', words)

  // The patch is checked the way a preview checks it, against a copy in memory: a suggestion that does not hold is refused here, with a repair, rather than shown broken.
  const patch = args.patch
  if (!isRecord(patch) || !isPatch(patch)) return refused('"patch" must be a patch, with a patchVersion and operations', 'input_error', PATCH_REPAIR)
  // A patch is two fields and nothing else: evidence, decisions and packs are never an agent's to carry in on a suggestion.
  if (Object.keys(patch).some((key) => key !== 'patchVersion' && key !== 'operations')) {
    return refused('patch: keep only patchVersion and operations on it', 'input_error', { pointer: '/patch', expectedType: 'object', hint: 'Keep only patchVersion and operations on the patch.' })
  }
  const patchShape = shapeProblems(patch)
  if (patchShape.length > 0) return refused(patchShape.join('; '))
  const packs = await packsOf(opened.diagram, registry)
  const repair = patchRepair(patch, opened.diagram as Model, packs)
  if (repair) return refused(`patch: ${repair.pointer} ${repair.hint}`, 'input_error', underPatch(repair))
  // The patch is checked the way a preview checks it, against a copy in memory: it must hold, and what it makes must be
  // a diagram the packs parse. A suggestion that fails is refused here, with a repair, rather than shown broken.
  let proposed: Model
  try {
    proposed = applyPatch(opened.diagram as Model, patch)
  } catch (error) {
    if (error instanceof OperationError) {
      const fix = operationRepair(error, patch)
      return refused(`patch: ${fix.pointer} ${fix.hint}`, 'input_error', underPatch(fix))
    }
    if (!(error instanceof InputError)) throw error
    return refused(error.message, 'input_error', PATCH_REPAIR)
  }
  const parsed = await parseModel(proposed, packs)
  if (!parsed.ok) {
    const fix = propertyRepair(patch, opened.diagram as Model, packs)
    return fix
      ? refused(`patch: ${fix.pointer} ${fix.hint}`, 'input_error', underPatch(fix))
      : refused(`patch: the change does not hold as a diagram (${parsed.errors[0] ?? 'it cannot be read'})`, 'input_error', PATCH_REPAIR)
  }

  const held = link.hold({ baseRevision: args.baseRevision, patch, reason: args.reason as string, source: args.source })
  if (held.ok) return boundedText({ trust: TRUST, file: link.file, revision: opened.revision, held: true, suggestion: held.held })
  if (held.reason === 'stale') {
    return refused(`stale revision: the open diagram is now ${link.opened?.revision}, and the suggestion was made for ${args.baseRevision}. Read it again with open_diagram.`, 'stale_revision')
  }
  if (held.reason === 'waiting') return refused('a suggestion is already waiting for the person. Wait until they have looked at it before making another.')
  if (held.reason === 'stopped') return stopped()
  return refused('the suggestion is not whole', 'input_error', PATCH_REPAIR)
}

/** Answers one of the link's tools. Without a link on, every name is refused as one the server does not have. */
export async function callLinkTool(name: string, args: Record<string, unknown>, context: McpContext): Promise<ToolResult> {
  const link = context.link
  if (link === undefined) return refused(`there is no tool named "${name}"`)
  try {
    if (name === 'open_diagram') return link.stopped ? stopped() : openDiagram(link)
    // Once stopped, the link stays stopped: a second stop is refused like every other ask.
    if (name === 'stop_link') {
      if (link.stopped) return stopped()
      link.stop()
      return boundedText({ trust: TRUST, file: link.file, stopped: true })
    }
    if (name === 'suggest_change') return await suggestChange(args, { ...context, link })
    return refused(`there is no tool named "${name}"`)
  } catch (error) {
    if (error instanceof InputError) return refused(error.message, 'input_error')
    throw error
  }
}
