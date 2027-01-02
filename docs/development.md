# Developer notes

## How the code is arranged

```
src/
  model/     The diagram as plain JSON: its types, defaults, schema, validation, and the operations that change a diagram.
  rules/     The rule engine: what a rule and a finding are, and how a condition is evaluated. No rule lives here.
  packs/     Everything that can differ between domains.
    core/             The built-in pack: the common blocks of a system, the software system, the group, the note, their properties, and its thirty-nine rules, one file each.
    aws/              The AWS pack: sixteen services, each named as Amazon's documentation names it, with the page beside it, and a sample diagram.
    azure/            The Azure pack: sixteen services, each named as Microsoft's documentation names it, with the page beside it, and a sample diagram.
    healthcareIndia/  The healthcare pack, and its tests.
    gcpDataLake/      The GCP data lake pack: its blocks, starter, suggestions, rules and sample diagram.
    componentDesign/ The Component design pack: its blocks, layers, suggestions, six questions and sample diagram.
  state/     The diagram store (model, questions, undo history), the UI store (selection, tab, messages) and the diagrams kept in the browser.
  canvas/    React Flow: the surface, the block, the connection, the menu, and the translation to and from the model.
  panels/    The blocks panel, the properties and questions panel, the toolbar, messages.
  io/        Saving to the browser, download, upload, the example diagram, start-up and recovery; sealing a diagram for a link.
  styles/    The tokens, the style sheets, and the tests that hold the sheets to the tokens.
examples/   Real systems drawn with the app, each as the file it keeps. A test opens every one.
server/     The share service: one Cloud Run service in front of one private bucket. Its own README says how it is run and put out.
```

- The store holds the model, and the canvas is a view of it. Flow nodes and connections are derived
  from the model on every change.
- The look comes from one file, `src/styles/tokens.css`: every colour, space, weight and size in a
  style sheet is a token from it, and a test finds one written by hand.
  [docs/design-system.md](design-system.md) says what goes where.
- Every lasting change goes through one `commit`, which keeps the previous model for undo and asks
  the rules again. So the questions are always about what is on screen.
- A drag or a resize is one undo step. It is recorded when the gesture ends, and not at all if
  nothing moved.
- What is on screen but not in the diagram (the selection, the open tab, the theme, messages) lives
  in a second store. It is never saved in the file and never in the history.
- `model/`, `rules/` and `packs/` import nothing from React. They are plain TypeScript and pure
  functions, tested in Vitest, and ready for an export format or an assistant later.

## Packages

Every package is here for one reason:

| Package | Why |
| --- | --- |
| `react`, `react-dom` | The interface. |
| `@xyflow/react` (React Flow) | The canvas: pan, zoom, dragging, selection. Used as it is, not forked. |
| `zustand` | The model as one plain object in a store, which makes undo a matter of keeping earlier copies. |
| `ajv` | Checks an opened file against the schema built from the packs. Fetched only when a file is opened. |
| `elkjs` | Lays a drawing out when the person asks for it ("Tidy diagram", spec 09). Chosen over dagre because it lays out blocks inside groups, gives each line a route and a place for its words, and crosses 39% fewer lines on the twenty examples; 467 KB gzipped, fetched the first time Tidy is used and never with the first page. |
| `lucide-react` | One set of icons (ISC licence) for the toolbar, the blocks and the questions. |
| `vite`, `vitest`, `@vitejs/plugin-react` | Build, tests and hot reload. |
| `fast-check` | Generates diagram imports in Vitest and shrinks a failing case to a small example. Test only. |
| `typescript` | The native compiler, 7.0.2. |
| `oxlint` | Linting. [Tooling](decisions.md#tooling) says why. |
| `@resvg/resvg-js` | Renders the icons from the drawings (dev dependency of the root app, none of it is in the browser bundle) and rasterises public diagram cards in the share service worker (pinned runtime dependency of `server/`, version `2.6.2`). |
| `gifenc` | Encodes the opt-in animated Slack preview from raster frames in the share service. The browser viewer uses SVG. |
| `server/fonts/NotoSans-Regular.ttf` | Committed font for public diagram cards (Latin, Greek, Cyrillic). From `notofonts/noto-fonts` at commit `ffebf8c1ee449e544955a7e813c54f9b73848eac` (`hinted/ttf/NotoSans/NotoSans-Regular.ttf`, sha256 `b85c38ecea8a7cfb39c24e395a4007474fa5a4fc864f6ee33309eb4948d232d5`), SIL Open Font License 1.1 (`server/fonts/OFL.txt`, sha256 `0dab92d0544f7b233403f14b84a663bdbfa746982eda629e7f4f9ffe1b036feb`). By the owner's 2 January decision, cards are English-only for now and characters outside this font are omitted rather than shown as empty boxes. |
| Bun | Installs dependencies in the root and `server/` and runs the [local development commands](../CONTRIBUTING.md#set-up). |
