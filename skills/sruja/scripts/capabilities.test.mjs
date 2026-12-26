import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { EXPECTED_PROTOCOL_VERSION, probeCapabilities } from './capabilities.mjs'

const { describe, it } = process.env.VITEST ? await import('vitest') : await import('node:test')

const execFileAsync = promisify(execFile)
const scriptPath = fileURLToPath(new URL('./capabilities.mjs', import.meta.url))
const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const cliEntry = join(repoRoot, 'cli/src/main.ts')
const examplesDir = join(repoRoot, 'examples')

async function runCli(args, script = scriptPath) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [script, ...args], {
      cwd: repoRoot,
    })
    return { code: 0, stdout, stderr }
  } catch (error) {
    return {
      code: typeof error.code === 'number' ? error.code : 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    }
  }
}

async function withFakeServer(source, fn) {
  const dir = await mkdtemp(join(tmpdir(), 'sruja-capabilities-test-'))
  const file = join(dir, 'fake-server.mjs')
  await writeFile(file, source, 'utf8')
  try {
    await fn(dir, file)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

describe('capabilities helper', () => {
  it('lists the tools advertised by the checkout sruja MCP server', async () => {
    const result = await probeCapabilities({
      command: [process.execPath, cliEntry],
      allowDirs: [examplesDir],
      requiredTools: ['review_open', 'review_preview'],
    })

    assert.equal(result.ok, true, result.error)
    assert.equal(result.protocolVersion, EXPECTED_PROTOCOL_VERSION)
    assert.equal(result.serverInfo?.name, 'sruja-review')
    assert.deepEqual(result.missingTools, [])
    assert.deepEqual(
      [...result.tools].sort(),
      ['resource_compare', 'review_diff', 'review_open', 'review_preview', 'review_questions', 'system_context'],
    )
  })

  it('exits 0 from the CLI when all required tools are present', async () => {
    const run = await runCli([
      '--allow',
      examplesDir,
      '--require',
      'review_open',
      '--require',
      'review_preview',
      '--',
      process.execPath,
      cliEntry,
    ])

    assert.equal(run.code, 0, run.stderr)
    const parsed = JSON.parse(run.stdout)
    assert.equal(parsed.ok, true)
    assert.ok(parsed.tools.includes('review_open'))
    assert.ok(parsed.tools.includes('review_preview'))
  })

  it('runs through a symlinked install directory and reports a missing executable', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sruja-linked-bin-'))
    try {
      const linked = join(dir, 'installed')
      await symlink(import.meta.dirname, linked, 'junction')
      const run = await runCli(['--allow', examplesDir, '--bin', join(dir, 'missing')], join(linked, 'capabilities.mjs'))
      assert.equal(run.code, 1)
      assert.equal(JSON.parse(run.stdout).ok, false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('exits non-zero when the executable is missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sruja-missing-bin-'))
    try {
      const missingBin = join(dir, 'sruja')
      const run = await runCli(['--allow', examplesDir, '--bin', missingBin])

      assert.equal(run.code, 1)
      const parsed = JSON.parse(run.stdout)
      assert.equal(parsed.ok, false)
      assert.match(parsed.error, /not found/i)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects a server returning an unsupported protocolVersion without sending further requests', async () => {
    await withFakeServer(
      `
import { writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
const logPath = process.argv[2]
const seen = []
const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const msg = JSON.parse(line)
  seen.push(msg.method)
  writeFileSync(logPath, JSON.stringify(seen), 'utf8')
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '0.0.0' } },
    }) + '\\n')
    return
  }
  if (msg.method === 'tools/list') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: { tools: [{ name: 'review_open' }, { name: 'review_preview' }] },
    }) + '\\n')
  }
})
`,
      async (dir, file) => {
        const logPath = join(dir, 'methods.json')
        const run = await runCli([
          '--allow',
          dir,
          '--require',
          'review_open',
          '--require',
          'review_preview',
          '--',
          process.execPath,
          file,
          logPath,
        ])
        assert.equal(run.code, 1)
        const parsed = JSON.parse(run.stdout)
        assert.equal(parsed.ok, false)
        assert.equal(parsed.protocolVersion, '2024-11-05')
        assert.match(parsed.error, /2024-11-05/)
        assert.match(parsed.error, /2025-06-18/)
        const seen = JSON.parse(await readFile(logPath, 'utf8'))
        assert.deepEqual(seen, ['initialize'])
      },
    )
  })

  it('exits non-zero and reports missingTools when a named tool is absent', async () => {
    const run = await runCli([
      '--allow',
      examplesDir,
      '--require',
      'review_open',
      '--require',
      'nonexistent_apply_tool',
      '--',
      process.execPath,
      cliEntry,
    ])

    assert.equal(run.code, 1)
    const parsed = JSON.parse(run.stdout)
    assert.equal(parsed.ok, false)
    assert.deepEqual(parsed.missingTools, ['nonexistent_apply_tool'])
    assert.match(parsed.error, /nonexistent_apply_tool/)
  })

  it('exits 2 when --allow is missing', async () => {
    const run = await runCli([])

    assert.equal(run.code, 2)
    assert.match(run.stderr, /--allow/)
  })

  it('rejects a server that does not advertise tools capability', async () => {
    await withFakeServer(
      `
import { createInterface } from 'node:readline'
const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const msg = JSON.parse(line)
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'stub', version: '0.0.0' } },
    }) + '\\n')
  }
})
`,
      async (dir, file) => {
        const result = await probeCapabilities({
          command: [process.execPath, file],
          allowDirs: [dir],
        })
        assert.equal(result.ok, false)
        assert.match(result.error, /tools capability/i)
      },
    )
  })

  it('reports a clean error when the server exits before answering', async () => {
    await withFakeServer(
      `
process.stderr.write('boom\\n')
process.exit(3)
`,
      async (dir, file) => {
        const result = await probeCapabilities({
          command: [process.execPath, file],
          allowDirs: [dir],
        })
        assert.equal(result.ok, false)
        assert.match(result.error, /exit code 3/)
        assert.match(result.error, /boom/)
      },
    )
  })
})
