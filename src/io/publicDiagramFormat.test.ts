import { expect, it } from 'vitest'
import type { PropField } from '../packs/types.ts'
import { publicBytes, publicText, publicValue, publicVersion } from './publicDiagramFormat.ts'

it('takes plain words in several scripts and refuses what hides or redirects text', () => {
  for (const good of ['注文', 'طلب', 'Café', 'Cafe\u0301', '📦', 'A "quoted" name', 'API / v2', 'a\u200Cb', '👨\u200D👩\u200D👧']) expect(publicText(good, 120), good).toBe(true)
  const hidden = [
    '', '   ', 'a\nb', 'a\tb', 'a\u202Eb', 'a\u2066b', 'a\u200Bb', 'a\uFEFFb', '\uD800', 'x'.repeat(121),
    'a\u2028b', 'a\u2029b', 'a\u061Cb', 'a\u2060b', 'a\u{E0041}b', '\u3164', 'a\uFFA0', 'a\u115F', 'a\u1160',
  ]
  for (const bad of hidden) expect(publicText(bad, 120), JSON.stringify(bad)).toBe(false)
  expect(publicText('x'.repeat(120), 120)).toBe(true)
})

it('takes a pack version only in the shape the packs write them', () => {
  for (const good of ['1.0.0', '0.1.0', '1.0.0-beta.1', '1.0.0-beta+exp.sha.5114f85']) expect(publicVersion(good), good).toBe(true)
  for (const bad of ['', 'v1.0.0', '1.0', '1.0.0 x', 'MARKER\nnot a version', `1.0.0-${'x'.repeat(40)}`, 1, undefined]) expect(publicVersion(bad), String(bad)).toBe(false)
})

it('keeps a number only when finite, in range and within three decimal places', () => {
  const replicas: PropField = { key: 'replicas', label: 'Replicas', type: 'number', min: 1, step: 1 }
  for (const good of [1, 3, 2.5, 0.1 + 0.2 + 1]) expect(publicValue(replicas, good), String(good)).toBe(true)
  for (const bad of [0, -1, Infinity, NaN, 2 ** 53, 1.2345, '3', null, true]) expect(publicValue(replicas, bad), String(bad)).toBe(false)
  expect(publicValue({ key: 't', label: 'T', type: 'number' }, 1e15)).toBe(false)
})

it('keeps a choice only from its options and a yes or no only as a boolean', () => {
  const protocol: PropField = { key: 'protocol', label: 'Protocol', type: 'enum', options: [{ value: '', label: 'Not said' }, { value: 'https', label: 'HTTPS' }] }
  expect(publicValue(protocol, '')).toBe(true)
  expect(publicValue(protocol, 'https')).toBe(true)
  expect(publicValue(protocol, 'ftp')).toBe(false)
  const breaker: PropField = { key: 'circuitBreaker', label: 'Breaker', type: 'boolean' }
  expect(publicValue(breaker, false)).toBe(true)
  expect(publicValue(breaker, 'false')).toBe(false)
  expect(publicValue({ key: 'region', label: 'Region', type: 'text' }, 'eu')).toBe(false)
  expect(publicValue({ key: 'carries', label: 'Carries', type: 'multienum', options: [] }, ['x'])).toBe(false)
})

it('counts bytes as UTF-8', () => {
  expect(publicBytes('')).toBe(0)
  expect(publicBytes('a')).toBe(1)
  expect(publicBytes('注文')).toBe(6)
  expect(publicBytes('📦')).toBe(4)
})
