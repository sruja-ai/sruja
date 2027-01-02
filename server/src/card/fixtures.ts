import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readPublicDiagram } from '../../../src/io/publicDiagramRead.ts'
import type { PublicDiagram, PublicEdge, PublicNode } from '../../../src/io/publicDiagramFormat.ts'
import { cardPacks } from './packs.ts'

const ROOT = resolve(import.meta.dirname, '../../..')

/** The light theme's tokens by name, read from tokens.css as its first theme block declares them. */
export function lightTokens(): Record<string, string> {
  const css = readFileSync(resolve(ROOT, 'src/styles/tokens.css'), 'utf8')
  const light = css.slice(0, css.indexOf('[data-theme=\'dark\']'))
  return Object.fromEntries([...light.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(([, name, value]) => [name!, value!.toLowerCase()]))
}

/** A block of a copy, at (x, y) in a box of w by h, with no settings. */
export const node = (id: string, type: string, name: string, x: number, y: number, w: number, h: number): PublicNode => ({ id, type, name, layout: { x, y, w, h }, props: {} })

/** A connection between two blocks, with nothing else said of it unless `over` says it. */
export const edge = (id: string, from: string, to: string, over: Partial<PublicEdge> = {}): PublicEdge => ({ id, from, to, props: {}, ...over })

/**
 * A public copy built from `spec` over a one-block diagram, exactly as the service would accept it:
 * the result has been through the reader, and a refusal throws.
 */
export function copyOf(spec: Partial<PublicDiagram> = {}): PublicDiagram {
  const value = { format: 'sruja-public-diagram', version: 1, title: 'Orders', licence: 'CC-BY-4.0', packs: [{ id: 'core' }], nodes: [node('n1', 'service', 'Orders API', 0, 0, 200, 80)], edges: [], ...spec }
  const read = readPublicDiagram(JSON.parse(JSON.stringify(value)), cardPacks)
  if (!read.ok) throw new Error(read.reason)
  return read.diagram
}
