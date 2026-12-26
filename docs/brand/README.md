# The logo

The logo is the "creation" version of the Linked S mark: one block, a connection that draws an
S, a new block still being made, and the amber dot. Sruja means creation. The dot is a review
question, which is what the app raises about what is drawn.

These are concept files, made to be built in. They are not a designer's final artwork. Their names
are stable, so a refined version takes the place of the file it replaces and nothing else changes.

## The files

| File | What it is | Where it is used |
| --- | --- | --- |
| `sruja-logo.svg` | The mark and the wordmark, for light backgrounds | The top of the README |
| `sruja-logo-dark.svg` | The mark and the wordmark, for dark backgrounds | The top of the README, when the reader's theme is dark |
| `sruja-mark.svg` | The mark alone, for light backgrounds | Where the wordmark would not fit |
| `sruja-mark-dark.svg` | The mark alone, for dark backgrounds | The same, on a dark surface |
| `sruja-mark-mono.svg` | The mark in one colour, which follows the colour of the text around it (`currentColor`). It has no dot | Where one colour is all there is |

The icon of a browser's tab and the icon a phone shows are not in this folder, because a browser
fetches them as they are: they are `public/favicon.svg`, and `public/favicon-16.svg` for 16 pixels,
where the curve of the mark cannot be made out. `npm run icons` writes the other two icon files
from them. [The decisions](../decisions.md#the-name) say why they are drawn the way they are.

## Colours

| | Light backgrounds | Dark backgrounds |
| --- | --- | --- |
| Indigo: the blocks and the connection | `#4F46E5` | `#818CF8` |
| Amber: the dot | `#F59E0B` | `#F59E0B` |
| Ink: the wordmark | `#14142B` | `#F4F4F8` |

The indigo of the logo is not the accent of the app's interface, which is a near indigo of its
own. Whether the two are brought together is a decision about the design system, and has not been
made.

## Clear space

Keep one block's width clear around the mark, on every side. In the files a block is 20 units on
a grid of 64, so the clear space is a little under a third of the mark's width.

## The wordmark

The wordmark is Space Grotesk Bold, turned into outlines, so no font is loaded and it reads the
same everywhere. Space Grotesk is by Florian Karsten and is under the
[SIL Open Font License 1.1](https://openfontlicense.org/), which allows this.

## Social preview

`public/og-image.png` is rendered by `renderOgImage()` in `scripts/icons.ts` and rewritten by
`npm run icons`. It combines `sruja-logo-dark.svg`, `og-canvas.png`, and the tagline and the
`sruja.ai` pill, set in `fonts/SpaceGrotesk-Bold-subset.ttf`, a subset of Space Grotesk Bold
under the SIL OFL 1.1 (`fonts/OFL-SpaceGrotesk.txt`), which allows the subsetting.

`review-tab.png` is a screenshot of the app at 1440×900, and `og-canvas.png` (1200×653) its crop:
the canvas and the review, under the app's top bar and over its status bar, with the canvas zoom
controls hidden so no control is cut by the crop's edge. Both are rewritten together by
`node scripts/capture-brand-shots.mjs` after `npm run build`.

The subset holds only the letters the two set lines use, so the render reads no system font and a
missing letter would draw as nothing. If a line changes, cut the subset again over its new text
(fonttools, from a Space Grotesk Bold download):

    pyftsubset SpaceGrotesk-Bold.ttf --text="Draw your system. Spot the risks. Review changes together. sruja.ai" \
      --output-file=docs/brand/fonts/SpaceGrotesk-Bold-subset.ttf

## Not decided here

- Whether the mark resembles an existing trademark is for the owner to say.
- The final artwork is for a designer: the weight of the line, the shape of the S, and the drawing
  for 16 pixels.
