import { createInterface } from 'node:readline'
import { freshnessOf, freshnessWords } from '../../src/io/freshness.ts'
import { systemContext } from './context.ts'
import { parseContextCommand } from './contextArgs.ts'
import { diffData } from './diffData.ts'
import { allowedRoots } from './mcp/paths.ts'
import { serveMcp } from './mcp/server.ts'
import { libraryReport } from './library.ts'
import { nodeRegistry } from './packs.ts'
import { projectCheck } from './projectCheck.ts'
import { policyRecordsData } from './policyRecordsData.ts'
import { InputError, readSourceFile } from './readInput.ts'
import { blockingText, reviewText } from './report.ts'
import { reviewData } from './reviewData.ts'
import { resourcesCommand } from './resources.ts'
import { reviewsForDiff, reviewSource } from './review.ts'
import type { Review } from './review.ts'
import { calendarToday } from './today.ts'
import type { Finding } from '../../src/rules/types.ts'

/** Where a command writes: the lines it says, and the lines it complains in. */
export type Io = { out: (line: string) => void; err: (line: string) => void }

export const consoleIo: Io = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
}

const HELP = `sruja · a headless review of a diagram

Usage:
  sruja project-check <root> <entry>  Validate linked project files under a local directory
  sruja check [--json] <file...>     Review files and exit 1 when an invariant is violated
  sruja questions [--json] <file...> Review files and always exit 0 when the review completed
  sruja diff [--json] [--gate] <before> <after>  What changed between two versions of a drawing;
                                    --gate exits 1 when the change adds an invariant
  sruja freshness [--json] [--gate] <file...>  What changed since the saved review in each file;
                                    --gate exits 1 when one has changed since it was reviewed
  sruja context [--json] <file> [--system ID] [--diagram ID] [--component ID | --flow ID]
                [--links all|URL] [--offset N --revision SHA]  Read system context as JSON
  sruja library [--json] <library> [<diagram>]  Check a block library, or preview adding it to a
                                    diagram; exits 1 when it cannot be added, and writes nothing
  sruja resources [--json] [--max-age-days N] <mapping> [<inventory> <diagram>]
                                    Check a resource mapping or compare a local inventory with a diagram
  sruja mcp --allow <dir> [--allow <dir>...]  Serve the review over stdio for an agent
  sruja --help                      This text

Exit codes for check: 0 no blocking finding, 1 an invariant is violated, 2 the check could not run.
Input errors take precedence over rule evaluation.
`

type ParsedArgs = { json: boolean; gate: boolean; files: string[] }

/** Reads the options a command takes, refusing ones it does not know. `gate` is only taken where it means something. */
function parseArgs(args: readonly string[], command: string, options: { gate?: boolean } = {}): ParsedArgs {
  let json = false
  let gate = false
  const files: string[] = []
  for (const arg of args) {
    if (arg === '--json') json = true
    else if (arg === '--gate' && options.gate) gate = true
    else if (arg.startsWith('-')) throw new InputError(`${command}: unknown option "${arg}"`)
    else files.push(arg)
  }
  return { json, gate, files }
}

/** Runs one command and returns the exit code. `today` gives the calendar date that evidence and decisions go by. */
export async function runCli(argv: readonly string[], io: Io = consoleIo, today: () => string = calendarToday): Promise<number> {
  const [command, ...rest] = argv
  try {
    if (command === undefined || command === '--help' || command === 'help') {
      io.out(HELP)
      return 0
    }
    if (command === 'context') {
      io.out(JSON.stringify(await systemContext(parseContextCommand(rest), nodeRegistry())))
      return 0
    }
    if (command === 'project-check') return await projectCheck(rest, io)
    if (command === 'check') return await check(rest, io)
    if (command === 'questions') return await questions(rest, io, today())
    if (command === 'diff') return await diff(rest, io)
    if (command === 'freshness') return await freshness(rest, io)
    if (command === 'library') return await library(rest, io)
    if (command === 'resources') return await resourcesCommand(rest, io, nodeRegistry())
    if (command === 'mcp') return await mcp(rest, io, today)
    throw new InputError(`unknown command "${command}"`)
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error))
    return 2
  }
}

/** Reviews each named file, and writes what came of it. */
async function reviewsOf(files: readonly string[]): Promise<Review[]> {
  const registry = nodeRegistry()
  const reviews: Review[] = []
  for (const path of files) reviews.push(await reviewSource(await readSourceFile(path), registry))
  return reviews
}

/** Writes each review, and with `today` how the policy checks of the diagram stand on that date. */
function writeReviews(reviews: readonly Review[], json: boolean, io: Io, today?: string): void {
  const recordsOf = (review: Review) => (today === undefined ? undefined : policyRecordsData(review, today))
  if (json) {
    io.out(JSON.stringify(reviews.map((review) => reviewData(review, recordsOf(review))), null, 2))
    return
  }
  for (const review of reviews) {
    for (const line of reviewText(review, recordsOf(review))) io.out(line)
    for (const line of blockingText(review)) io.out(line)
  }
}

async function check(args: readonly string[], io: Io): Promise<number> {
  const { json, files } = parseArgs(args, 'check')
  if (files.length === 0) throw new InputError('check: name at least one diagram file')
  const reviews = await reviewsOf(files)
  writeReviews(reviews, json, io)
  return reviews.some((review) => review.blocking.length > 0) ? 1 : 0
}

async function questions(args: readonly string[], io: Io, today: string): Promise<number> {
  const { json, files } = parseArgs(args, 'questions')
  if (files.length === 0) throw new InputError('questions: name at least one diagram file')
  writeReviews(await reviewsOf(files), json, io, today)
  // Reading the questions is not the gate: only input that cannot be read makes this exit 2.
  return 0
}

/**
 * What one blocking finding is known by to the gate diff: its rule, its subject and its property,
 * kept apart however their names read — an id may carry a colon, so a joined text would call two
 * different findings the same. Its outcome is left out, so a change that only confirms a number is
 * not read as a new invariant: the invariant was already there, waiting to be proven.
 */
const identityOf = (finding: Finding): string => JSON.stringify([finding.ruleId, finding.targetId, finding.propertyKey ?? null])

/**
 * The same invariant as the gate names it, in the text of a diff and in `addedInvariants`: the rule, what
 * it is about, how it came out, and which property it is about when it is about one — as every release
 * since v0.2.0 has named it. The name is for reading, and for a CI that matches it; which invariants are
 * new is decided by `identityOf`, which leaves the outcome out.
 */
const saidInvariant = (finding: Finding): string =>
  `${finding.ruleId}@${finding.targetId}:${finding.outcome ?? 'violated'}${finding.propertyKey === undefined ? '' : `:${finding.propertyKey}`}`

function newInvariants(before: Review | undefined, after: Review): string[] {
  // The gate reads only what the change made worse: an invariant the later drawing has and the
  // earlier one did not. One that was already there, or one the change settles, does not fail it.
  const had = new Set(before?.blocking.map(identityOf))
  return [...new Map(after.blocking.filter((finding) => !had.has(identityOf(finding))).map((finding) => [identityOf(finding), finding] as const)).values()].sort(
    (one, other) => saidInvariant(one).localeCompare(saidInvariant(other)),
  ).map(saidInvariant)
}

function compareFiles(oldReviews: Review[], newReviews: Review[]) {
  const [first] = oldReviews
  const [last] = newReviews
  if (first && last && oldReviews.length === 1 && newReviews.length === 1) {
    return { ...diffData(first, last), addedInvariants: newInvariants(first, last) }
  }

  const before = new Map(oldReviews.map((review) => [review.name, review]))
  const after = new Map(newReviews.map((review) => [review.name, review]))
  const result: ReturnType<typeof diffData> & { addedInvariants: string[] } = {
    lines: [], settled: [], added: [], kept: [], addedInvariants: [],
  }
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const previous = before.get(name)
    const current = after.get(name)
    const label = name === undefined ? '(unnamed)' : JSON.stringify(name)
    const qualify = (line: string) => `${label}: ${line}`
    if (!current) {
      result.lines.push(`removed diagram ${label}`)
      continue
    }
    result.addedInvariants.push(...newInvariants(previous, current).map(qualify))
    if (!previous) {
      result.lines.push(`added diagram ${label}`)
      continue
    }
    const changes = diffData(previous, current)
    for (const key of ['lines', 'settled', 'added', 'kept'] as const) {
      for (const line of changes[key]) result[key].push(qualify(line))
    }
  }
  return result
}

async function diff(args: readonly string[], io: Io): Promise<number> {
  const { json, gate, files } = parseArgs(args, 'diff', { gate: true })
  if (files.length !== 2) throw new InputError('diff: name exactly two diagram files, before and after')
  const [beforePath, afterPath] = files as [string, string]
  const registry = nodeRegistry()
  const before = await readSourceFile(beforePath)
  const oldReviews = await reviewsForDiff(before, registry)
  const after = await readSourceFile(afterPath)
  const { addedInvariants: added, ...diff } = compareFiles(oldReviews, await reviewsForDiff(after, registry))

  if (json) {
    io.out(
      JSON.stringify(
        {
          before: { file: before.path, revision: before.revision },
          after: { file: after.path, revision: after.revision },
          ...diff,
          ...(gate ? { addedInvariants: added } : {}),
        },
        null,
        2,
      ),
    )
  } else {
    io.out(`${before.path} → ${after.path}`)
    if (diff.lines.length === 0) io.out('  nothing changed')
    for (const line of diff.lines) io.out(`  ${line}`)
    if (gate) {
      if (added.length === 0) io.out('  no invariant was added')
      for (const finding of added) io.out(`  new invariant: ${finding}`)
    }
  }
  return gate && added.length > 0 ? 1 : 0
}

/**
 * Says, for each file, what changed since the review saved in it (roadmap #173). `--gate` exits 1
 * when a drawing changed after it was reviewed, and 2 when a saved review cannot be read at all; a
 * drawing never reviewed, or one whose checked date has no baseline to compare against, does not
 * fail it.
 */
async function freshness(args: readonly string[], io: Io): Promise<number> {
  const { json, gate, files } = parseArgs(args, 'freshness', { gate: true })
  if (files.length === 0) throw new InputError('freshness: name at least one diagram file')
  const all = (await reviewsOf(files)).map((review) => ({ file: review.file.path, fresh: freshnessOf(review.model, review.packs) }))
  if (json) io.out(JSON.stringify(all.map(({ file, fresh }) => ({ file, ...fresh })), null, 2))
  else for (const { file, fresh } of all) io.out(`${file}: ${freshnessWords(fresh).join('; ')}`)
  if (!gate) return 0
  // A baseline that cannot be read is an input fault, not a clean drawing: it is never a pass.
  if (all.some(({ fresh }) => fresh.baselineUnreadable)) return 2
  return all.some(({ fresh }) => fresh.changedSince > 0) ? 1 : 0
}

/** Checks a block library, and with a diagram previews what adding it would do. Exits 1 when it cannot be added. */
async function library(args: readonly string[], io: Io): Promise<number> {
  const { json, files } = parseArgs(args, 'library')
  const [libraryPath, diagramPath] = files
  if (libraryPath === undefined || files.length > 2) throw new InputError('library: name a block library file, and at most one diagram file')
  const report = await libraryReport(libraryPath, diagramPath, nodeRegistry())
  if (json) io.out(JSON.stringify(report.data, null, 2))
  else for (const line of report.lines) io.out(line)
  return report.canBeAdded ? 0 : 1
}

/**
 * Serves the review over stdio until the input ends. Every directory must be granted with
 * `--allow`; the server reaches nothing else, and never writes.
 */
async function mcp(args: readonly string[], io: Io, today: () => string): Promise<number> {
  const allow: string[] = []
  for (let at = 0; at < args.length; at++) {
    const arg = args[at]
    if (arg !== '--allow') throw new InputError(`mcp: unknown option "${arg}"`)
    const directory = args[at + 1]
    if (directory === undefined) throw new InputError('mcp: --allow needs a directory')
    allow.push(directory)
    at++
  }
  if (allow.length === 0) throw new InputError('mcp: grant at least one directory with --allow <dir>')

  const roots = await allowedRoots(allow)
  const input = createInterface({ input: process.stdin })
  try {
    await serveMcp({ roots, registry: nodeRegistry(), today }, input, io.out)
  } finally {
    input.close()
  }
  return 0
}
