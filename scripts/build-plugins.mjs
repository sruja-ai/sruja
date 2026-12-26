/*
 * Builds the Sruja agent plugin (issue #940) for both hosts a developer installs it in: Claude Code
 * and Codex. Each gets a marketplace, one plugin, and a self-contained copy of the command-line
 * tool, so an agent can run Sruja in a project with nothing else installed.
 *
 * Run `npm run build:plugins` from the repository root. The output lands in `dist-plugins/`.
 */
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'
import { buildEditorInto } from './package-standalone.mjs'
import pkg from '../package.json' with { type: 'json' }

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
/** The skill as the source folder holds it, copied into each plugin as it stands. */
const SKILL_SOURCE = 'agent-plugin/skills/sruja'
/** The files of the skill that ship. The launcher is written separately. */
const SKILL_FILES = ['SKILL.md', 'templates/context.md']
/** The root package's licence files, which the plugin's own code is under. */
const ROOT_LICENCES = ['LICENSE-MIT', 'LICENSE-APACHE']
/** The npm package the tool bundles, whose notice must travel with the copy. */
const BUNDLED_PACKAGE = 'ajv'
/** What people read in each client's plugin list. */
const PLUGIN_DESCRIPTION = 'Map a project into an architecture diagram, review its risks and check design changes.'
/** What the source launcher holds where the Node range goes, so the build can tell it has filled it in. */
const NODE_RANGE_PLACEHOLDER = '__SRUJA_NODE_RANGE__'

/**
 * The Node version range the root package needs, from its `engines.node`. Throws when the field is
 * missing, so a launcher is never built that cannot say what it needs.
 */
export function readEnginesNode(packageJson) {
  const range = packageJson?.engines?.node
  if (typeof range !== 'string' || range === '') throw new Error(`${pkg.name}: package.json has no engines.node, so the plugin cannot say which Node it needs`)
  return range
}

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
export function licenceFileName(entry) {
  return `${entry.name.replaceAll('/', '-')}-${entry.licence}.txt`
}

/** Builds the command-line tool as one file with its npm dependencies inside it, into `outDir`. */
async function bundleTool(outDir) {
  const packages = await bundledPackages()
  await build({
    configFile: false,
    publicDir: false,
    // Bundled in, so the tool runs where no node_modules is: a package installed beside it is never reached for.
    resolve: { noExternal: packages.map((entry) => entry.name) },
    build: {
      ssr: 'cli/src/main.ts',
      target: 'node26',
      outDir,
      emptyOutDir: true,
      rolldownOptions: { output: { entryFileNames: 'sruja.js', codeSplitting: false, banner: '#!/usr/bin/env node' } },
    },
  })
  await chmod(join(outDir, 'sruja.js'), 0o755)
  // Without this, a CommonJS package.json in a parent folder would make Node refuse the tool's imports.
  await writeFile(join(outDir, 'package.json'), '{ "type": "module" }\n')
  return packages
}

/** Copies each package's own licence text beside the tool, under a name that says what it is for. */
async function copyLicences(plugin, packages) {
  const dir = join(plugin, 'licences')
  await mkdir(dir, { recursive: true })
  for (const file of ROOT_LICENCES) await cp(join(ROOT, file), join(dir, file))
  for (const entry of packages) {
    const folder = join(ROOT, 'node_modules', entry.name)
    // Packages differ in the case of this name, which matters on Linux and not on a Mac.
    const file = (await readdir(folder)).find((name) => /^licen[cs]e(\.(md|txt))?$/i.test(name))
    if (file === undefined) throw new Error(`${entry.name}: has no licence file to ship with the plugin`)
    await cp(join(folder, file), join(dir, licenceFileName(entry)))
  }
}

/**
 * The skill's launcher with the Node range the package needs written into it. The launcher is the
 * one copy of that logic; the range comes from the package at build time, so no second number is
 * kept by hand. Throws when the source launcher has no place left to write it.
 */
export async function launcherWithNodeRange(range) {
  const source = await readFile(join(ROOT, SKILL_SOURCE, 'scripts/sruja.mjs'), 'utf8')
  const marker = `'${NODE_RANGE_PLACEHOLDER}'`
  if (!source.includes(marker)) throw new Error(`${SKILL_SOURCE}/scripts/sruja.mjs: does not hold ${marker} for the build to fill in`)
  return source.replace(marker, JSON.stringify(range))
}

/**
 * Writes one plugin: its manifest, the skill, the tool with the editor beside it, the licences and
 * any host-specific files. `editor` is the built editor to copy, which the local link serves.
 */
async function writePlugin(outDir, host, manifest, filesOfHost, editor) {
  const plugin = join(outDir, host, 'sruja')
  const manifestDir = host === 'claude' ? '.claude-plugin' : '.codex-plugin'
  await mkdir(join(plugin, manifestDir), { recursive: true })
  await writeFile(join(plugin, manifestDir, 'plugin.json'), JSON.stringify(manifest, null, 2) + '\n')
  // Named files only, so a stray note or .env in the source folder is never shipped.
  for (const file of SKILL_FILES) await cp(join(ROOT, SKILL_SOURCE, file), join(plugin, 'skills/sruja', file))
  await mkdir(join(plugin, 'skills/sruja/scripts'), { recursive: true })
  await writeFile(join(plugin, 'skills/sruja/scripts/sruja.mjs'), await launcherWithNodeRange(readEnginesNode(pkg)))
  await copyLicences(plugin, await bundleTool(join(plugin, 'cli')))
  // The tool finds the editor beside itself (cli/src/link/editorFiles.ts), so it sits next to cli/sruja.js.
  await cp(editor, join(plugin, 'cli/editor'), { recursive: true })
  for (const [name, contents] of Object.entries(filesOfHost)) await writeFile(join(plugin, name), JSON.stringify(contents, null, 2) + '\n')
  return plugin
}

/** The marketplace listing and the plugin manifests for one version of the package. */
function manifests(version) {
  const plugin = { name: 'sruja', version, description: PLUGIN_DESCRIPTION }
  return {
    claudeMarketplace: { name: 'sruja', owner: { name: 'Sruja' }, plugins: [{ ...plugin, source: './claude/sruja' }] },
    codexMarketplace: {
      name: 'sruja',
      plugins: [{ ...plugin, source: { source: 'local', path: './codex/sruja' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Developer Tools' }],
    },
    claudePlugin: { ...plugin, author: { name: 'Sruja' } },
    // Codex reads the skill from this path; a Codex plugin server is never told its project, so it starts none.
    codexPlugin: { ...plugin, skills: './skills/' },
    // Claude Code replaces the two variables before it runs the command, which is how the server is told its project.
    claudeMcp: { mcpServers: { sruja: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/skills/sruja/scripts/sruja.mjs', 'mcp', '--project', '${CLAUDE_PROJECT_DIR}'] } } },
  }
}

/**
 * Builds both plugins into `outDir` and returns the paths written. The version is the root
 * package's. Throws when the skill source is missing, so a build cannot ship a plugin with no skill.
 */
export async function buildPlugins({ outDir = join(ROOT, 'dist-plugins') } = {}) {
  await readFile(join(ROOT, SKILL_SOURCE, 'SKILL.md'), 'utf8')
  await rm(outDir, { recursive: true, force: true })
  const made = manifests(pkg.version)
  // Built once, as the standalone bundle is, and copied into each plugin.
  const editor = await mkdtemp(join(tmpdir(), 'sruja-plugin-editor-'))
  try {
    await buildEditorInto(ROOT, editor)
    await mkdir(join(outDir, '.claude-plugin'), { recursive: true })
    await mkdir(join(outDir, '.agents/plugins'), { recursive: true })
    await writeFile(join(outDir, '.claude-plugin/marketplace.json'), JSON.stringify(made.claudeMarketplace, null, 2) + '\n')
    await writeFile(join(outDir, '.agents/plugins/marketplace.json'), JSON.stringify(made.codexMarketplace, null, 2) + '\n')
    const claude = await writePlugin(outDir, 'claude', made.claudePlugin, { '.mcp.json': made.claudeMcp }, editor)
    const codex = await writePlugin(outDir, 'codex', made.codexPlugin, {}, editor)
    return { outDir, claude, codex }
  } finally {
    await rm(editor, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const made = await buildPlugins()
  process.stdout.write(`Built the Sruja plugin ${pkg.version} into ${made.outDir}\n`)
}
