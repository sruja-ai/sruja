// Diagrams whose automatic version could not be saved, so Version history can say so. Kept apart from the
// version store because the store is a lazy chunk: a save that cannot import it must still be able to
// record the miss, and the dialog reads it before the store loads.
const missed = new Set<string>()

export function missedAutomaticVersion(id: string): boolean {
  return missed.has(id)
}

export function markVersionMissed(id: string): void {
  missed.add(id)
}

export function clearVersionMissed(id: string): void {
  missed.delete(id)
}
