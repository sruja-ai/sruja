import { execFile, spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bundledPackages } from './bundle-cli.mjs'
import { buildPlugins, readEnginesNode } from './build-plugins.mjs'
import pkg from '../package.json' with { type: 'json' }

const run = promisify(execFile)
const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** A build as the Bun script makes it, in a folder of this test's own. */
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

    const gemini = await json(join(built, 'gemini/sruja/gemini-extension.json'))
    expect(gemini.name).toBe('sruja')
    expect(gemini.version).toBe(version)
    expect(gemini.mcpServers.sruja).toEqual({
      command: 'node',
      args: ['${extensionPath}${/}skills${/}sruja${/}scripts${/}sruja.mjs', 'mcp', '--project', '${workspacePath}'],
    })

    // Only Claude Code and Gemini CLI are told how to start the server: a Codex plugin server is never told its project.
    const mcp = await readFile(join(built, 'claude/sruja/.mcp.json'), 'utf8')
    expect(mcp).toContain('${CLAUDE_PLUGIN_ROOT}/skills/sruja/scripts/sruja.mjs')
    expect(mcp).toContain('${CLAUDE_PROJECT_DIR}')
    await expect(readFile(join(built, 'codex/sruja/.mcp.json'), 'utf8')).rejects.toThrow('ENOENT')
  })

  it('carries the skill and its templates into all plugins', async () => {
    for (const host of ['claude', 'codex', 'gemini']) {
      const skill = join(built, host, 'sruja/skills/sruja')
      await expect(readFile(join(skill, 'SKILL.md'), 'utf8')).resolves.not.toBe('')
      await expect(readFile(join(skill, 'templates/context.md'), 'utf8')).resolves.not.toBe('')
    }
  })

  it('ships only the named skill files, so a stray file in the source folder stays out', async () => {
    for (const plugin of ['claude/sruja', 'codex/sruja', 'gemini/sruja']) {
      const files = await readdir(join(built, plugin, 'skills'), { recursive: true, withFileTypes: true })
      expect(files.filter((entry) => entry.isFile()).map((entry) => entry.name).toSorted()).toEqual(['SKILL.md', 'context.md', 'sruja.mjs'])
    }
  })

  it('bundles every npm package the tool needs, and only those, and keeps their licence notices', async () => {
    const packages = await bundledPackages()
    expect(packages.map((entry) => entry.name).sort()).toEqual(['ajv', 'fast-deep-equal', 'fast-uri', 'json-schema-traverse', 'require-from-string'])
    // One file for the tool itself, with no assets folder beside it: the tool is reached through cli/sruja.js alone.
    // The editor beside it is what the local link serves, and nothing else reaches it.
    expect((await readdir(join(built, 'codex/sruja/cli'))).sort()).toEqual(['editor', 'package.json', 'sruja.js'])
    expect(JSON.parse(await readFile(join(built, 'codex/sruja/cli/editor/files.json'), 'utf8')).files).toEqual(expect.arrayContaining(['index.html']))
    const page = await readFile(join(built, 'codex/sruja/cli/editor/index.html'), 'utf8')
    // The checklist opens only on click. Hosted metadata, scripts and resource URLs must still be absent.
    const checklist = '<a href="https://sruja.ai/system-design-review-checklist/" target="_blank" rel="noreferrer">'
    expect(page.replaceAll(checklist, '')).not.toContain('sruja.ai')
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

  it("starts Gemini CLI's server with the exact command of its gemini-extension.json, and it answers", async () => {
    const plugin = join(elsewhere, 'gemini/sruja')
    await mkdir(join(elsewhere, 'gemini'), { recursive: true })
    await cp(join(built, 'gemini/sruja'), plugin, { recursive: true })
    // Gemini CLI replaces these variables before it runs the command, so the test does the same.
    const manifest = await json(join(plugin, 'gemini-extension.json'))
    const template = manifest.mcpServers.sruja
    const sep = process.platform === 'win32' ? '\\' : '/'
    const [command, ...args] = [template.command, ...template.args].map((arg) =>
      arg.replaceAll('${extensionPath}', plugin).replaceAll('${workspacePath}', project).replaceAll('${/}', sep))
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

  it('serves the editor for one linked file from the packed tool, pairs once, and lets the agent read what is open', async () => {
    const tool = join(elsewhere, 'codex/sruja/cli/sruja.js')
    const project = join(elsewhere, 'linked-project')
    const diagram = JSON.stringify({ version: 1, nodes: [{ id: 'svc', type: 'service', name: 'Orders', props: { instances: 1 } }], edges: [] }, null, 2) + '\n'
    await mkdir(join(project, 'architecture'), { recursive: true })
    await writeFile(join(project, 'architecture', 'orders.json'), diagram)
    // The command names the file by the working directory, which on macOS is the folder's real name for itself.
    const path = await realpath(join(project, 'architecture', 'orders.json'))

    // One child process: the server runs until its input ends.
    const child = spawn(process.execPath, [tool, 'mcp', '--project', project, '--link', 'architecture/orders.json', '--no-open'], { cwd: project })
    let stdout = ''
    let stderr = ''
    const lines = () => stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const until = async (read) => {
      for (let waited = 0; waited < 200; waited++) {
        const found = read()
        if (found !== undefined) return found
        await new Promise((done) => setTimeout(done, 50))
      }
      throw new Error(`the packed tool did not answer.\nstdout: ${stdout}\nstderr: ${stderr}`)
    }
    child.stdout.on('data', (chunk) => (stdout += chunk.toString()))
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()))
    let secret = ''
    try {
      // The address is on stderr, since stdout is the agent's channel, and it carries the one-time code.
      const url = await until(() => stderr.match(/Sruja editor: (http:\/\/127\.0\.0\.1:\d+\/#link=[A-Za-z0-9_-]+)/)?.[1])
      const { origin } = new URL(url)
      const code = new URL(url).hash.slice('#link='.length)

      const page = await fetch(`${origin}/`)
      expect(page.status).toBe(200)
      expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
      expect(await page.text()).toContain('<meta name="sruja-local-link" content="" />')
      expect((await fetch(`${origin}/package.json`)).status).toBe(404)

      const paired = await fetch(`${origin}/link/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })
      expect(paired.status).toBe(200)
      secret = (await paired.json()).secret
      expect(stderr).not.toContain(secret)
      expect((await fetch(`${origin}/link/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })).status).toBe(401)
      const file = await fetch(`${origin}/link/file`, { headers: { authorization: `Bearer ${secret}` } })
      expect(await file.json()).toMatchObject({ name: 'orders.json', path, text: diagram })

      // The agent's side, over the same process: the link's tools are there, and nothing is shared until the page shares it.
      const ask = (id, name) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {} } }) + '\n')
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n')
      const listed = await until(() => lines().find((line) => line.id === 1))
      expect(listed?.result.tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['review_open', 'open_diagram', 'suggest_change', 'stop_link']))
      ask(2, 'open_diagram')
      const nothingShared = await until(() => lines().find((line) => line.id === 2))
      expect(nothingShared?.result.structuredContent).toEqual({
        trust: expect.stringContaining('untrusted'), file: path, fileRevision: expect.stringMatching(/^sha256:/),
      })
      // A page that shares an edit is read back with it, unsaved as it is.
      const shared = await fetch(`${origin}/link/open`, { method: 'PUT', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'orders', diagram: { version: 1, nodes: [{ id: 'svc', type: 'service', name: 'Orders v2', props: { instances: 2 } }], edges: [] }, selection: { nodes: ['svc'], edges: [] } }) })
      expect(shared.status).toBe(200)
      ask(3, 'open_diagram')
      const sharedAgain = await until(() => lines().find((line) => line.id === 3))
      expect(sharedAgain?.result.structuredContent).toMatchObject({ name: 'orders', diagram: { nodes: [{ name: 'Orders v2', props: { instances: 2 } }] }, selection: { nodes: ['svc'] } })
      // The file was never written by any of this.
      expect(await readFile(join(project, 'architecture', 'orders.json'), 'utf8')).toBe(diagram)
    } finally {
      child.stdin.end()
      await new Promise((done) => child.once('close', done))
    }
    // The one refused pairing was told to the person running the command, once, on stderr.
    expect(stderr.match(/a code works once/g)).toHaveLength(1)
    expect(stderr).not.toContain(secret)
  }, 60_000)

  it.skipIf(process.platform === 'win32')('opens the browser through a page only this user may read, so the code is in no process argument, and the page goes once it paired', async () => {
    const tool = join(elsewhere, 'codex-opener/sruja/cli/sruja.js')
    const project = join(elsewhere, 'opened-project')
    const diagram = JSON.stringify({ version: 1, nodes: [{ id: 'svc', type: 'service', name: 'Orders', props: { instances: 1 } }], edges: [] }, null, 2) + '\n'
    await mkdir(join(project, 'architecture'), { recursive: true })
    await writeFile(join(project, 'architecture', 'orders.json'), diagram)
    await cp(join(built, 'codex/sruja'), join(elsewhere, 'codex-opener/sruja'), { recursive: true })
    // The platform's opener, replaced by one that only records what it was given: the real one would open a browser on the machine that runs this.
    const bin = await mkdtemp(join(tmpdir(), 'sruja-opener-'))
    const recorded = join(bin, 'given.txt')
    await writeFile(join(bin, process.platform === 'darwin' ? 'open' : 'xdg-open'), `#!/bin/sh\nprintf '%s\\n' "$1" > "${recorded}"\n`, { mode: 0o755 })

    // The command names the file by the working directory, which on macOS is the folder's real name for itself.
    const child = spawn(process.execPath, [tool, 'mcp', '--project', project, '--link', 'architecture/orders.json'], { cwd: project, env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` } })
    const closed = new Promise((done) => child.once('close', done))
    let stderr = ''
    child.stderr.on('data', (chunk) => (stderr += chunk.toString()))
    child.stdout.on('data', () => undefined)
    const until = async (read) => {
      for (let waited = 0; waited < 200; waited++) {
        const found = await read()
        if (found !== undefined) return found
        await new Promise((done) => setTimeout(done, 50))
      }
      throw new Error(`the packed tool did not answer.\nstderr: ${stderr}`)
    }
    const gone = async (path) => {
      for (let waited = 0; waited < 200; waited++) {
        if (!(await stat(path).catch(() => null))) return true
        await new Promise((done) => setTimeout(done, 50))
      }
      return false
    }
    try {
      const fileUrl = await until(() => readFile(recorded, 'utf8').then((text) => text.trim().split('\n').at(-1), () => undefined))
      // The opener was given a file and nothing else: no address, no port, no code.
      expect(fileUrl).toMatch(/^file:\/\/.*\/open\.html$/)
      const page = await readFile(fileURLToPath(fileUrl), 'utf8')
      const address = page.match(/url=(http:\/\/127\.0\.0\.1:\d+\/#link=[A-Za-z0-9_-]+)/)?.[1]
      const code = new URL(address).hash.slice('#link='.length)
      expect(code).toMatch(/^[A-Za-z0-9_-]{32,}$/)
      expect(fileUrl).not.toContain(code)
      // Only this user may read the page, inside a folder only this user may enter.
      expect(((await stat(fileURLToPath(fileUrl))).mode & 0o777).toString(8)).toBe('600')
      expect(((await stat(join(fileURLToPath(fileUrl), '..'))).mode & 0o777).toString(8)).toBe('700')
      // The printed address still carries the code, on stderr, as the person's way to open it by hand.
      const printed = await until(() => stderr.match(/Sruja editor: (http:\/\/127\.0\.0\.1:\d+\/#link=[A-Za-z0-9_-]+)/)?.[1])
      expect(printed).toBe(address)

      // Once the page paired, the page that sent the browser there is gone, folder and all.
      const paired = await fetch(`${new URL(address).origin}/link/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })
      expect(paired.status).toBe(200)
      expect(await gone(fileURLToPath(fileUrl))).toBe(true)
      expect(await gone(join(fileURLToPath(fileUrl), '..'))).toBe(true)
      expect(stderr).toContain('It opens in the browser now.')
    } finally {
      child.stdin.end()
      await closed
      await rm(bin, { recursive: true, force: true })
    }
  }, 60_000)
})
