import { execFileSync } from 'node:child_process'
import { compareFiles } from './diffData.ts'
import { nodeRegistry } from './packs.ts'
import { checkCommittedProject } from './projectCheck.ts'
import { InputError, MAX_FILE_BYTES, revisionOf } from './readInput.ts'
import { reviewsForDiff } from './review.ts'
import type { Review } from './review.ts'
import { sourceAdvisory } from './sourceAdvisory.ts'
import type { Io } from './run.ts'

type Version = { kind: 'drawing'; reviews: Review[] }
  | { kind: 'json' | 'invalid' | 'unreadable'; reason: string }

function escapeCommands(text: string): string {
  return text.replaceAll('::', '\\u003a\\u003a').replaceAll('##[', '\\u0023\\u0023[')
}

function diagnostic(message: string): string {
  return escapeCommands(JSON.stringify(message.slice(0, 4000)))
}

function ticks(text: string, minimum: number): string {
  let length = minimum
  for (const run of text.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1)
  return '`'.repeat(length)
}

function code(path: string): string {
  const text = path.replaceAll('\r', '\\r').replaceAll('\n', '\\n')
  const fence = ticks(text, 1)
  const pad = text.startsWith('`') || text.endsWith('`') || (text.startsWith(' ') && text.endsWith(' ')) ? ' ' : ''
  return fence + pad + text + pad + fence
}

function summary(before: Version | undefined, after: Version | undefined, path: string) {
  const file = code(path)
  if (before?.kind === 'drawing' && after?.kind === 'drawing') {
    const { lines } = compareFiles(before.reviews, after.reviews)
    const text = (lines.length ? lines : ['nothing changed']).map(line => '  ' + line).join('\n')
    const fence = ticks(text, 3)
    return { text: `## ${file}\n\n${fence}\n${text}\n${fence}\n` }
  }
  if (after?.kind === 'drawing') {
    if (!before) return { text: `- ${file} is new on this branch; nothing to compare it against yet.` }
    if (before.kind === 'json') return { text: `- ${file} is new as a diagram on this branch; nothing to compare it against yet.` }
    return { text: `- ${file} has a diagram now, but there is no readable earlier version on the base branch to compare with.` }
  }
  if (before?.kind === 'drawing') {
    if (!after) return { text: `- ${file} was removed on this branch; nothing to compare it against.` }
    const reason = { json: 'no longer reads as one', invalid: 'is not valid JSON', unreadable: 'could not be read' }[after.kind]
    return { text: `- Error: ${file} held a diagram on the base branch but ${reason}; it could not be compared.`, error: after.reason }
  }
  const reason = {
    json: (after ? 'holds' : 'held') + ' no diagram this version can read',
    invalid: after ? 'is not valid JSON' : 'was not valid JSON',
    unreadable: 'could not be read',
  }[(after ?? before!).kind]
  return { text: `- ${file} ${reason}; skipped.`, skipped: true }
}

/** Read both sides from Git objects, never following a checked-out link or reading an uncommitted edit. */
export async function architectureCheck(args: readonly string[], io: Io, cwd = process.cwd()): Promise<number> {
  const [ref, flag, root, entry] = args
  if (!ref || (args.length !== 1 && (args.length !== 4 || flag !== '--project' || !root || !entry)) || ref.startsWith('-')) throw new InputError('architecture-check: name one base commit or branch')
  if (root && root !== '.' && (/[\\:\p{Cc}]/u.test(root) || root.split('/').some(part => !part || part === '.' || part === '..'))) {
    io.err('Use a repository-relative project directory or .')
    return 2
  }
  const registry = nodeRegistry()
  const git = (...argv: string[]) => execFileSync('git', argv, { cwd, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_FILE_BYTES })

  async function read(mode: string, id: string, path: string): Promise<Version | undefined> {
    if (mode === '000000') return undefined
    if (!mode.startsWith('100')) return { kind: 'unreadable', reason: 'not a regular file' }
    if (Number(git('cat-file', '-s', id)) > MAX_FILE_BYTES) return { kind: 'unreadable', reason: 'file exceeds the size limit' }
    const bytes = git('cat-file', 'blob', id)
    try {
      const reviews = await reviewsForDiff({ path, bytes, revision: revisionOf(bytes) }, registry)
      return { kind: 'drawing', reviews }
    } catch (error) {
      if (!(error instanceof InputError)) throw error
      const reason = error.message
      const kind = error.format === 'json' ? 'invalid' : error.format === 'utf8' ? 'unreadable' : 'json'
      return { kind, reason }
    }
  }

  let projectFailed = false
  let errors = 0
  let diagrams = 0
  let failure = 'the comparison tool could not run after it was installed; no diagram was compared.'
  try {
    // The validator loads lazily. Detect an incomplete install even for a metadata-only change.
    const bytes = Buffer.from('{"version":1,"nodes":[],"edges":[]}')
    await reviewsForDiff({ path: 'startup check', bytes, revision: revisionOf(bytes) }, registry)
    failure = 'no merge base with the base branch; no diagram was compared.'
    const commit = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').toString().trim()
    const head = git('rev-parse', '--verify', 'HEAD^{commit}').toString().trim()
    const base = git('merge-base', commit, head).toString().trim()
    if (root && entry) {
      failure = 'the linked project could not be checked.'
      for (const [label, revision] of [['Base', base], ['HEAD', head]] as const) {
        const report = (message: string) => io.err(diagnostic(label + ' project: ' + message))
        let valid = false
        try {
          valid = await checkCommittedProject(root, entry, revision, { out: () => {}, err: report }, git) === 0
        } catch (error) {
          if (!(error instanceof InputError)) throw error
          report(error.message)
        }
        io.out(label + ' project: ' + (valid ? 'valid' : 'invalid') + '.')
        if (label === 'HEAD') projectFailed = !valid
      }
    }
    failure = 'the changed files could not be listed; no diagram was compared.'
    // Raw records give both modes and blob IDs, then one path (two for a rename or copy).
    const fields = git('diff', '--raw', '--no-abbrev', '-z', '-M', base, head, '--', '*.json').toString().split('\0')
    failure = 'the comparison tool could not read or compare the changed files.'
    for (let i = 0; i < fields.length - 1;) {
      const [oldMode, mode, oldId, id, status] = fields[i++]!.slice(1).split(' ')
      const oldPath = fields[i++]!
      const path = status?.match(/^[RC]/) ? fields[i++]! : oldPath
      if (!oldMode || !mode || !oldId || !id || !status || !path) throw new Error('invalid Git change record')
      const result = summary(await read(oldMode, oldId, oldPath), await read(mode, id, path), path)
      io.out(escapeCommands(result.text))
      if (result.error) {
        // Keep diagnostics on one line and prevent workflow commands in untrusted input.
        io.err(diagnostic(result.error))
        errors++
      } else if (!result.skipped) diagrams++
    }
    if (!errors && !diagrams) {
      io.out('## Source changes (advisory)\n')
      try {
        const { lines, matched } = await sourceAdvisory(git, base, head, async (mode, id, path) => {
          const version = await read(mode, id, path)
          return version?.kind === 'drawing' ? version.reviews : undefined
        }, root)
        const scope = root && root !== '.' ? 'selected project' : 'repository'
        const count = matched ? `${matched} changed path${matched === 1 ? '' : 's'}` : 'No changed paths'
        io.out(`${count} matched in the files reviewed for this ${scope}.`)
        io.out('Unmapped changes may still affect the architecture. Review them manually.\n')
        const text = lines.map(line => diagnostic(line).slice(1, -1)).join('\n')
        const fence = ticks(text, 3)
        io.out(`${fence}\n${text}\n${fence}`)
      } catch (error) {
        const reason = error instanceof Error && 'status' in error
          ? 'Git could not read the committed changes or files.'
          : 'The source scan failed while processing the committed files.'
        io.out(`Source review unavailable. ${reason} Check that both revisions and their Git objects are available locally, then retry or review the changes manually.`)
      }
    }
  } catch {
    // Git and loader errors can contain private paths, arguments and arbitrary stderr.
    io.out('Error: ' + failure)
    io.err(failure)
    return 2
  }
  if (errors) io.err(`${errors} changed file(s) could not be compared.`)
  return errors || projectFailed ? 1 : 0
}
