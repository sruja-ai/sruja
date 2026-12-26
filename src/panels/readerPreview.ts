import { READER_LIMIT } from '../io/shareProtocol.ts'

type Reader = { email: string }

export function previewReaders(text: string, readers: readonly Reader[]) {
  const known = new Set(readers.map(reader => reader.email.toLowerCase()))
  const addresses = text.toLowerCase().split(/[,;\s]+/).filter(Boolean)
  const unique = [...new Set(addresses)]
  const invalid = unique.filter(email => !/^[^\s@<>(),;]{1,64}@[^\s@<>(),;]{1,190}$/.test(email))
  const emails = unique.filter(email => !known.has(email))
  return { emails, invalid, skipped: addresses.length - emails.length, overflow: readers.length + emails.length > READER_LIMIT }
}
