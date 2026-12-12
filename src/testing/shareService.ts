import { answer } from '../../worker/src/service.ts'
import type { Env, ObjectStore } from '../../worker/src/service.ts'

/*
 * The share service as the app meets it in tests: the real one, run without a Worker, on a bucket that is a map.
 * What is sent to it is a request, and what comes back is a response, as on a line.
 */

type Kept = { body: ArrayBuffer; customMetadata: Record<string, string> }

export function fakeShareService(settings: Partial<Env> = {}): { env: Env; objects: Map<string, Kept>; answer: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> } {
  const objects = new Map<string, Kept>()
  const SHARES: ObjectStore = {
    put: async (key, value, options) => {
      objects.set(key, { body: value, customMetadata: { ...options?.customMetadata } })
      return {}
    },
    head: async (key) => objects.get(key) ?? null,
    get: async (key) => {
      const object = objects.get(key)
      return object ? { arrayBuffer: async () => object.body.slice(0), customMetadata: object.customMetadata } : null
    },
    delete: async (key) => {
      objects.delete(key)
    },
  }
  const env: Env = { SHARES, ALLOWED_ORIGINS: 'https://sruja.ai', ...settings }
  return { env, objects, answer: (input, init) => answer(new Request(input, init), env) }
}
