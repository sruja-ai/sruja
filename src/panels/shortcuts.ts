/*
 * Every shortcut, written once. The help sheet lists them and the keys themselves live in
 * `canvas/keyboard.ts`; a test keeps the two from drifting apart.
 */

/** One way to do something with the keyboard. A chord is the keys pressed together; several chords mean any of them works. */
export type Shortcut = { chords: readonly (readonly string[])[]; action: string }

export type ShortcutGroup = { title: string; items: readonly Shortcut[] }

const CMD = 'Ctrl/Cmd'

export const SHORTCUTS: readonly ShortcutGroup[] = [
  {
    title: 'Change the diagram',
    items: [
      { chords: [[CMD, 'Z']], action: 'Undo' },
      { chords: [[CMD, 'Shift', 'Z'], [CMD, 'Y']], action: 'Redo' },
      { chords: [[CMD, 'C']], action: 'Copy' },
      { chords: [[CMD, 'X']], action: 'Cut' },
      { chords: [[CMD, 'V']], action: 'Paste' },
      { chords: [[CMD, 'D']], action: 'Duplicate' },
      { chords: [[CMD, 'A']], action: 'Select everything' },
      { chords: [[CMD, 'G']], action: 'Put what is selected in a new group' },
      { chords: [[CMD, 'Shift', 'G']], action: 'Ungroup: take the group away and keep its blocks' },
      { chords: [[CMD, 'S']], action: 'Download the open diagram as a file' },
      { chords: [['Enter']], action: 'With the connect tool chosen: pick the block chosen, to start or finish the link' },
      { chords: [['Delete'], ['Backspace']], action: 'Delete what is selected' },
      { chords: [['←', '→', '↑', '↓']], action: 'Move what is selected by one step; with the connect tool, choose the block to join' },
      { chords: [['Shift', '←', '→', '↑', '↓']], action: 'Move it by ten steps' },
      { chords: [['Esc']], action: 'Select nothing, and go back to the select tool' },
    ],
  },
  {
    title: 'Tools',
    items: [
      { chords: [['Shift', 'V']], action: 'Select and move' },
      { chords: [['Shift', 'H']], action: 'Pan with the hand' },
      { chords: [['Shift', 'L']], action: 'Connect: click one block, then another' },
      { chords: [['Shift', 'B']], action: 'Box tool: dragging on empty canvas draws a box round blocks' },
    ],
  },
  {
    title: 'Move between diagrams',
    items: [
      { chords: [['Alt', '↑']], action: 'Open the diagram above' },
      { chords: [['Alt', '←'], ['Alt', '→']], action: 'Back and forward through the diagrams visited' },
      { chords: [['Enter']], action: 'With a block selected: open the diagram inside, or rename a block that has nothing inside' },
    ],
  },
  {
    title: 'Look at the diagram',
    items: [
      { chords: [['+']], action: 'Zoom in' },
      { chords: [['-']], action: 'Zoom out' },
      { chords: [['0']], action: 'Zoom to 100 %' },
      { chords: [['1']], action: 'Fit the whole diagram in the view' },
      { chords: [['Shift', '1']], action: 'Fit what is selected in the view' },
      { chords: [['\\']], action: 'Hide or show the side panels' },
      { chords: [['?']], action: 'Show this sheet' },
    ],
  },
  {
    title: 'Present a scenario',
    items: [
      { chords: [[CMD, 'Enter']], action: 'Present a scenario' },
      { chords: [['Space']], action: 'Play or pause' },
      { chords: [['Click'], ['Enter'], ['→']], action: 'Next step' },
      { chords: [['←']], action: 'Step back' },
      { chords: [['Home'], ['End']], action: 'The first step, or the last' },
      { chords: [['F']], action: 'Have the view follow each step, or stay still' },
      { chords: [['A']], action: 'Switch between the current step and the whole architecture' },
      { chords: [['Esc']], action: 'Stop presenting' },
    ],
  },
  {
    title: 'On the canvas',
    items: [
      // A letter on its own always searches, with a capital or without. That is why the tools are chosen with Shift.
      { chords: [['A to Z'], ['/']], action: 'Find a block: start typing anywhere on the canvas' },
      { chords: [['Space', 'drag']], action: 'Pan' },
      { chords: [['Shift', 'drag']], action: 'Select several with a box' },
      { chords: [['Shift', 'click']], action: 'Add to the selection, or take out of it' },
      { chords: [['Drag']], action: 'Drop a block on a group to put it inside, or off the group to take it out' },
      { chords: [['F2']], action: 'Rename the block that is selected, or write in a note' },
      { chords: [[CMD, 'K']], action: 'Search the whole system for a block or tool' },
      { chords: [['Shift', 'O']], action: 'Open the diagram the selected block opens, when it has a marker' },
      { chords: [['Shift', 'U']], action: 'Go up one level, to the diagram this one was opened from' },
      { chords: [['Shift', 'M']], action: 'Show or hide the system map' },
      { chords: [['Alt', '←'], ['Alt', '→']], action: 'Back and forward through the diagrams visited' },
      { chords: [['Shift', 'F10']], action: 'Open the menu for what is selected' },
    ],
  },
]

/** The groups whose actions or keys match what was typed, in any casing. Groups with no match are left out. */
export function filterShortcuts(groups: readonly ShortcutGroup[], query: string): ShortcutGroup[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word !== '')
  if (words.length === 0) return [...groups]

  const matches = (shortcut: Shortcut) => {
    const text = `${shortcut.action} ${shortcut.chords.flat().join(' ')}`.toLowerCase()
    return words.every((word) => text.includes(word))
  }
  return groups
    .map((group) => ({ title: group.title, items: group.items.filter(matches) }))
    .filter((group) => group.items.length > 0)
}
