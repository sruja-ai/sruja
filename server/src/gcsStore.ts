import type { Bucket } from '@google-cloud/storage'
import type { ObjectStore } from './service.ts'

/*
 * The part of a Cloud Storage bucket the share service uses. Objects live under `s/`, so other prefixes stay free.
 * Each put carries the time it was made as the object's custom time, which is what the bucket's lifecycle rule counts
 * from when it takes a share away after its year is up.
 */

const PREFIX = 's/'

/** A bucket, or the part of one a test stands in for. */
export type StoreBucket = {
  file(name: string): FileLike
}

/** What `gcsStore` uses of a Cloud Storage file. A test provides the same shape without the Google library. */
export type FileLike = {
  save(data: Buffer, options: { resumable: boolean; contentType: string; metadata: { metadata?: Record<string, string>; customTime?: string } }): Promise<unknown>
  getMetadata(): Promise<[Record<string, unknown>]>
  download(): Promise<[Buffer]>
  delete(options: { ignoreNotFound: boolean }): Promise<unknown>
}

export function gcsStore(bucket: Bucket | StoreBucket): ObjectStore {
  const under = (key: string) => `${PREFIX}${key}`
  return {
    async put(key, value, options) {
      const customTime = options?.customMetadata?.made ?? new Date().toISOString()
      await bucket.file(under(key)).save(Buffer.from(value), {
        resumable: false,
        contentType: 'application/octet-stream',
        metadata: { metadata: options?.customMetadata, customTime },
      })
    },
    async head(key) {
      try {
        const [metadata] = await bucket.file(under(key)).getMetadata()
        return { customMetadata: (metadata.metadata as Record<string, string> | undefined) ?? {} }
      } catch (error) {
        if (isNotFound(error)) return null
        throw error
      }
    },
    async get(key) {
      try {
        const file = bucket.file(under(key))
        const [metadata] = await file.getMetadata()
        const [bytes] = await file.download()
        return {
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
          customMetadata: (metadata.metadata as Record<string, string> | undefined) ?? {},
        }
      } catch (error) {
        if (isNotFound(error)) return null
        throw error
      }
    },
    async delete(key) {
      await bucket.file(under(key)).delete({ ignoreNotFound: true })
    },
  }
}

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 404
}
