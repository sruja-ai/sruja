/** What the inbox bell says to ears: the inbox it opens, and how much waits in it. */
export const inboxButtonLabel = (waiting: number): string => (waiting > 0 ? `Inbox — ${waiting} waiting` : 'Inbox')
