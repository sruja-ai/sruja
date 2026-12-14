/** The id a block type gets from its name, read like the packs' own: "Payment service" is paymentService. */
export function typeIdOf(name: string): string {
  const words = name.trim().split(/\s+/)
  const first = (words[0] ?? '').toLowerCase()
  const rest = words.slice(1).map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
  return (first + rest.join('')).replace(/[^a-zA-Z0-9]/g, '') || 'custom'
}
