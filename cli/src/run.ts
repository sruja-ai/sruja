import { changedPolicyIds } from '../../src/io/reviewCoverage.ts'
import { policiesOf } from '../../src/model/appliedPolicies.ts'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { freshnessOf, freshnessWords } from '../../src/io/freshness.ts'
import { handoff } from './handoff.ts'
import { systemContext } from './context.ts'
import { parseContextCommand } from './contextArgs.ts'
import { architectureCheck } from './architectureCheck.ts'
import { compareFiles } from './diffData.ts'
import { allowedRoots, projectRoot } from './mcp/paths.ts'
import type { GrantedRoot } from './mcp/paths.ts'
import { serveMcp } from './mcp/server.ts'
import { writeBrowserOpener } from './link/browserOpener.ts'
import { packagedEditor } from './link/editorFiles.ts'
import { linkedFileIn, whyNotOpenable } from './link/linkedFile.ts'
import { serveLink } from './link/serveLink.ts'
import type { LinkServer } from './link/serveLink.ts'
import { createLinkSession } from './link/session.ts'
import type { LinkSession } from './link/session.ts'
import { libraryReport } from './library.ts'
import { nodeRegistry } from './packs.ts'
import { gitDrawing } from './gitDrawing.ts'
import { projectCheck } from './projectCheck.ts'
import { policyRecordsData } from './policyRecordsData.ts'
import { InputError, readSourceFile } from './readInput.ts'
import { blockingText, diffPackWarningLines, reviewText } from './report.ts'
import { diffPackWarningsData, reviewData } from './reviewData.ts'
import { resourcesCommand } from './resources.ts'
import { reviewsForDiff, reviewSource } from './review.ts'
import type { Review } from './review.ts'
import { calendarToday } from './today.ts'

/** Where a command writes: the lines it says, and the lines it complains in. */
export type Io = { out: (line: string) => void; err: (line: string) => void }

export const consoleIo: Io = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
}
// A host that closed the command's stderr pipe must not end the command on the next word said there: the error of the write is let go.
process.stderr.on('error', () => undefined)

const HELP = `sruja · a headless review of a diagram

Usage:
  sruja architecture-check <base> [--project <root> <entry>]   Compare committed JSON drawings since the merge base with HEAD
  sruja project-check <root> <entry>  Validate linked project files under a local directory
  sruja check [--json] <file...>     Review files and exit 1 when an invariant is violated
  sruja questions [--json] <file...> Review files and always exit 0 when the review completed
  sruja diff [--json] [--gate] [--lock-policies] [--gate-retry-growth] <before> <after>  What changed between two versions of a drawing;
                                    --gate exits 1 when the change adds an invariant,
                                    or loses the retry count that proved one
                                    --lock-policies exits 1 for changed policy definitions
                                    --gate-retry-growth exits 1 for increased or lost retry bounds
  sruja diff --base <ref> [--json] [--gate] [--lock-policies] [--gate-retry-growth] [<old-path>] <file>  Compare a local Git revision with a working file
  sruja freshness [--json] [--gate] <file...>  What changed since the saved review in each file;
                                    --gate exits 1 when one has changed since it was reviewed
  sruja handoff [--json] <base> <task> <current>  Check proposal progress without applying it
  sruja context [--json] <file> [--system ID] [--diagram ID] [--component ID | --flow ID]
                [--links all|URL] [--offset N --revision SHA]  Read system context as JSON
  sruja library [--json] <library> [<diagram>]  Check a block library, or preview adding it to a
                                    diagram; exits 1 when it cannot be added, and writes nothing
  sruja resources [--json] [--max-age-days N] <mapping> [<inventory> <diagram>]
                                    Check a resource mapping or compare a local inventory with a diagram
  sruja mcp --allow <dir> [--allow <dir>...]  Serve the review over stdio for an agent
  sruja mcp --project <dir>          Serve the review of a project's architecture folder only;
                                     the folder may be made after the server starts
  sruja mcp --project <dir> --link <file>  The same, and serve the editor on 127.0.0.1 with that one
                                     diagram file open and linked to the agent's tools;
                                     --no-open prints the address instead of opening a browser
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
    if (command === 'handoff') return await handoff(rest, io)
    if (command === 'context') {
      io.out(JSON.stringify(await systemContext(parseContextCommand(rest), nodeRegistry())))
      return 0
    }
    if (command === 'architecture-check') return await architectureCheck(rest, io)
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

async function diff(args: readonly string[], io: Io): Promise<number> {
  const options = [...args]
  const at = options.indexOf('--base')
  const ref = at < 0 ? undefined : options.splice(at, 2)[1]
  if (at >= 0 && (!ref || ref.startsWith('-'))) throw new InputError('diff: --base needs a local Git revision')
  const growth = options.indexOf('--gate-retry-growth')
  if (growth >= 0) options.splice(growth, 1)
  const lock = options.indexOf('--lock-policies')
  if (lock >= 0) options.splice(lock, 1)
  const { json, gate, files } = parseArgs(options, 'diff', { gate: true })
  if (ref && files.length === 1) files.push(files[0]!)
  if (files.length !== 2) throw new InputError(ref ? 'diff: name a working file, optionally preceded by its old path' : 'diff: name exactly two diagram files, before and after')
  const [beforePath, afterPath] = files as [string, string]
  const registry = nodeRegistry()
  const before = ref ? gitDrawing(ref, beforePath) : await readSourceFile(beforePath)
  const oldReviews = await reviewsForDiff(before, registry)
  const after = await readSourceFile(afterPath)
  const newReviews = await reviewsForDiff(after, registry)
  // Bundles are matched by diagram name, just as compareFiles matches them.
  const single = oldReviews.length === 1 && newReviews.length === 1
  const key = (name?: string) => single ? '' : name
  const earlier = new Map(oldReviews.map(r => [key(r.name), r.model]))
  const later = new Map(newReviews.map(r => [key(r.name), r.model]))
  const changed = new Set<string>()
  if (lock >= 0) {
    for (const name of new Set([...earlier.keys(), ...later.keys()])) {
      const a = earlier.get(name)
      const b = later.get(name)
      const ids = a && b ? changedPolicyIds(a, b) : policiesOf((a ?? b)!).map(p => p.id)
      for (const id of ids) changed.add(id)
    }
  }
  const lockedIds = [...changed].sort()
  const { addedInvariants: added, unverifiedInvariants: unverified, ...diff } = compareFiles(oldReviews, newReviews)

  if (json) {
    io.out(
      JSON.stringify(
        {
          before: { file: before.path, revision: before.revision, ...diffPackWarningsData(oldReviews) },
          after: { file: after.path, revision: after.revision, ...diffPackWarningsData(newReviews) },
          ...diff,
          ...(lock >= 0 ? { changedPolicyIds: lockedIds } : {}),
          ...(gate ? { addedInvariants: added, unverifiedInvariants: unverified } : {}),
        },
        null,
        2,
      ),
    )
  } else {
    io.out(`${before.path} → ${after.path}`)
    for (const line of [...diffPackWarningLines('before', oldReviews), ...diffPackWarningLines('after', newReviews)]) io.out(line)
    for (const id of lockedIds) io.out('  changed policy: ' + id)
    if (!lockedIds.length && diff.lines.length === 0) io.out('  nothing changed')
    for (const line of diff.lines) io.out(`  ${line}`)
    if (gate) {
      if (added.length === 0) io.out('  no invariant was added')
      for (const finding of added) io.out(`  new invariant: ${finding}`)
      for (const finding of unverified) io.out(`  unverified invariant: ${finding}`)
    }
  }
  if (lockedIds.length || (growth >= 0 && diff.retryBounds.length)) return 1
  return gate && added.length + unverified.length > 0 ? 1 : 0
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

/** Said when the editor page comes without a working code. stdout is the agent's channel, so it goes to stderr. */
const HOW_TO_GET_A_CODE = [
  'The editor page was opened again without a working code: a code works once, and for 60 seconds.',
  'To open the editor again, stop this command and start it once more. It prints and opens a new address then.',
].join('\n')

/**
 * Serves the editor of one diagram file on 127.0.0.1, linked to the server's tools. Exits 2,
 * before anything is served, when the file is not inside the grants, is not one the editor can
 * open (a blank file is a new one), or no editor is packaged beside the command. With `open`,
 * the browser is opened on the page with its one-time code, through a file only this user may
 * read, so the code is in no process's arguments.
 */
async function startLink(path: string, roots: readonly GrantedRoot[], io: Io, open: boolean): Promise<{ server: LinkServer; session: LinkSession }> {
  // The path is the person's, read from where they run the command; the grants hold it as the agent's tools would.
  const file = await linkedFileIn(path, roots)
  const problem = await whyNotOpenable(file, roots, nodeRegistry())
  if (problem !== null) throw new InputError(`${file.name}: cannot be opened by the editor (${problem}). Nothing was started.`)
  const editor = await packagedEditor()
  const session = createLinkSession({ file: file.given })
  const server = await serveLink({ session, file, roots, editor, registry: nodeRegistry(), onUnpaired: () => io.err(HOW_TO_GET_A_CODE) })
  io.err(`Sruja editor: ${server.url}`)
  if (!open) {
    io.err('Open this address within 60 seconds. It works once.')
    return { server, session }
  }
  // The browser is given the page, never the address: another account on this machine could read the address out of the opener's arguments.
  const opener = await writeBrowserOpener(server.url, session.codeTimeLeft).catch(() => null)
  if (opener === null) {
    io.err('The browser could not be opened. Open this address within 60 seconds: it works once.')
    return { server, session }
  }
  io.err('It opens in the browser now. The address works once, for 60 seconds.')
  // The page goes once the code was used, and with the link however it ends; what is left goes when the command exits.
  session.onPair(opener.remove)
  session.onStop(opener.remove)
  process.once('exit', opener.remove)
  opener.launch()
  return { server, session }
}

/**
 * Serves the review over stdio until the input ends. Every directory must be granted with
 * `--allow`, or named as a project with `--project`, which reaches only its `architecture` folder;
 * the server reaches nothing else, and never writes. Exits 2, before serving, when a granted
 * directory is missing or a project's `architecture` folder is a link. With `--link`, the editor
 * is served for one file under the grants as well, and the link's tools are added; only a person's
 * save in that editor writes the file.
 */
async function mcp(args: readonly string[], io: Io, today: () => string): Promise<number> {
  const allow: string[] = []
  let project: string | undefined
  let linked: string | undefined
  let open = true
  for (let at = 0; at < args.length; at++) {
    const arg = args[at]
    if (arg === '--no-open') {
      open = false
      continue
    }
    if (arg !== '--allow' && arg !== '--project' && arg !== '--link') throw new InputError(`mcp: unknown option "${arg}"`)
    const value = args[at + 1]
    if (value === undefined) throw new InputError(`mcp: ${arg} needs ${arg === '--link' ? 'a diagram file' : 'a directory'}`)
    if (arg === '--allow') allow.push(value)
    else if (arg === '--project') {
      if (project === undefined && value !== '') project = value
      else throw new InputError('mcp: --project names one project folder')
    } else if (linked === undefined) linked = value
    else throw new InputError('mcp: --link names one diagram file')
    at++
  }
  if (project !== undefined && allow.length > 0) throw new InputError('mcp: use either --project or --allow, not both')
  if (project === undefined && allow.length === 0) throw new InputError('mcp: grant at least one directory with --allow <dir>, or a project with --project <dir>')
  if (linked === undefined && !open) throw new InputError('mcp: --no-open goes with --link')

  const roots = project === undefined ? await allowedRoots(allow) : [await projectRoot(project)]
  const link = linked === undefined ? undefined : await startLink(resolve(linked), roots, io, open)
  const input = createInterface({ input: process.stdin })
  try {
    await serveMcp({ roots, registry: nodeRegistry(), today, ...(link === undefined ? {} : { link: link.session }) }, input, io.out)
  } finally {
    input.close()
    await link?.server.close()
  }
  return 0
}
