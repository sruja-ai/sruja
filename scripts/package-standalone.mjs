/*
 * Builds the editor as a standalone bundle for a private network (issue #287) and packages it as
 * one versioned archive with its checksum. The build is the ordinary one, with every Vite setting
 * cleared first: no share service, no Firebase config, no Google Drive settings and no smoke-test
 * hooks reach the bundle, and no `.env` file does either, so the only address the app asks is the
 * one serving it. The archive carries a short STANDALONE.md, since a clean host inside a private
 * network cannot reach this repository for the full guide (docs/standalone-deploy.md).
 *
 * Run `node scripts/package-standalone.mjs` from the repository root. `--force` replaces an
 * existing archive of the same version. The artifacts land in `release-standalone/`.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'vite'
import pkg from '../package.json' with { type: 'json' }

export const RELEASE_DIR = 'release-standalone'
export const NOTICE_NAME = 'STANDALONE.md'
export const SUMS_NAME = 'SHA256SUMS.txt'

export const bundleName = (version) => `sruja-standalone-${version}.tar.gz`

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const NOTICE_TEMPLATE = new URL('standalone-notice.md', import.meta.url)

const run = promisify(execFile)

/**
 * Removes every Vite setting from `env`, in place - the build environment is the process's own.
 * Each `VITE_*` value is compiled into the app: the share service, Firebase and Google Drive turn
 * a cloud path on, and the smoke-test hooks change how it starts. A standalone bundle carries
 * none of them. Returns the removed names.
 */
export function clearViteEnv(env = process.env) {
  const removed = Object.keys(env).filter((name) => name.startsWith('VITE_'))
  for (const name of removed) delete env[name]
  return removed
}

/**
 * Builds the editor and packages it. Returns the version, the commit it was built from, the
 * archive path, the checksum file path and the archive's SHA-256 digest. Throws when the archive
 * of this version already exists and `force` is not set, and when the `tar` command is missing.
 *
 * `build: false` packages a bundle that was built before: it takes `bundleSource`, the folder
 * holding the built files, so the packaging itself can be exercised without a build.
 */
export async function packageStandalone(options = {}) {
  const version = options.version ?? pkg.version
  const root = options.root ?? ROOT
  const releaseDir = options.releaseDir ?? join(root, RELEASE_DIR)
  const tarball = join(releaseDir, bundleName(version))
  const stage = join(releaseDir, 'stage')
  const notice = options.noticePath ?? fileURLToPath(NOTICE_TEMPLATE)
  const commit = options.commit ?? (await headCommit(root))

  if (!options.force && (await exists(tarball))) {
    throw new Error(`${relative(root, tarball)} already exists; pass --force to replace it`)
  }

  await rm(stage, { recursive: true, force: true })
  try {
    if (options.build === false) {
      if (!options.bundleSource) throw new Error('build: false needs bundleSource, the folder holding the built files')
      await cp(options.bundleSource, stage, { recursive: true })
    } else {
      await buildBundle(root, stage)
    }
    await writeNotice(stage, notice, version, commit)
    await runTar(tarball, stage)
  } finally {
    await rm(stage, { recursive: true, force: true })
  }

  const digest = await sha256(tarball)
  const sums = join(releaseDir, SUMS_NAME)
  await writeSums(sums, releaseDir, digest, bundleName(version))
  return { version, commit, tarball, sums, digest }
}

/** Builds the editor into `stage` with no Vite setting present. */
async function buildBundle(root, stage) {
  clearViteEnv()
  // An empty env directory keeps a `.env` file at the root from reaching the build; clearing the
  // environment covers the exported settings, which Vite would otherwise compile in.
  const envDir = await mkdtemp(join(tmpdir(), 'sruja-standalone-env-'))
  try {
    await build({ root, envDir, build: { outDir: stage, emptyOutDir: true } })
  } finally {
    await rm(envDir, { recursive: true, force: true })
  }
}

/** The commit this checkout is at, short, or `unknown` where git cannot say. */
async function headCommit(root) {
  try {
    const { stdout } = await run('git', ['rev-parse', '--short', 'HEAD'], { cwd: root })
    return stdout.trim()
  } catch {
    return 'unknown'
  }
}

/** Writes the bundled notice, with the version and the commit it was built from stamped into it. */
async function writeNotice(stage, notice, version, commit) {
  const text = await readFile(notice, 'utf8')
  await writeFile(join(stage, NOTICE_NAME), text.replaceAll('{{VERSION}}', version).replaceAll('{{COMMIT}}', commit))
}

/**
 * Records this archive's digest in the checksum file, keeping the lines of the other archives
 * still in the release folder: the file describes everything packaged there, not only the newest
 * run, and a line whose archive is gone is dropped.
 */
async function writeSums(sums, releaseDir, digest, name) {
  const lines = new Map()
  const existing = await readFile(sums, 'utf8').catch(() => '')
  for (const line of existing.split('\n').filter(Boolean)) {
    const file = line.trim().split(/\s+/).pop()
    if (file && file !== name && (await exists(join(releaseDir, file)))) lines.set(file, line)
  }
  lines.set(name, `${digest}  ${name}`)
  const ordered = [...lines.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, line]) => line)
  await writeFile(sums, `${ordered.join('\n')}\n`)
}

/** Archives the staged bundle; fails with guidance where `tar` is not installed. */
async function runTar(tarball, stage) {
  // Written under a scratch name and renamed when complete, so a failed run never leaves a
  // truncated archive behind that looks like a real one.
  const partial = `${tarball}.part`
  try {
    await run('tar', ['-czf', partial, '-C', stage, '.'])
    await rename(partial, tarball)
  } catch (error) {
    await rm(partial, { force: true })
    if (error.code === 'ENOENT') {
      throw new Error('The tar command is required to package the bundle; install it and run again.')
    }
    throw error
  }
}

/** The SHA-256 digest of a file, as lowercase hex. */
export async function sha256(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex')
}

async function exists(file) {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

/** Makes the artifacts, then says where they stand and what to check them against. */
export async function main(argv) {
  const force = argv.includes('--force')
  const made = await packageStandalone({ force })
  console.log(`Packaged ${made.version} (commit ${made.commit}) as ${relative(ROOT, made.tarball)}`)
  console.log(`Checksums: ${relative(ROOT, made.sums)}`)
  console.log(`SHA-256: ${made.digest}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2))
}
