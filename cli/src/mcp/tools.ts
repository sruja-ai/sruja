import { decisionContext } from './decisionContext.ts'
import { projectContext } from './projectContext.ts'
import { drawDiagram } from './draw.ts'
import { DEFAULT_MAX_AGE_DAYS } from '../../../src/io/resources/matchResources.ts'
import { compareResourceFiles } from '../resources.ts'
import { inputRepair, operationRepair, patchRepair, propertyRepair, proposalRepair } from './repair.ts'
import type { Repair } from './repair.ts'
import { TRUST } from './contract.ts'
import type { ErrorCode } from './contract.ts'
import { isRecord } from '../../../src/model/guards.ts'
import { packRefsOf } from '../../../src/packs/registry.ts'
import type { Registry } from '../../../src/packs/registry.ts'
import type { PaletteEntry } from '../../../src/packs/types.ts'
import { StaleContext, systemContext } from '../context.ts'
import { contextArgs } from '../contextArgs.ts'
import { diffData } from '../diffData.ts'
import { RECORDS_GUIDANCE, policyRecordsData } from '../policyRecordsData.ts'
import { proposedEvidence } from '../evidenceProposal.ts'
import { InputError, readSourceFile } from '../readInput.ts'
import type { SourceFile } from '../readInput.ts'
import { reviewData, questionData, blockingData, packsData } from '../reviewData.ts'
import { reviewDiagram, reviewSource } from '../review.ts'
import type { Review } from '../review.ts'
import { markProposalEvidence } from '../proposalEvidence.ts'
import { shapeProblems } from '../limits.ts'
import { calendarToday } from '../today.ts'
import { applyPatch, changedBetween, isPatch, OperationError, PATCH_VERSION } from '../proposal.ts'
import { resolveAllowedFile } from './paths.ts'
import type { GrantedRoot } from './paths.ts'
import type { LinkHost } from '../link/linkHost.ts'
import type { LinkSession } from '../link/session.ts'

/** Everything a tool of this server may read: the granted directories, the packs on this machine, the calendar date, which is asked for with each call, and the local link, when one is on. */
export type McpContext = { roots: readonly GrantedRoot[]; registry: Registry; today?: () => string; link?: LinkSession; linkHost?: LinkHost }

const todayOf = ({ today = calendarToday }: McpContext): string => today()

export type ToolResult = {
  content: { type: 'text'; text: string }[]
  structuredContent: Record<string, unknown>
  isError?: boolean
}

/** One tool's answer, or a refusal said in the same shape. */
export async function callTool(name: string, args: Record<string, unknown>, context: McpContext): Promise<ToolResult> {
  try {
    if (name === 'project_context') {
      if (Object.keys(args).length) return refused('project_context takes no arguments')
      return boundedText(await projectContext(context))
    }
    if (name === 'draw_diagram') return boundedText({
      trust: TRUST, diagram: drawDiagram(args),
      next: (context.roots[0]?.project
        ? 'Save only diagram in a new team proposal file under architecture/. Use a path relative to architecture/ for review_questions and, if requested and available, open_editor.'
        : 'Save only diagram to a new file in the first allowed directory. Use the relative path for review_questions.')
        + ' Never overwrite an existing diagram. Leave publishing and approval to a person.',
    })
    if (name === 'system_context') {
      const query = contextArgs(args)
      const path = await resolveAllowedFile(query.path, context.roots)
      return boundedText(await systemContext({ ...query, path }, context.registry))
    }
    if (name === 'review_open' || name === 'review_questions') return await reviewTool(name, args, context)
    if (name === 'review_diff') return await diffTool(args, context)
    if (name === 'review_preview') return await previewTool(args, context)
    if (name === 'resource_compare') return await resourceCompareTool(args, context)
    return refused(`there is no tool named "${name}"`)
  } catch (error) {
    if (error instanceof StaleContext) return refused(error.message, 'stale_revision')
    return refused(error instanceof Error ? error.message : String(error), error instanceof InputError ? 'input_error' : 'review_error')
  }
}

/** The most one answer may be, so a drawing at the file cap cannot return an unbounded review. */
export const MAX_RESPONSE_BYTES = 16 * 1024 * 1024

function refusalPayload(error: string, code: ErrorCode, repair: Repair = inputRepair): ToolResult {
  // Keep the original two-field text response for clients that check its exact shape.
  const text = JSON.stringify({ trust: TRUST, error }, null, 2)
  return { content: [{ type: 'text', text }], structuredContent: { trust: TRUST, error, code, ...(code === 'input_error' ? { repair } : {}) }, isError: true }
}

/** Bound both representations together, including errors that quote input. */
function boundedResult(result: ToolResult, limit: number): ToolResult {
  const size = Buffer.byteLength(JSON.stringify(result))
  if (size <= limit) return result
  return refusalPayload(`the review is ${size} bytes, over the ${limit}-byte response limit. Narrow the drawing, or ask for less at once.`, 'response_too_large')
}

/** A refusal in the shape of an answer: `{ trust, error }`, with a code and, for an input fault, a repair hint. */
export function refused(error: string, code: ErrorCode = 'input_error', repair?: Repair): ToolResult {
  return boundedResult(refusalPayload(error, code, repair), MAX_RESPONSE_BYTES)
}

export function boundedText(value: Record<string, unknown>, limit: number = MAX_RESPONSE_BYTES): ToolResult {
  const text = JSON.stringify(value, null, 2)
  return boundedResult({ content: [{ type: 'text', text }], structuredContent: value }, limit)
}

function stringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || value === '') throw new InputError(`"${key}" must be a non-empty string`)
  return value
}

async function reviewFile(path: string, context: McpContext): Promise<Review> {
  const file = await readSourceFile(await resolveAllowedFile(path, context.roots))
  return await reviewSource(file, context.registry)
}

async function reviewTool(name: string, args: Record<string, unknown>, context: McpContext): Promise<ToolResult> {
  const review = await reviewFile(stringArg(args, 'path'), context)
  const questions = review.questions.map(questionData)
  if (name === 'review_questions') return boundedText({ trust: TRUST, file: review.file.path, revision: review.file.revision, questions })
  // The published output schema of review_open takes no other fields, so the CLI's pack warnings stay out.
  const { packWarnings: _packWarnings, ...data } = reviewData(review, policyRecordsData(review, todayOf(context)))
  return boundedText({ trust: TRUST, ...data })
}

async function diffTool(args: Record<string, unknown>, context: McpContext): Promise<ToolResult> {
  const before = await reviewFile(stringArg(args, 'beforePath'), context)
  const after = await reviewFile(stringArg(args, 'afterPath'), context)
  return boundedText({
    trust: TRUST,
    before: { file: before.file.path, revision: before.file.revision },
    after: { file: after.file.path, revision: after.file.revision },
    ...diffData(before, after),
  })
}

async function resourceCompareTool(args: Record<string, unknown>, context: McpContext): Promise<ToolResult> {
  const paths = {
    mappingPath: stringArg(args, 'mappingPath'), inventoryPath: stringArg(args, 'inventoryPath'), diagramPath: stringArg(args, 'diagramPath'),
  }
  const maxAgeDays = args.maxAgeDays === undefined ? DEFAULT_MAX_AGE_DAYS : args.maxAgeDays
  if (typeof maxAgeDays !== 'number' || !Number.isSafeInteger(maxAgeDays) || maxAgeDays < 0) {
    throw new InputError('"maxAgeDays" must be a non-negative whole number')
  }
  const report = await compareResourceFiles(paths, maxAgeDays, context.registry,
    async (path) => readSourceFile(await resolveAllowedFile(path, context.roots)))
  return boundedText({ trust: TRUST, ...report })
}

/** The diagram a proposal holds, or a refusal: a proposal is one diagram object, never a saved bundle. */
function proposalOf(proposal: unknown): Record<string, unknown> {
  if (!isRecord(proposal) || !Array.isArray(proposal.nodes)) throw new InputError('proposal: must be one diagram object, with a nodes array')
  return proposal
}

async function previewTool(args: Record<string, unknown>, context: McpContext): Promise<ToolResult> {
  const path = stringArg(args, 'path')
  const baseRevision = stringArg(args, 'baseRevision')
  if (args.proposal === undefined && args.evidence === undefined) throw new InputError('review_preview: pass a proposal, evidence or both')
  // Evidence may come without a change, and is then previewed with the file as it is.
  const requested = args.proposal === undefined ? { patchVersion: PATCH_VERSION, operations: [] } : args.proposal

  // The approved file is read again: what is previewed is the proposal against what is there now.
  const file: SourceFile = await readSourceFile(await resolveAllowedFile(path, context.roots))
  if (file.revision !== baseRevision) {
    return refused(`stale revision: the file is now ${file.revision}, and the preview was asked for ${baseRevision}. Open it again.`, 'stale_revision')
  }

  const base = await reviewSource(file, context.registry)
  const evidence = args.evidence === undefined ? undefined : proposedEvidence(base, args.evidence, todayOf(context))
  // A proposal is held to the same shape limits as a file, both as asked and as it would stand:
  // one operation may carry text that a later one would overwrite.
  const askedShape = shapeProblems(requested)
  if (askedShape.length > 0) return refused(askedShape.join('; '))
  // A patch is applied to the file as opened, so what it does not name is kept; a whole diagram is
  // taken as it is. Both are held to the same review below.
  let proposal: Record<string, unknown>
  try {
    if (isRecord(requested) && isPatch(requested)) {
      const repair = patchRepair(requested, base.model, base.packs)
      if (repair) return refused(`proposal: ${repair.pointer} ${repair.hint}`, 'input_error', repair)
      proposal = applyPatch(base.model, requested)
    } else proposal = proposalOf(requested)
  } catch (error) {
    if (!(error instanceof InputError)) throw error
    if (error instanceof OperationError) {
      const repair = operationRepair(error, isRecord(requested) ? requested : undefined)
      return refused(`proposal: ${repair.pointer} ${repair.hint}`, 'input_error', repair)
    }
    return refused(error.message, 'input_error', proposalRepair)
  }
  const proposedShape = shapeProblems(proposal)
  if (proposedShape.length > 0) return refused(proposedShape.join('; '))

  // The packs of the file and of the proposal together: a proposal cannot hide a question by leaving one out.
  // The file's own list is read from the drawing, not from the review, whose packs include the synthetic custom one.
  const byId = new Map<string, { id: string; version?: string }>()
  for (const ref of base.model.packs) byId.set(ref.id, ref)
  for (const ref of packRefsOf(proposal)) byId.set(ref.id, ref)

  // The block types of both, for the same reason: dropping a definition would make its blocks generic and skip their rules.
  const blocks = new Map<string, PaletteEntry>()
  const proposedBlocks = Array.isArray(proposal.blocks) ? proposal.blocks.filter((entry): entry is PaletteEntry => isRecord(entry) && typeof entry.type === 'string') : []
  for (const entry of [...(base.model.blocks ?? []), ...proposedBlocks]) blocks.set(entry.type, entry)

  // The policies of the file and its evidence and decisions, whatever the proposal says of them: neither which questions the
  // team asks nor what a person decided is the agent's to change.
  const { policies: _policies, policyRecords: _records, ...ofTheAgent } = proposal
  const { policies, policyRecords } = base.model
  const asked = { ...ofTheAgent, ...(policies !== undefined && { policies }), ...(policyRecords !== undefined && { policyRecords }) }

  // What the agent changed is marked as generated where it enters the review, so a proposal cannot
  // pass for a decision by claiming its own values were chosen by a person.
  const marked = markProposalEvidence(base.model, asked)
  const blockShapes = base.model.blockShapes && (marked.blockShapes === undefined || isRecord(marked.blockShapes))
    ? { ...base.model.blockShapes, ...marked.blockShapes }
    : marked.blockShapes
  let preview: Review
  try {
    preview = await reviewDiagram(
      { ...marked, ...(blockShapes === undefined ? {} : { blockShapes }), packs: [...byId.values()], ...(blocks.size === 0 ? {} : { blocks: [...blocks.values()] }) },
      context.registry,
      file,
    )
  } catch (error) {
    if (error instanceof InputError && isRecord(requested) && isPatch(requested)) {
      const repair = propertyRepair(requested, base.model, base.packs)
      if (repair) return refused(`proposal: ${repair.pointer} ${repair.hint}`, 'input_error', repair)
      return refused(error.message, 'input_error', proposalRepair)
    }
    throw error
  }

  const changed = changedBetween(base.model, preview.model)
  const decisions = decisionContext(base.model, preview.model, changed)
  const records = policyRecordsData(preview, todayOf(context))
  return boundedText({
    trust: TRUST,
    file: file.path,
    // Echoed from the file as read now, not from the request: this is the revision the check was made against.
    revision: file.revision,
    applied: false,
    packs: packsData(preview.packs),
    changed,
    ...(decisions && { decisionContext: decisions }),
    questions: preview.questions.map(questionData),
    blocking: blockingData(preview.blocking),
    ...(records && { policyRecords: records }),
    ...(evidence && { proposedEvidence: { guidance: RECORDS_GUIDANCE, records: evidence } }),
  })
}
