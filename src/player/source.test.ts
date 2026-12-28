import { afterEach, expect, it } from 'vitest'
import { embedCode } from '../io/embed.ts'
import { encryptShare } from '../io/shareCrypto.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { drawingText } from '../io/drawings.ts'
import { frameOf } from '../model/playback.ts'
import { phoneExchange } from './focus.ts'
import { playerSource } from './source.ts'

const base = 'https://app.sruja.ai/'
const id = 'abcdefghijklmnop'

afterEach(() => {
  shareFetchIs(fetch)
  shareServiceIs(null)
})

it('embeds only the anonymous link and reads the encrypted copy without sending the key', async () => {
  const text = await drawingText('learn-banking')
  const { key, bytes } = await encryptShare(new TextEncoder().encode(text!))
  const link = base + '?diagram=private&lang=en#s=' + id + '&k=' + key + '&d=private'
  const code = embedCode(link)
  expect(code).toContain('allowfullscreen')
  expect(code).not.toContain('private')
  const src = code!.match(/src="([^"]+)"/)![1]!.replaceAll('&amp;', '&')
  expect(src).toBe(base + 'embed.html#s=' + id + '&k=' + key)
  const calls: Request[] = []
  shareServiceIs('https://share.example')
  shareFetchIs(async (url, init) => {
    calls.push(new Request(url, init))
    return new Response(bytes)
  })
  const { drawing, app } = await playerSource(new URL(src))
  expect(drawing.model.flows?.[0]?.id).toBe('banking')
  expect(app.href).toBe(base + '#s=' + id + '&k=' + key)
  expect(calls).toHaveLength(1)
  expect(calls[0]?.method).toBe('GET')
  expect(calls[0]?.url).not.toContain(key)
  shareFetchIs(async () => new Response(null, { status: 404 }))
  await expect(playerSource(new URL(src))).rejects.toThrow()
})

it('refuses team links, bad keys and unknown drawings without contacting any service', async () => {
  let calls = 0
  shareServiceIs('https://share.example')
  shareFetchIs(async () => { calls++; return new Response() })
  for (const end of ['#s=' + id, '#s=' + id + '&k=bad', '?example=../../private', '?src=https://other.example']) {
    expect(embedCode(base + end)).toBeNull()
    await expect(playerSource(new URL(base + 'embed.html' + end))).rejects.toThrow()
  }
  expect(calls).toBe(0)
})

it('keeps the original drawing and the direction of replies when framing a phone exchange', async () => {
  const { drawing, app } = await playerSource(new URL(base + 'embed.html?example=system-banking-lag-changed'))
  expect(app.href).toBe(base + '?example=system-banking-lag-changed')
  const model = drawing.model
  const flow = model.flows!.find(row => row.steps.some(step => step.type === 'response'))!
  const frame = frameOf(model, flow, flow.steps.findIndex(step => step.type === 'response'))
  const phone = phoneExchange(model, frame)
  expect(phone.nodes).toHaveLength(2)
  expect(phone.nodes.every(node => !node.parent)).toBe(true)
  expect(model.nodes).toHaveLength(20)
  expect(frame.travelling[0]?.back).toBe(true)
  expect(phone.edges[0]).toEqual(model.edges.find(edge => edge.id === frame.travelling[0]!.edge))
  expect(phoneExchange(model, frameOf(model, flow, -1))).toBe(model)
})
