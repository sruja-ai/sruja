import { describe, expect, it } from 'vitest'
import { gcsStore } from './gcsStore.ts'
import type { FileLike, StoreBucket } from './gcsStore.ts'

/*
 * The bucket stand-in keeps what the service writes and answers like Cloud Storage: a missing object is a 404, and
 * custom metadata comes back as it was put. Nothing here talks to Google.
 */

type Kept = {
  body: Buffer
  customTime?: string
  metadata?: Record<string, string>
  contentType?: string
}

class NotFound extends Error {
  code = 404
}

function fakeBucket(): { bucket: StoreBucket; objects: Map<string, Kept> } {
  const objects = new Map<string, Kept>()
  const bucket: StoreBucket = {
    file(name: string): FileLike {
      return {
        async save(data, options) {
          objects.set(name, {
            body: Buffer.from(data),
            customTime: options.metadata.customTime,
            metadata: options.metadata.metadata,
            contentType: options.contentType,
          })
        },
        async getMetadata() {
          const kept = objects.get(name)
          if (!kept) throw new NotFound('no such object')
          return [{ metadata: kept.metadata }]
        },
        async download() {
          const kept = objects.get(name)
          if (!kept) throw new NotFound('no such object')
          return [kept.body]
        },
        async delete({ ignoreNotFound }) {
          if (!objects.has(name) && !ignoreNotFound) throw new NotFound('no such object')
          objects.delete(name)
        },
      }
    },
  }
  return { bucket, objects }
}

const ID = 'abcdefghijklmnop'
const BYTES = new Uint8Array([1, 2, 3, 4]).buffer

describe('keeping sealed bytes in Cloud Storage', () => {
  it('keeps them under s/, not at the bucket root', async () => {
    const { bucket, objects } = fakeBucket()

    await gcsStore(bucket).put(ID, BYTES)

    expect([...objects.keys()]).toEqual([`s/${ID}`])
  })

  it('gives the same bytes back, with the metadata it was given', async () => {
    const { bucket } = fakeBucket()
    const store = gcsStore(bucket)
    await store.put(ID, BYTES, { customMetadata: { edit: 'abc', made: '2026-12-12T09:30:00.000Z', expires: '2027-12-12T09:30:00.000Z' } })

    const back = await store.get(ID)

    expect([...new Uint8Array(await back!.arrayBuffer())]).toEqual([1, 2, 3, 4])
    expect(back!.customMetadata).toEqual({ edit: 'abc', made: '2026-12-12T09:30:00.000Z', expires: '2027-12-12T09:30:00.000Z' })
  })

  it('says nothing is there for a name it never kept', async () => {
    const { bucket } = fakeBucket()
    const store = gcsStore(bucket)

    expect(await store.head(ID)).toBeNull()
    expect(await store.get(ID)).toBeNull()
  })

  it('sets the custom time of every put, so the lifecycle rule has something to count from', async () => {
    const { bucket, objects } = fakeBucket()
    const store = gcsStore(bucket)
    const before = Date.now()

    await store.put(ID, BYTES)

    const customTime = objects.get(`s/${ID}`)!.customTime!
    expect(Date.parse(customTime)).toBeGreaterThanOrEqual(before)
    expect(Date.parse(customTime)).toBeLessThanOrEqual(Date.now())
  })

  it('uses the share’s own made time as the custom time when it is given one', async () => {
    const { bucket, objects } = fakeBucket()

    await gcsStore(bucket).put(ID, BYTES, { customMetadata: { made: '2026-12-12T09:30:00.000Z' } })

    expect(objects.get(`s/${ID}`)!.customTime).toBe('2026-12-12T09:30:00.000Z')
  })

  it('writes as bytes to save, whatever the caller says the type is', async () => {
    const { bucket, objects } = fakeBucket()

    await gcsStore(bucket).put(ID, BYTES, { httpMetadata: { contentType: 'text/html' } })

    expect(objects.get(`s/${ID}`)!.contentType).toBe('application/octet-stream')
  })

  it('takes one away, and says nothing when it was already gone', async () => {
    const { bucket, objects } = fakeBucket()
    const store = gcsStore(bucket)
    await store.put(ID, BYTES)

    await store.delete(ID)
    expect(objects.size).toBe(0)
    await expect(store.delete(ID)).resolves.toBeUndefined()
  })

  it('gives a head of what is kept, without the bytes', async () => {
    const { bucket } = fakeBucket()
    const store = gcsStore(bucket)
    await store.put(ID, BYTES, { customMetadata: { edit: 'abc' } })

    expect(await store.head(ID)).toEqual({ customMetadata: { edit: 'abc' } })
  })
})
