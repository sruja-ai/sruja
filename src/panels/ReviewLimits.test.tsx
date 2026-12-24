import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { createRegistry, packsFor } from '../packs/registry.ts'
import { model, node } from '../testing/fixtures.ts'
import { ReviewLimits } from './ReviewLimits.tsx'

const contract = { type: 'contract', label: 'Contract', category: 'Teams', colour: '#64748B', extends: 'general-concept' }

it('counts the blocks of a General kind that built-in questions do not cover', () => {
  const drawing = { ...model([node('api', 'service'), node('terms', 'contract')]), blocks: [contract] }
  const said = renderToStaticMarkup(<ReviewLimits nodes={drawing.nodes} packs={packsFor(drawing, createRegistry([]))} />)
  expect(said).toContain('1 General block in this diagram')
  expect(said).toContain('do not cover its type.')
})

it('says nothing about General blocks in a diagram without one', () => {
  expect(renderToStaticMarkup(<ReviewLimits nodes={[node('api', 'service')]} packs={[core]} />)).not.toContain('General block')
})
