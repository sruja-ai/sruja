import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const here = new URL('.', import.meta.url)
const page = readFileSync(new URL('index.html', here), 'utf8')
const diagram = JSON.parse(readFileSync(new URL('../architecture/system.json', here), 'utf8'))
const model = diagram.diagrams[0].model
const share = model.flows.find((flow: { id: string }) => flow.id === 'share')
const node = (id: string) => model.nodes.find((own: { id: string }) => own.id === id)

function strip(): string {
  const start = page.indexOf('id="share-flow"')
  expect(start, 'the closing section carries the share strip').toBeGreaterThan(-1)
  return page.slice(start, page.indexOf('</section>', start))
}

describe('the share strip matches the diagram the product keeps', () => {
  it('carries the four captions of the share flow, in order', () => {
    const items = [...strip().matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)].map(([, attrs, text]) => ({
      attrs,
      text: text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
    }))
    expect(items.map((item) => item.text)).toEqual(share.steps.map((step: { caption: string }) => step.caption))
    expect(items.slice(0, 3).map((item) => item.attrs.match(/data-edge="([^"]+)"/)?.[1])).toEqual(share.steps.slice(0, 3).map((step: { edge: string }) => step.edge))
    expect(items[3].attrs.match(/data-node="([^"]+)"/)?.[1]).toBe(share.steps[3].nodes[0])
  })

  it('ends on the browser, where the key is made', () => {
    expect(node('app')?.name).toBe('Web app')
    expect(strip()).toContain('id="share-app"')
  })

  it('binds the picture blocks to the diagram names, and the key to the browser block', () => {
    const stripHtml = strip()
    for (const [id, nodeId] of [['share-you', 'person'], ['share-app', 'app'], ['share-service', 'server'], ['share-files', 'files']]) {
      const name = node(nodeId)?.name
      expect(stripHtml, `${id} carries the diagram block name ${name}`).toContain(`<b>${name}</b>`)
    }
    const key = stripHtml.indexOf('id="share-key"')
    expect(key).toBeGreaterThan(stripHtml.indexOf('id="share-app"'))
    expect(key).toBeLessThan(stripHtml.indexOf('id="share-service"'))
  })

  it('keeps the key claim scoped, as the Share service note does', () => {
    const note: string = node('server')?.notes ?? ''
    expect(note).toContain('It can read team versions')
    expect(note).toContain('the key stays in the link')
    expect(strip()).toContain('For these links, the service never gets the key.')
    expect(strip()).toContain('the service can read those diagrams')
  })

  it('sends the curious visitor into the present-mode talk', () => {
    expect(strip()).toContain('href="https://app.sruja.ai/?example=sruja&amp;present=1"')
    expect(strip()).toContain('Go through the full diagram in Sruja')
  })

  it('reads whole without JS, and reveals its control only by script', () => {
    expect(strip()).toContain('<button id="share-replay" type="button" hidden')
    expect(strip()).not.toContain('<script')
  })

  it('stays still when motion is reduced', async () => {
    const css = (await import('./home.css?raw')).default
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*\.share-wire--now[\s\S]*animation:\s*none/)
  })

  it('pulses only finitely, so motion stops beside the text', async () => {
    const css = (await import('./home.css?raw')).default
    expect(css).toMatch(/animation:\s*share-pulse\s+900ms ease-in-out 2\b/)
    expect(css.match(/share-pulse[^}]*infinite/)).toBeNull()
  })
})
