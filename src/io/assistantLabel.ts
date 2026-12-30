// Inspect the complete field before truncation, including pasted encrypted links.
export function safeLabel(value: string) {
  return !/[:/\\#@%]|[\p{L}\d]\.[\p{L}\d]|[\w-]{43}/u.test(value)
}
