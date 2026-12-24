/** Normalizes a block name so `orders-db`, `orders_db`, and `Orders DB` match by name. */
export function normalizeResourceName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '')
}
