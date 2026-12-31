# The design system

How the interface is made to look the way it does, and how to add to it without the look drifting.
The short version: the look lives in one file, [`src/styles/tokens.css`](../src/styles/tokens.css),
and the style sheets take every colour, space, weight and size from it. A test holds them to that.

## The rules

1. **A step, not a number.** A length in a style sheet is the name of a token: `var(--space-8)`,
   not `8px`. If no step fits, the value is wrong, or it is the sum of things that each have a step.
2. **One part, one size.** A button is as tall as every other button of its sort. An icon in that
   button is the size of every icon in that sort of button.
3. **What is measured stays a number.** A block on the canvas is measured in the model before it is
   drawn, so the lengths of the drawing stay written out. A test holds the two together
   ([`canvasType.test.ts`](../src/styles/canvasType.test.ts)).
4. **A reason is written down.** A length that must stay a number is listed in
   [`system.test.ts`](../src/styles/system.test.ts) next to its reason.

## Space, and the size of anything small

Steps of two pixels up to 20, then of four. A step is named by its size.

| Tokens | Values |
| --- | --- |
| `--space-2` to `--space-20` | 2, 4, 6, 8, 10, 12, 14, 16, 18, 20 |
| `--space-24` to `--space-48` | 24, 28, 32, 36, 40, 44, 48 |

The same steps give the size of a small thing: an icon's tile, a badge, a divider.

An odd number of pixels is not a step. It goes to the even one that is a multiple of four (5 to 4,
7 to 8, 9 to 8, 11 to 12), or it is written as what it is made of:

```css
/* In step with the number of a step, which is 20 wide, and the 6 after it. */
margin-left: calc(var(--space-20) + var(--space-6));
/* Out past the edge of a panel, to line up with what is beside it. */
margin: 0 calc(var(--space-10) * -1) var(--space-12);
```

One pixel is a nudge: an icon set a little to sit level with the words beside it, or a hairline.

## Type

The font is the computer's own (`--font-sans`), in seven sizes: `--text-xs` (11) to `--text-3xl` (21).
On the canvas the sizes are measured in the model and are the same in every theme.

| Weight | For |
| --- | --- |
| `--weight-regular` | Sentences. |
| `--weight-medium` | What is read second: the summary under a name, what a question is about, an item in a menu. |
| `--weight-semibold` | Names, controls, tabs, and the title of a part. |
| `--weight-bold` | The wordmark, the title of a popover or a dialog, and a heading in capitals. |

Nothing is asked for between two weights. A font without the one asked for draws the nearest it
has, so a weight between two is one weight on one computer and another somewhere else.

| Line spacing | For |
| --- | --- |
| `--leading-none` | A badge or a key: no more room than what is in it. |
| `--leading-tight` | A title, a question, or a name that may wrap. |
| `--leading-body` | Everything else. It is the body's own, so a rule needs it only to be exact. |

## Controls

| Height | For |
| --- | --- |
| `--control-s` (24) | An icon alone, in a card or a message. |
| `--control-m` (28) | In a row or a menu: a tab, a chip, an option of a segmented control, a row of the block's menu, a name written in place. |
| `--control-l` (32) | A button, a field, a search, an icon button on the bar or on the canvas. |

A button with words in it is `--control-l` tall and has 14 on each side of its words (12 on a
compact one). An icon button of `--control-l` holds a 16-pixel icon, and one of `--control-s` a
14-pixel icon.

Where a finger is the pointer (`@media (pointer: coarse)` in `tokens.css`), all three are 44, since
a target smaller than that is hard to hit. The few things that are no height of a control are made
44 in the sheet that draws them, in a block for the pointer at its end. Such a block asks about the
pointer and about no width, so a laptop with a mouse is as it was. What is drawn on the canvas is
drawn at its zoom, so there a target is 44 on the screen divided by it: the canvas tells the sheets
its zoom as `--zoom`.

## Icons

One set, [Lucide](https://lucide.dev). Four sizes, and where each is drawn:

| Size | Where |
| --- | --- |
| 12 | Beside the small words of a hint, or in the status bar. |
| 14 | In a compact control, or beside the usual words. |
| 16 | In the usual button, or in a row of a menu. |
| 18 | On show, in the picture of an empty state. |

The marks drawn on a block on the canvas are 10, and are part of the drawing.

## What lies over what

Each sort of thing has a layer of its own, counted in tens so that one can be put between two
others. A part that makes a layer of its own, as a dialog does, counts from 0 inside it.

| Token | What |
| --- | --- |
| `--z-floating-panel` (10) | The review panel when it floats over the canvas on a narrow window. |
| `--z-present` (20) | The presentation. |
| `--z-tooltip` (30) | The explanation of an icon button, and the list of a badge's questions on the canvas. |
| `--z-popover` (40) | A popover from the bar, and the menu of a block. |
| `--z-quick-add` (50) | The box that adds a block. |
| `--z-toast` (60) | A message. |
| `--z-dialog` (70) | A sheet that asks something. |
| `--z-drop-hint` (80) | The hint shown while a file is dragged over the window. |

## The width of the window

Five widths, each asked about in the same way, as the width the window is below.

| Rule | What changes below it |
| --- | --- |
| `@media (width < 1180px)` | The wordmark leaves the bar, and so does the preview message in the status bar. |
| `@media (width < 980px)` | The panels are slimmer (`--palette-w`, `--panel-w`), the tabs have less around each, and the bar's actions go on to a second row, where they stand at the right. |
| `@media (width < 900px)` | There is no room for two panels: the blocks panel becomes a rail of icons, and the review panel floats over the canvas. |
| `@media (width < 720px)` | The status bar leaves out the packs, the presenting bar its keys, and the export sheet is one column. |
| `@media (width < 600px)` | A phone. Each sheet of the bar is the window less a margin at each side; the review is the window wide; and while the diagram is only looked at, the name of it is cut short to share a row with four buttons. |

A rule about the width cannot read a token, so the widths are written out where they are used. The
test holds them to these five. The canvas has one of its own, for its own width rather than the
window's: below 560 the small map is hidden. The app asks about one more, in its code and not in the
sheets: below 1100 a panel nobody has decided about is put away and the canvas
shows a button for the blocks panel, and at 1440 wide and narrower the
blocks panel is a rail of icons while the review panel is open, unless the person asks for the names
(`src/state/layout.ts`).

The status line asks about no width of its own. Where it is too short for its two sides, the second
goes on to another row and stands at the right there, and a side too long for a row wraps what it
holds. Where it fits on one row, it is as it was.

## Colour, shape, depth and motion

- **Colour** is named by what it does: ink to write with, a surface to write on, a line, the accent,
  how serious a question is, the colour of each thing a group can stand for. The two lightest inks
  are for lines, icons and controls that cannot be used, never for words.
- **Shape**: `--radius-xs` for a key or a small icon button, `--radius-s` for a control,
  `--radius-m` for a card, a menu or the strip of tabs, `--radius-l` for a popover, a sheet, the box
  that adds a block and the bar of a presentation, `--radius-pill` for a chip.
- **Depth**: `--shadow-s` for what sits on a surface (a button, the tab that is on, a block),
  `--shadow-m` for what stands a little proud of it (the small map, the key, the play button, a
  block under the pointer), `--shadow-l` for what floats over everything (a popover, a menu, a
  message, a sheet, the bar of a presentation).
- **Motion**: `--dur-fast` (110 ms) for a hover or a press, `--dur` (180 ms) for something that
  arrives or changes place, both with `--ease`. A sheet that animates also has a rule for
  `prefers-reduced-motion`.

## Themes

Three: the computer's own, dark, and projector for a bright room. Each sets every colour, and the
shadows, which are made of colours. The projector also draws a connection a little heavier, with a
longer dash, so that it can be followed from the back of a room. Space, type and shape are the same
in all three.

## Checking a change

`npm run check` holds the system: `system.test.ts` finds a colour, a weight, a line spacing, a
space or a layer written by hand, a width asked about in another way, and an icon of another size.
`tokens.test.ts` holds the themes together and keeps what carries words readable.

The tests do not see the page. A change to the look is checked by looking, before and after, at a
desktop window and a narrow one, in each theme, while presenting, and in an exported picture.
