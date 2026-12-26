import { sameValue } from '../../src/io/compare.ts'
import { isRecord } from '../../src/model/guards.ts'
import type { Model, ModelEdge, ModelNode } from '../../src/model/types.ts'
import { allowedRoots, resolveAllowedFile } from './mcp/paths.ts'
import { nodeRegistry } from './packs.ts'
import { applyPatch, changedBetween } from './proposal.ts'
import { InputError, readSourceFile, textOf } from './readInput.ts'
import { reviewSource } from './review.ts'
import type { Io } from './run.ts'

type Entity = ModelEdge | ModelNode
type Change = { target: 'block' | 'connection'; id: string; field: string; status: 'present' | 'pending' | 'conflict'; references: number }

function fieldValue(entity: Entity, field: string) {
  if (field.startsWith('props.')) {
    const key = field.slice(6)
    return Object.hasOwn(entity.props, key) ? entity.props[key] : undefined
  }
  return entity[field as keyof Entity]
}

/** Compare final effects, so a later operation can supersede an earlier one in the same task. */
function progress(base: Model, planned: Model, current: Model) {
  const diff = changedBetween(base, planned)
  const changes: Change[] = []
  function assess(target: Change['target'], id: string, fields: string[]) {
    const list = target === 'block' ? 'nodes' : 'edges'
    const find = (model: Model) => model[list].find(item => item.id === id)
    const before = find(base)
    const after = find(planned)
    const now = find(current)
    const reused = !now && current[list === 'edges' ? 'nodes' : 'edges'].some(item => item.id === id)
    for (const field of fields) {
      const whole = !before || !after
      const matches = (other: Entity | undefined) => whole ? sameValue(now, other) :
        !!now && !!other && sameValue(fieldValue(now, field), fieldValue(other, field))
      const status = reused ? 'conflict' : matches(after) ? 'present' : matches(before) ? 'pending' : 'conflict'
      changes.push({ target, id, field, status, references: now?.externalLinks?.length ?? 0 })
    }
  }
  for (const id of diff.blocksAdded) assess('block', id, ['add'])
  for (const id of diff.blocksRemoved) assess('block', id, ['remove'])
  for (const item of diff.blocksChanged) assess('block', item.id, item.fields)
  for (const id of diff.connectionsAdded) assess('connection', id, ['add'])
  for (const id of diff.connectionsRemoved) assess('connection', id, ['remove'])
  for (const item of diff.connectionsChanged) assess('connection', item.id, item.fields)
  return changes
}

function pendingPatch(changes: Change[], planned: Model) {
  const operations = changes.filter(item => item.status === 'pending').map(({ target, id, field }) => {
    const entity = planned[target === 'block' ? 'nodes' : 'edges'].find(item => item.id === id)
    if (field === 'remove') return { op: 'remove', target, id }
    if (field === 'add') return { op: 'add', target, value: entity }
    const value = fieldValue(entity!, field)
    const update = { op: 'update', target, id }
    if (!field.startsWith('props.')) return { ...update, changes: { [field]: value } }
    const key = field.slice(6)
    return value === undefined ? { ...update, removeProps: [key] } : { ...update, changes: { props: { [key]: value } } }
  })
  return { patchVersion: 1, operations }
}

async function summarize(paths: string[]) {
  const roots = await allowedRoots([process.cwd()])
  const load = async (index: number) => {
    try {
      return await readSourceFile(await resolveAllowedFile(paths[index]!, roots))
    } catch {
      throw new InputError(['Base', 'Task', 'Current'][index] + ' file unavailable. Check access within the working directory.')
    }
  }
  const [base, task, current] = await Promise.all([load(0), load(1), load(2)])
  let data: unknown
  try { data = JSON.parse(textOf(task)) } catch { throw new InputError('Task must be UTF-8 JSON.') }
  if (!isRecord(data) || data.version !== 1 || typeof data.intent !== 'string' ||
      !['reliability', 'security', 'performance', 'cost', 'design', 'maintenance'].includes(data.intent) ||
      typeof data.decision !== 'string' || !['proposed', 'changes-requested', 'accepted', 'declined'].includes(data.decision) ||
      !isRecord(data.proposal) || !Array.isArray(data.proposal.operations) || data.proposal.operations.length > 100) {
    throw new InputError('Expected a version 1 task with intent, decision and up to 100 patch operations.')
  }
  if (data.baseRevision !== base.revision) throw new InputError('Wrong base revision. Restore the exact file used for the proposal.')
  // Replacing an ID could change metadata outside the patch field vocabulary.
  const touched = new Set<string>()
  for (const operation of data.proposal.operations) {
    if (!isRecord(operation)) throw new InputError('Expected a patch operation.')
    const id = operation.op === 'add' && isRecord(operation.value) ? operation.value.id : operation.id
    if (typeof id !== 'string' || touched.has(id)) throw new InputError('Use one operation per entity ID.')
    touched.add(id)
  }
  const registry = nodeRegistry()
  const read = async (file: typeof base) => {
    const raw = JSON.parse(textOf(file))
    if (!isRecord(raw) || !Array.isArray(raw.nodes)) throw new Error()
    return { review: await reviewSource(file, registry), id: raw.documentId }
  }
  const [start, latest] = await Promise.all([read(base), read(current)]).catch(() => {
    throw new InputError('Check both standalone drawings and their required packs.')
  })
  if (start.id !== latest.id) throw new InputError('Different document IDs. Check the current file.')
  const planned = await (async () => {
    const model = applyPatch(start.review.model, data.proposal)
    const bytes = Buffer.from(JSON.stringify(model))
    return (await reviewSource({ ...base, bytes }, registry)).model
  })().catch(() => { throw new InputError('Invalid proposal. Preview it against the original diagram.') })
  const changes = progress(start.review.model, planned, latest.review.model)
  const safe = /^[a-zA-Z0-9_.:>-]{1,100}$/
  if (!changes.length || changes.length > 100 || changes.some(item => !safe.test(item.id) || !safe.test(item.field))) {
    throw new InputError('Use 1–100 changed fields with short public identifiers.')
  }
  const stale = current.revision !== base.revision
  const conflict = changes.some(change => change.status === 'conflict')
  const remaining = changes.some(change => change.status === 'pending')
  let invalid = false
  if (!conflict && remaining) {
    try {
      const result = applyPatch(latest.review.model, pendingPatch(changes, planned))
      await reviewSource({ ...current, bytes: Buffer.from(JSON.stringify(result)) }, registry)
    } catch {
      invalid = true
    }
  }
  const next = data.decision === 'declined' ? 'Stop. The recorded decision declined this proposal.' :
    conflict ? 'Resolve conflicts with the owner before preparing a new preview.' :
    invalid ? 'Pending changes no longer validate. Check dependencies and revise the proposal before preview.' :
    data.decision === 'changes-requested' ? 'Reconcile requested changes with the reviewer before continuing.' :
    remaining ? 'Preview only pending fields against the current revision and request review.' :
    'All listed effects are present. Verify the checks and request review without replaying the patch.'
  return {
    blocked: conflict || invalid || data.decision === 'declined' || data.decision === 'changes-requested',
    identity: start.id === undefined ? 'No document ID. Confirm these files share an origin.' : 'Matching document IDs.',
    version: 1, intent: data.intent, recordedDecision: data.decision, baseRevision: base.revision,
    taskRevision: task.revision, currentRevision: current.revision, stale, reviewRequired: true,
    decisionScope: 'Reported for the base only. No approval is inferred.',
    currentInvariants: latest.review.blocking.length, currentQuestions: latest.review.questions.length,
    checks: 'Run check on the current file. Verify external evidence separately.',
    references: 'Use context --links all on the current file and match target and ID. URLs and field values omitted.',
    changes, next,
  }
}

export async function handoff(args: readonly string[], io: Io) {
  const paths = args.filter(arg => arg !== '--json')
  if (paths.length !== 3 || paths.some(path => path.startsWith('-'))) throw new InputError('handoff takes a base, a task and a current diagram.')
  const report = await summarize(paths)
  if (args.includes('--json')) io.out(JSON.stringify(report))
  else for (const [key, value] of Object.entries(report)) {
    if (key === 'changes') {
      for (const item of report.changes) io.out(`${item.status}  ${item.target} ${item.id} / ${item.field}  (${item.references} references)`)
    } else io.out(key + '  ' + String(value))
  }
  return 0
}
