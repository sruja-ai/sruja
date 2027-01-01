import { chmod, cp, mkdir, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
/** The npm package the tool bundles, whose notice must travel with the copy. */
const BUNDLED_PACKAGE = 'ajv'

/**
 * Every npm package the bundled tool carries besides the root package: `BUNDLED_PACKAGE` and, by
 * reading each one's own `dependencies`, everything it needs at run time. Returns each with the
 * SPDX licence its package.json names, so the list follows whichever version is installed.
 */
export async function bundledPackages() {
  const found = []
  const pending = [BUNDLED_PACKAGE]
  while (pending.length > 0) {
    const name = pending.shift()
    if (found.some((entry) => entry.name === name)) continue
    const packageJson = JSON.parse(await readFile(join(ROOT, 'node_modules', name, 'package.json'), 'utf8'))
    found.push({ name, version: packageJson.version, licence: packageJson.license })
    pending.push(...Object.keys(packageJson.dependencies ?? {}))
  }
  return found
}

/** The file name of one package's licence notice, which tells its licence apart at a glance. */
function licenceFileName(entry) {
  return `${entry.name.replaceAll('/', '-')}-${entry.licence}.txt`
}

/** Builds the command-line tool as one file with its npm dependencies inside it, into `outDir`. */
export async function bundleTool(outDir, licenceRoot = outDir, { target = 'node26', guard = '' } = {}) {
  const packages = await bundledPackages()
  await build({
    configFile: false,
    publicDir: false,
    // Bundled in, so the tool runs where no node_modules is: a package installed beside it is never reached for.
    resolve: { noExternal: packages.map((entry) => entry.name) },
    build: {
      ssr: 'cli/src/main.ts',
      target,
      outDir,
      emptyOutDir: true,
      rolldownOptions: { output: { entryFileNames: 'sruja.js', codeSplitting: false, banner: '#!/usr/bin/env node' + guard } },
    },
  })
  await chmod(join(outDir, 'sruja.js'), 0o755)
  await copyLicences(licenceRoot, packages)
}

/** Copies each package's own licence text beside the tool, under a name that says what it is for. */
async function copyLicences(licenceRoot, packages) {
  const dir = join(licenceRoot, 'licences')
  await mkdir(dir, { recursive: true })
  for (const entry of packages) {
    const folder = join(ROOT, 'node_modules', entry.name)
    // Packages differ in the case of this name, which matters on Linux and not on a Mac.
    const file = (await readdir(folder)).find((name) => /^licen[cs]e(\.(md|txt))?$/i.test(name))
    if (file === undefined) throw new Error(`${entry.name}: has no licence file to ship with the CLI`)
    await cp(join(folder, file), join(dir, licenceFileName(entry)))
  }
}
