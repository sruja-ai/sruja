import { createInterface } from 'node:readline'
import { compareDesigns, diffDesigns, summarizeChanges } from '../../src/io/compare.ts'
import { allowedRoots } from './mcp/paths.ts'
import { serveMcp } from './mcp/server.ts'
import { nodeRegistry } from './packs.ts'
import { InputError, readSourceFile } from './readInput.ts'
import { blockingText, reviewJson, reviewText } from './report.ts'
import { reviewSource } from './review.ts'
import type { Review } from './review.ts'

/** Where a command writes: the lines it says, and the lines it complains in. */
export type Io = { out: (line: string) => void; err: (line: string) => void }

export const consoleIo: Io = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
}

const HELP = `sruja · a headless review of a diagram

Usage:
  sruja check [--json] <file...>     Review files and exit 1 when an invariant is violated
  sruja questions [--json] <file...> Review files and always exit 0 when the review completed
  sruja diff [--json] <before> <after>  What changed between two versions of a drawing
  sruja mcp --allow <dir> [--allow <dir>...]  Serve the review over stdio for an agent
  sruja --help                      This text

Exit codes for check: 0 no blocking finding, 1 an invariant is violated, 2 the check could not run.
Input errors take precedence over rule evaluation.
`

type ParsedArgs = { json: boolean; files: string[] }

/** Reads the options a command takes, refusing ones it does not know. */
function parseArgs(args: readonly string[], command: string): ParsedArgs {
  let json = false
  const files: string[] = []
  for (const arg of args) {
    if (arg === '--json') json = true
    else if (arg.startsWith('-')) throw new InputError(`${command}: unknown option "${arg}"`)
    else files.push(arg)
  }
  return { json, files }
}

/** Runs one command and returns the exit code. */
export async function runCli(argv: readonly string[], io: Io = consoleIo): Promise<number> {
  const [command, ...rest] = argv
  try {
    if (command === undefined || command === '--help' || command === 'help') {
      io.out(HELP)
      return 0
    }
    if (command === 'check') return await check(rest, io)
    if (command === 'questions') return await questions(rest, io)
    if (command === 'diff') return await diff(rest, io)
    if (command === 'mcp') return await mcp(rest, io)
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

function writeReviews(reviews: readonly Review[], json: boolean, io: Io): void {
  if (json) {
    io.out(JSON.stringify(reviews.map(reviewJson), null, 2))
    return
  }
  for (const review of reviews) {
    for (const line of reviewText(review)) io.out(line)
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

async function questions(args: readonly string[], io: Io): Promise<number> {
  const { json, files } = parseArgs(args, 'questions')
  if (files.length === 0) throw new InputError('questions: name at least one diagram file')
  writeReviews(await reviewsOf(files), json, io)
  // Reading the questions is not the gate: only input that cannot be read makes this exit 2.
  return 0
}

async function diff(args: readonly string[], io: Io): Promise<number> {
  const { json, files } = parseArgs(args, 'diff')
  if (files.length !== 2) throw new InputError('diff: name exactly two diagram files, before and after')
  const [beforePath, afterPath] = files as [string, string]
  const [before, after] = await reviewsOf([beforePath, afterPath]) as [Review, Review]

  const changes = diffDesigns(before.model, after.model)
  // The earlier drawing is "mine" here: what it asks and the later one does not is what the change settles.
  const questions = compareDesigns(before.model, after.model, before.packs, after.packs)
  const nameOf = (id: string) => after.model.nodes.find((node) => node.id === id)?.name ?? before.model.nodes.find((node) => node.id === id)?.name ?? id
  const lines = summarizeChanges(changes, questions, nameOf)

  if (json) {
    io.out(
      JSON.stringify(
        {
          before: { file: before.file.path, revision: before.file.revision },
          after: { file: after.file.path, revision: after.file.revision },
          lines,
          settled: questions.settled.map((question) => question.question),
          added: questions.added.map((question) => question.question),
          kept: questions.kept.map((question) => question.question),
        },
        null,
        2,
      ),
    )
    return 0
  }

  io.out(`${before.file.path} → ${after.file.path}`)
  if (lines.length === 0) io.out('  nothing changed')
  for (const line of lines) io.out(`  ${line}`)
  return 0
}

/**
 * Serves the review over stdio until the input ends. Every directory must be granted with
 * `--allow`; the server reaches nothing else, and never writes.
 */
async function mcp(args: readonly string[], io: Io): Promise<number> {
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
    await serveMcp({ roots, registry: nodeRegistry() }, input, io.out)
  } finally {
    input.close()
  }
  return 0
}
