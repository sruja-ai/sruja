/*
 * Generates a temporary firebase.json for the #1491 preview rehearsal.
 * With --rule, adds the single /d/** Cloud Run rewrite to sruja-home only.
 * Refuses if root firebase.json already carries a /d/** rewrite so the
 * rehearsal retires loudly once #1500 lands.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_INPUT = fileURLToPath(new URL('../firebase.json', import.meta.url))
const REHEARSAL_SOURCE = '/d/**'

export const PREVIEW_REWRITE = Object.freeze({
  source: REHEARSAL_SOURCE,
  run: Object.freeze({
    serviceId: 'sruja-share',
    region: 'asia-south1',
  }),
})

function hasRehearsalRewrite(hosting) {
  return hosting.some((entry) =>
    Array.isArray(entry?.rewrites) &&
    entry.rewrites.some((rewrite) => rewrite?.source === REHEARSAL_SOURCE),
  )
}

/**
 * Returns a new hosting config object with or without the preview /d/** rewrite on sruja-home.
 * Throws if the input already contains a /d/** rewrite.
 */
export function applyPreviewRule(config, { withRule = false } = {}) {
  if (!config || !Array.isArray(config.hosting)) {
    throw new Error('Expected firebase.json with a hosting array')
  }
  if (hasRehearsalRewrite(config.hosting)) {
    throw new Error(
      `firebase.json already contains a rewrite for ${REHEARSAL_SOURCE}; retire the #1491 rehearsal workflow now that #1500 has landed.`,
    )
  }
  const copy = structuredClone(config)
  if (!withRule) return copy
  const home = copy.hosting.find(entry => entry.site === 'sruja-home')
  if (!home) throw new Error('Could not find site "sruja-home" in firebase.json')
  home.rewrites ??= []
  home.rewrites.push(structuredClone(PREVIEW_REWRITE))
  return copy
}

/**
 * Reads inputPath, applies the preview rule transform, and writes outputPath.
 * Without withRule, writes the input bytes unchanged after validating /d/** is absent.
 */
export function generatePreviewConfigFile({ inputPath = DEFAULT_INPUT, outputPath, withRule = false }) {
  if (!outputPath) {
    throw new Error('Output path is required')
  }
  const raw = readFileSync(inputPath, 'utf8')
  const parsed = JSON.parse(raw)
  const updated = applyPreviewRule(parsed, { withRule })
  const trailingNewline = raw.endsWith('\n') ? '\n' : ''
  const next = withRule ? `${JSON.stringify(updated, null, 2)}${trailingNewline}` : raw

  const target = resolve(outputPath)
  if (target === resolve(inputPath)) throw new Error('Choose a separate preview config path')
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, next, 'utf8')
  return { outputPath: target, withRule }
}

function parseCliArgs(argv) {
  let inputPath = DEFAULT_INPUT
  let outputPath = ''
  let withRule = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--rule') {
      withRule = true
    } else if (arg === '--input') {
      const value = argv[++i]
      if (!value) throw new Error('--input requires a file path')
      inputPath = resolve(value)
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`)
    } else if (!outputPath) {
      outputPath = arg
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`)
    }
  }

  if (!outputPath) {
    throw new Error('Usage: node scripts/hosting-preview-rule.mjs [--input <path>] [--rule] <output>')
  }

  return { inputPath, outputPath, withRule }
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  try {
    const args = parseCliArgs(process.argv.slice(2))
    const result = generatePreviewConfigFile(args)
    const mode = result.withRule ? 'with /d/** rewrite on sruja-home' : 'without rewrite (unchanged copy)'
    process.stdout.write(`Wrote ${result.outputPath} ${mode}\n`)
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
