import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildPlugins, bundledPackages, readEnginesNode } from './build-plugins.mjs'
import pkg from '../package.json' with { type: 'json' }

const run = promisify(execFile)
const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** A build as the npm script makes it, in a folder of this test's own. */
let built
/** One plugin copied out of the repository, so no `node_modules` of this checkout can answer for it. */
let elsewhere
/** A project folder an agent works in, beside the copied plugin and holding nothing of it. */
let project

beforeAll(async () => {
  built = join(await mkdtemp(join(tmpdir(), 'sruja-plugins-built-')), 'dist-plugins')
  await buildPlugins({ outDir: built })
  elsewhere = await mkdtemp(join(tmpdir(), 'sruja-plugins-copied-'))
  project = join(elsewhere, 'project')
  await mkdir(project)
}, 120_000)

afterAll(async () => {
  await rm(join(built, '..'), { recursive: true, force: true })
  await rm(elsewhere, { recursive: true, force: true })
})

const json = async (path) => JSON.parse(await readFile(path, 'utf8'))

/** A copy of the built launcher with another Node range written where the build puts it. */
async function launcherNeeding(range) {
  const source = await readFile(join(built, 'codex/sruja/skills/sruja/scripts/sruja.mjs'), 'utf8')
  const marker = source.match(/^var NODE_RANGE = .*\n/m)
  if (marker === null) throw new Error('the built launcher does not hold the Node range on its own line')
  // The launcher imports the tool relative to itself, so the copy stands where the built one does.
  const name = range.replace(/[^a-z0-9]/gi, '_')
  const placed = join(elsewhere, `codex/sruja/skills/sruja/scripts/needing-${name}.mjs`)
  await mkdir(join(placed, '..'), { recursive: true })
  await writeFile(placed, source.replace(marker[0], `var NODE_RANGE = ${JSON.stringify(range)}\n`))
  return placed
}

describe('the plugin build', () => {
  it('reads the Node version the package needs from its engines field, and refuses a package without one', () => {
    expect(readEnginesNode({ engines: { node: '>=26' } })).toBe('>=26')
    expect(() => readEnginesNode({})).toThrow('engines.node')
  })

  it('writes two marketplaces named sruja, each listing one plugin', async () => {
    const claude = await json(join(built, '.claude-plugin/marketplace.json'))
    expect(claude.name).toBe('sruja')
    expect(claude.owner).toEqual({ name: 'Sruja' })
    expect(claude.plugins).toEqual([expect.objectContaining({ name: 'sruja', source: './claude/sruja' })])

    const codex = await json(join(built, '.agents/plugins/marketplace.json'))
    expect(codex.name).toBe('sruja')
    expect(codex.plugins).toEqual([
      expect.objectContaining({
        name: 'sruja',
        source: { source: 'local', path: './codex/sruja' },
        policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        category: 'Developer Tools',
      }),
    ])
  })

  it('gives each plugin its manifest at the path its host reads, with the version of the package', async () => {
    const { version } = await json(join(ROOT, 'package.json'))
    const claude = await json(join(built, 'claude/sruja/.claude-plugin/plugin.json'))
    expect(claude.name).toBe('sruja')
    expect(claude.version).toBe(version)
    const codex = await json(join(built, 'codex/sruja/.codex-plugin/plugin.json'))
    expect(codex.name).toBe('sruja')
    expect(codex.version).toBe(version)
    expect(codex.skills).toBe('./skills/')

    // Only Claude Code is told how to start the server: a Codex plugin server is never told its project.
    const mcp = await readFile(join(built, 'claude/sruja/.mcp.json'), 'utf8')
    expect(mcp).toContain('${CLAUDE_PLUGIN_ROOT}/skills/sruja/scripts/sruja.mjs')
    expect(mcp).toContain('${CLAUDE_PROJECT_DIR}')
    await expect(readFile(join(built, 'codex/sruja/.mcp.json'), 'utf8')).rejects.toThrow('ENOENT')
  })

  it('carries the skill and its templates into both plugins', async () => {
    for (const host of ['claude', 'codex']) {
      const skill = join(built, host, 'sruja/skills/sruja')
      await expect(readFile(join(skill, 'SKILL.md'), 'utf8')).resolves.not.toBe('')
      await expect(readFile(join(skill, 'templates/context.md'), 'utf8')).resolves.not.toBe('')
    }
  })

  it('ships only the named skill files, so a stray file in the source folder stays out', async () => {
    for (const plugin of ['claude/sruja', 'codex/sruja']) {
      const files = await readdir(join(built, plugin, 'skills'), { recursive: true, withFileTypes: true })
      expect(files.filter((entry) => entry.isFile()).map((entry) => entry.name).toSorted()).toEqual(['SKILL.md', 'context.md', 'sruja.mjs'])
    }
  })

  it('bundles every npm package the tool needs, and only those, and keeps their licence notices', async () => {
    const packages = await bundledPackages()
    expect(packages.map((entry) => entry.name).sort()).toEqual(['ajv', 'fast-deep-equal', 'fast-uri', 'json-schema-traverse', 'require-from-string'])
    // One file, with no assets folder beside it: the tool is reached through cli/sruja.js alone.
    expect(await readdir(join(built, 'codex/sruja/cli'))).toEqual(['package.json', 'sruja.js'])
    // Nothing is asked of a package that is not there: the only modules left to Node are its own.
    // ajv keeps a few `require("...")` calls as text, for the source it would write into a validator
    // it generates; those are strings, not loads, so a load is a call that stands outside quotes.
    const tool = await readFile(join(built, 'codex/sruja/cli/sruja.js'), 'utf8')
    const outsideStrings = tool.replace(/`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""')
    const loaded = [...outsideStrings.matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1])
    expect(loaded.filter((name) => !name.startsWith('node:'))).toEqual([])

    // ajv is MIT and asks that its notice travel with copies; fast-uri, which it depends on, is BSD-3-Clause and asks the same.
    const licences = (await readdir(join(built, 'codex/sruja/licences'))).sort()
    expect(licences).toEqual(expect.arrayContaining(['ajv-MIT.txt', 'fast-uri-BSD-3-Clause.txt', 'LICENSE-MIT', 'LICENSE-APACHE']))
    expect(await readFile(join(built, 'codex/sruja/licences/ajv-MIT.txt'), 'utf8')).toContain('Poberezkin')
    expect(await readFile(join(built, 'codex/sruja/licences/fast-uri-BSD-3-Clause.txt'), 'utf8')).toContain('Redistribution and use in source and binary forms')
  })

  it('writes the Node range the package needs into the launcher, from the package and nowhere else', async () => {
    const launcher = await readFile(join(built, 'codex/sruja/skills/sruja/scripts/sruja.mjs'), 'utf8')
    expect(launcher).toContain(`var NODE_RANGE = ${JSON.stringify(readEnginesNode(pkg))}`)
    expect(launcher).not.toContain('__SRUJA_NODE_RANGE__')
  })

  it("starts Claude Code's server with the exact command of its .mcp.json, and it answers", async () => {
    const pluginRoot = join(elsewhere, 'claude-plugin-root')
    const plugin = join(pluginRoot, 'claude/sruja')
    await mkdir(join(pluginRoot, 'claude'), { recursive: true })
    await cp(join(built, 'claude/sruja'), plugin, { recursive: true })
    // Claude Code replaces the two variables before it runs the command, so the test does the same.
    const mcp = await json(join(plugin, '.mcp.json'))
    const template = mcp.mcpServers.sruja
    const [command, ...args] = [template.command, ...template.args].map((arg) =>
      arg.replaceAll('${CLAUDE_PLUGIN_ROOT}', plugin).replaceAll('${CLAUDE_PROJECT_DIR}', project))
    expect(command).toBe('node')
    expect(args).toEqual([join(plugin, 'skills/sruja/scripts/sruja.mjs'), 'mcp', '--project', project])

    const ask = (messages) =>
      new Promise((resolve, reject) => {
        const child = execFile(command, args, { cwd: elsewhere }, (error, stdout, stderr) =>
          error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(stdout))
        child.stdin.end(messages.map((message) => JSON.stringify(message)).join('\n') + '\n')
      })
    const answers = (await ask([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ]))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(answers[0].result.protocolVersion).toBe('2025-06-18')
    expect(answers[1].result.tools.map((tool) => tool.name)).toContain('review_open')
    await expect(readdir(join(elsewhere, 'node_modules'))).rejects.toThrow('ENOENT')
  })

  it('reviews a diagram from the copied plugin, run as the skill says, with no node_modules anywhere near it', async () => {
    const plugin = join(elsewhere, 'codex/sruja')
    await mkdir(join(elsewhere, 'codex'), { recursive: true })
    await cp(join(built, 'codex/sruja'), plugin, { recursive: true })
    await mkdir(join(project, 'architecture'), { recursive: true })
    await cp(join(ROOT, 'examples/payments-api.json'), join(project, 'architecture', 'payments-api.json'))
    const launcher = join(plugin, 'skills/sruja/scripts/sruja.mjs')
    // Run as the skill tells an agent to: from the project folder, by the path of the SKILL.md, with a path relative to the project.
    const { stdout } = await run(process.execPath, [launcher, 'questions', 'architecture/payments-api.json'], { cwd: project })
    // The review names the file it read, by the relative path the agent gave, and the questions it found.
    expect(stdout).toContain('architecture/payments-api.json')
    expect(stdout).toContain('Try:')
    // The same review as data, so an agent can read it: the launcher hands options through unchanged.
    const { stdout: data } = await run(process.execPath, [launcher, 'questions', '--json', 'architecture/payments-api.json'], { cwd: project })
    expect(JSON.parse(data)[0]).toEqual(expect.objectContaining({ file: 'architecture/payments-api.json', questions: expect.any(Array) }))
    expect(JSON.parse(data)[0].questions.length).toBeGreaterThan(0)
    await expect(readdir(join(elsewhere, 'node_modules'))).rejects.toThrow('ENOENT')
  })

  it('hands the command and the exit code to the tool unchanged', async () => {
    const launcher = join(elsewhere, 'codex/sruja/skills/sruja/scripts/sruja.mjs')
    // A file that is not there is the tool's own refusal, with its own exit code.
    await expect(run(process.execPath, [launcher, 'questions', 'architecture/missing.json'], { cwd: project })).rejects.toMatchObject({ code: 2, stderr: expect.stringContaining('missing.json') })
    const { stdout } = await run(process.execPath, [launcher, '--help'], { cwd: project })
    expect(stdout).toContain('sruja mcp --project <dir>')
  })

  it('refuses a Node older than the launcher was built for, in one sentence naming both versions, and exits 2', async () => {
    // This machine's Node is made too old by a launcher built for a newer one: the real refusal, run for real.
    const refusing = await launcherNeeding('>=99')
    const running = await run(process.execPath, [refusing, '--help']).then(
      () => ({ code: 0, stderr: '' }),
      (error) => ({ code: error.code, stderr: error.stderr }),
    )
    expect(running.code).toBe(2)
    const version = process.versions.node
    expect(running.stderr.trim().split('\n')).toEqual([
      `Sruja needs Node.js >=99, and this is Node.js ${version}: install a newer Node.js and run the command again.`,
    ])
    // The tool was never reached, so none of its output is there.
    expect(running.stderr).not.toContain('sruja ·')
  })

  it('compares the minor version too', async () => {
    const [major, minor] = process.versions.node.split('.').map(Number)
    await expect(run(process.execPath, [await launcherNeeding(`>=${major}.${minor + 1}`), '--help'])).rejects.toMatchObject({ code: 2 })
    await expect(run(process.execPath, [await launcherNeeding(`>=${major}.${minor}`), '--help'])).resolves.toBeDefined()
  })

  it('refuses a Node range it cannot read, rather than let a Node through', async () => {
    const odd = await launcherNeeding('^18 || ^20')
    const version = process.versions.node
    await expect(run(process.execPath, [odd, '--help'])).rejects.toMatchObject({
      code: 2,
      stderr: `Sruja needs Node.js ^18 || ^20, and this is Node.js ${version}: the launcher cannot read that version range.\n`,
    })
  })
})
