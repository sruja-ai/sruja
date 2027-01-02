import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { GROUP_KINDS } from '../../../src/model/groups.ts'
import { manifest as aws } from '../../../src/packs/aws/manifest.ts'
import { core } from '../../../src/packs/core/manifest.ts'
import { blockColour, CARD_COLOURS, GROUP_COLOURS, TOKEN_OF } from './colours.ts'

const ROOT = resolve(import.meta.dirname, '../../..')

/** The light theme's tokens by name, read from tokens.css as its first theme block declares them. */
export function lightTokens(): Record<string, string> {
  const css = readFileSync(resolve(ROOT, 'src/styles/tokens.css'), 'utf8')
  const light = css.slice(0, css.indexOf('[data-theme=\'dark\']'))
  return Object.fromEntries([...light.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(([, name, value]) => [name!, value!.toLowerCase()]))
}

it('draws with the light theme, each colour the value of the token it names', () => {
  const tokens = lightTokens()
  expect(CARD_COLOURS).toEqual({ canvas: '#fafbfd', panel: '#ffffff', ink: '#15181e', author: '#3b4250', quiet: '#667085', link: '#848d9c', linkArrow: '#848d9c' })
  for (const [role, value] of Object.entries(CARD_COLOURS)) expect(tokens[TOKEN_OF[role as keyof typeof CARD_COLOURS]!], role).toBe(value)
})

it('draws each kind of group in the colour of its kind', () => {
  const tokens = lightTokens()
  for (const kind of GROUP_KINDS) expect(GROUP_COLOURS[kind], kind).toBe(tokens[`--group-${kind}`])
})

it('draws a block in the colour its pack gives its kind, and a type no pack defines in grey', () => {
  const service = core.palette.find((entry) => entry.type === 'service')!
  expect(blockColour([core], 'service')).toBe(service.colour)
  const first = aws.palette![0]!
  expect(blockColour([core, aws], first.type)).toBe(first.colour)
  expect(blockColour([core], 'nothingHere')).toBe('#808a9d')
})

it('keeps the font and its licence as they were downloaded, by checksum', () => {
  const lines = readFileSync(resolve(ROOT, 'server/fonts/sha256.txt'), 'utf8').trim().split('\n')
  expect(lines).toHaveLength(2)
  for (const line of lines) {
    const [sum, file] = line.split(/\s+/)
    expect(createHash('sha256').update(readFileSync(resolve(ROOT, 'server/fonts', file!))).digest('hex'), file).toBe(sum)
  }
})
