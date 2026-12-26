import { READER_LIMIT } from '../io/shareProtocol.ts'

type Reader = { email: string }

export function previewReaders(text: string, readers: readonly Reader[], self?: string | null, domain?: string | null) {
  const known = new Set(readers.map(reader => reader.email.toLowerCase()))
  const addresses = text.toLowerCase().split(/[,;\s]+/).filter(Boolean)
  const unique = [...new Set(addresses)]
  const owner = self?.trim().toLowerCase()
  const workspace = domain?.trim().toLowerCase()
  const invalid = unique.filter(email => !/^[^\s@<>(),;]{1,64}@[^\s@<>(),;]{1,190}$/.test(email) ||
    email === owner || (workspace && email.split('@')[1] !== workspace))
  const emails = unique.filter(email => !known.has(email))
  return { emails, invalid, skipped: addresses.length - emails.length, overflow: readers.length + emails.length > READER_LIMIT }
}
