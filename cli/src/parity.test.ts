import { readFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { parseModel } from '../../src/model/validate.ts'
import { packRegistry, packsOfModel } from '../../src/packs/appRegistry.ts'
import { packRefsOf } from '../../src/packs/registry.ts'
import { mergeFindings, runRules } from '../../src/rules/engine.ts'
import type { Question } from '../../src/rules/engine.ts'
import { findingKey } from '../../src/rules/types.ts'
import type { Finding } from '../../src/rules/types.ts'
import { allowedRoots } from './mcp/paths.ts'
import { handleMessage } from './mcp/server.ts'
import type { McpContext } from './mcp/tools.ts'
import { nodeRegistry } from './packs.ts'
import { revisionOf } from './readInput.ts'
import { reviewDiagram } from './review.ts'

/*
 * One review, three ways of asking it: the browser's registry (Vite's glob, which the test runner
 * also provides), the CLI's registry of imported manifests, and the MCP server over JSON-RPC.
 * The tuple is (pack, rule, severity, kind, outcome, targets), before questions are merged; the gate
 * is the set of invariant findings, dismissed ones included.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url))

type Surface = { packs: string[]; visible: string[]; gate: string[] }

type Drawing = { path: string; text: string; diagram: Record<string, unknown> }

/** Every example that is one diagram, and the trap. A save holding several is refused by the CLI, and tested there. */
const DRAWINGS: Drawing[] = [...(await readdir(join(ROOT, 'examples'))).filter((name) => name.endsWith('.json')).sort().map((name) => `examples/${name}`), 'src/testing/trap.json']
  .flatMap((path) => {
    const text = readFileSync(join(ROOT, path), 'utf8')
    const diagram: unknown = JSON.parse(text)
    return typeof diagram === 'object' && diagram !== null && Array.isArray((diagram as { nodes?: unknown }).nodes) ? [{ path, text, diagram: diagram as Record<string, unknown> }] : []
  })

function tupleOf(question: Question): string {
  const targets = question.findings.map((finding) => finding.targetId).sort().join(',')
  return [question.packId, question.ruleId, question.severity, question.kind ?? 'advisory', question.outcome ?? '', targets].join(':')
}

function gateOf(findings: readonly Finding[]): string[] {
  return [...new Set(findings.filter((finding) => finding.kind === 'invariant').map(findingKey))].sort()
}

async function browserSurface(diagram: Record<string, unknown>): Promise<Surface> {
  await packRegistry.whenLoaded()
  const active = packRegistry.activeFor(packRefsOf(diagram))
  const opened = await parseModel(diagram, active.packs)
  if (!opened.ok) throw new Error(opened.errors.join('; '))
  // The packs the rules run with, the same call the app makes: installed packs, then the drawing's own block types.
  const packs = packsOfModel(opened.model)
  const all = runRules(opened.model, packs, { includeDismissed: true })
  const dismissed = new Set(opened.model.dismissed)
  return {
    packs: packs.map((pack) => `${pack.id}@${pack.version}`),
    visible: mergeFindings(all.filter((finding) => !dismissed.has(findingKey(finding)))).map(tupleOf),
    gate: gateOf(all),
  }
}

async function cliSurface(path: string, text: string, diagram: Record<string, unknown>): Promise<Surface> {
  const bytes = new TextEncoder().encode(text)
  const review = await reviewDiagram(diagram, nodeRegistry(), { path, bytes, revision: revisionOf(bytes) })
  return {
    packs: review.packs.map((pack) => `${pack.id}@${pack.version}`),
    visible: review.questions.map(tupleOf),
    gate: gateOf(review.blocking),
  }
}

type McpQuestion = { packId: string; ruleId: string; severity: string; kind: string; outcome?: string; targets: string[] }

async function mcpSurface(context: McpContext, path: string): Promise<Surface> {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'review_open', arguments: { path } } }
  const answer = await handleMessage(JSON.stringify(request), context)
  const message = JSON.parse(answer ?? '') as { error?: { message: string }; result?: { content: { text: string }[] } }
  if (message.error) throw new Error(message.error.message)
  const data = JSON.parse(message.result?.content[0]?.text ?? '') as { packs: { id: string; version: string }[]; questions: McpQuestion[]; blocking: string[] }
  return {
    packs: data.packs.map((pack) => `${pack.id}@${pack.version}`),
    visible: data.questions.map((question) => [question.packId, question.ruleId, question.severity, question.kind, question.outcome ?? '', [...question.targets].sort().join(',')].join(':')),
    gate: [...data.blocking].sort(),
  }
}

describe('the same review on every surface', () => {
  let context: McpContext

  beforeAll(async () => {
    context = { roots: await allowedRoots([ROOT]), registry: nodeRegistry() }
  })

  it.each(DRAWINGS)('$path', async ({ path, text, diagram }) => {
    const browser = await browserSurface(diagram)
    const cli = await cliSurface(path, text, diagram)
    const mcp = await mcpSurface(context, path)

    expect(cli.packs).toEqual(browser.packs)
    expect(mcp.packs).toEqual(browser.packs)
    expect(cli.visible).toEqual(browser.visible)
    expect(mcp.visible).toEqual(browser.visible)
    expect(cli.gate).toEqual(browser.gate)
    expect(mcp.gate).toEqual(browser.gate)
  })
})
