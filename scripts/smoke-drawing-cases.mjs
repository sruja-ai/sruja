// A service is the default. Each pair is an intended directed connection.
export const scenarios = [
  ['checkout', 'beginner', ['Checkout', 'Orders', 'Payments', 'Orders DB:Database', 'Events:Queue'], [[0, 1], [1, 2], [1, 3], [1, 4]]],
  ['payments', 'backend', ['Gateway', 'Payments', 'Issuer', 'Ledger:Database'], [[0, 1], [1, 2], [1, 3]]],
  ['shortener', 'keyboard', ['Redirect', 'Lookup', 'URLs:Database'], [[0, 1], [1, 2]]],
  ['chat', 'rapid', ['Chat', 'Presence', 'History:Database', 'Messages:Queue'], [[0, 1], [0, 2], [0, 3]]],
  ['delivery', 'architect', ['Dispatch', 'Routing', 'Maps', 'Locations:Database'], [[0, 1], [1, 2], [0, 3]]],
  ['hospital', 'returning', ['Bookings', 'Calendar', 'Appointments:Database', 'Reminders:Queue'], [[0, 1], [1, 2], [0, 3]]],
  ['streaming', 'backend', ['Player', 'Catalog', 'Metadata:Database', 'Encoding:Queue'], [[0, 1], [1, 2], [1, 3]]],
  ['auth', 'rapid', ['API', 'Identity', 'Sessions:Database'], [[0, 1], [1, 2]]],
  ['events', 'architect', ['Orders', 'Topic:Queue', 'Fulfilment', 'Stock:Database'], [[0, 1], [1, 2], [2, 3]]],
  ['agent', 'beginner', ['Agent', 'Planner', 'Tools', 'Memory:Database'], [[0, 1], [1, 2], [0, 3]]],
  ['placement', 'placement', ['Service', 'Service', 'Database'], []],
  ['phone', 'mobile', ['Service', 'Database'], [[0, 1]]],
].map(([id, persona, blocks, links]) => ({ id, persona, blocks, links }))

export function overlaps(rects) {
  const pairs = []
  for (const [i, a] of rects.entries()) {
    for (const b of rects.slice(i + 1)) {
      if (
        Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) + 1 &&
        Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y) + 1
      )
        pairs.push([a.name, b.name])
    }
  }
  return pairs
}
