/** What is said of a tab that fell behind, in the card and in the message it becomes when the card is put away. */
export const staleTabWords = (name: string, deleted: boolean): string =>
  deleted
    ? `"${name}" was deleted in another tab while you were working on it. Your version is still on screen.`
    : `"${name}" was saved in another tab while you were working on it. Your version is still on screen.`
