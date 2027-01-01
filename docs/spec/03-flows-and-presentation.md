# Flows and presentation

> Sections referred to by name are listed per file in `README.md`.

## Flows and presentation mode

**Scope note:** this is Phase 3 in the Delivery plan. Build it after the core canvas, rules and undo work; it does not belong in Phase 1. In the One-week execution order its first three stories, 3.1 to 3.3, come before Phase 2.

A flow turns the diagram into a guided story, so the architecture can be explained to non-technical audiences without building the system. The author defines a scenario such as "patient books an appointment", picks the steps, and adds a plain-language caption to each. In presentation mode the audience watches the request travel along the arrows while the relevant blocks light up.

### Why it matters

- Slides are static, and sequence diagrams are hard for non-technical stakeholders to read. A person doing things, step by step, is easy to follow.
- The same diagram serves two audiences: engineers use the review panel, and business and product people use the flows.
- It also supports the review questions. A failure variant of a flow can show what happens when a step breaks, in the same player.

### Concepts

- **Flow:** a named scenario with an ordered list of steps. A diagram can hold many flows, like pages in a design tool.
- **Step:** one beat of the story. It has a caption and highlights nodes or edges. A step can also carry an optional actor label, such as "Patient" or "Billing system".
- **Variant:** a flow copied from another with changes, typically a failure case. A step in a variant can mark a node as failed so it shows in red.

### Product briefs

[Watch the 51.6-second SVG](../examples/share-brief.svg) or [open its editable diagram](../examples/share-brief.json) in Sruja. The file contains the four blocks and three connections used by **Share a diagram** in [Sruja’s system](../../architecture/system.json). It keeps that flow beside the finished brief. The SVG is the unmodified **Auto**, **2×** download.

1. In **Flows**, select **Who can open a forwarded diagram?** Choose scene 2 to see which implementation scenes address the storage requirement. Scene 4 follows the encrypted upload. Scene 5 follows the write to storage.
2. Select scene 1, choose **Preview from 1**, and press Space. Use the arrow keys to step, then Escape to return. **Animated SVG** shows the export loop. Pick **Light**, **Dark** or **Auto**, then download.
3. To make your own version, choose **Create product brief**. Start from **Share a diagram** or the current diagram. Prompts cover Problem, Requirement, User action, Implementation, Decision, Trade-off and Outcome. Turn them off to start with only the copied steps or one blank scene.
4. For this example, keep upload and storage separate. Change the last copied step to Decision and remove the empty Decision. Choose **Pick on canvas** to focus the browser, or use the focus list with a keyboard. Use **Text only** for the forwarding warning. Link both implementation scenes from the requirement. The author supplies the claims. A highlight does not establish that the implementation protects the data.

#### File and editing behavior

A brief is a standalone flow with `brief: true` in the same diagram file. Each step has a `scene` object. Its `purpose` is one of the seven prompts, independent of the animation `type`. An empty `heading` uses the purpose. The words stay in `caption`, and focus uses the diagram's `nodes` or `edge` IDs. Copying a flow expands its inherited and parallel steps into editable scenes. A target in another diagram needs a local replacement.

A requirement's `implementations` array names steps in that brief by ID. Reordering leaves links intact and duplication remaps them. Choose **Open requirement** to leave a question unresolved. Removing an implementation or changing its purpose prompts the author to reconnect it. Deleting a diagram target sets `missingFocus` and preserves the prose. Choose a new target or explicitly clear focus. Renaming a block updates its displayed name and leaves the caption alone. Each change uses diagram undo and redo.

#### Timing and accessibility

Automatic timing allows one second for orientation plus 2.5 words per second, with a four-second minimum. Enter seconds to set `durationMs` from 2,000 through 60,000, or clear the field to restore automatic timing. The live camera moves within this time. Playback starts paused. The export repeats the complete sequence and refuses a brief longer than 60 seconds. Ordinary scenarios retain their existing timing and export limits.

The SVG shows the focused blocks using their live names and relative positions. A pair keeps its dominant axis, with a dot following the direction of travel. Long captions expand the common frame. Split a long scene if its words become hard to read. No script, remote font, block notes or evidence is needed.

Reduced motion keeps the live controls available and shows the closing scene in the export preview. The file includes the animation and a reduced-motion rule. Some image hosts ignore that preference or suppress animation. Include the **Plain-text outline** beside an embedded image so readers can follow every scene and its targets at their own pace.

### Data model additions

Flows live next to the model and the layout, and refer to nodes, edges, groups and layers by id, following Naming and model conventions.

```json
{
  "flows": [
    {
      "id": "book-appointment",
      "name": "Patient books an appointment",
      "steps": [
        {
          "id": "s1",
          "caption": "The patient opens the app and picks a slot.",
          "actor": "Patient",
          "highlightNodes": ["web"],
          "highlightEdges": [],
          "failedNodes": []
        },
        {
          "id": "s2",
          "caption": "The request goes to the booking service.",
          "highlightNodes": ["web", "booking"],
          "highlightEdges": ["e1"],
          "failedNodes": []
        }
      ]
    }
  ]
}
```

If a step refers to a node or edge that was deleted, skip the missing id and show a small warning in the editor. Never fail to load the file.

### Authoring

- A flows panel lists flows and lets the user add, rename, duplicate and delete them.
- In record mode, the user clicks nodes and edges on the canvas, and each click adds a step with the clicked item highlighted. The user then types a caption.
- Steps can be reordered by dragging, and edited inline.
- Duplicate as variant copies a flow so a failure case can be built quickly.

### Presentation mode

- A present button opens a clean fullscreen view with the canvas, the flow caption at the bottom, and minimal controls.
- Next and back by button, arrow keys, or click. Escape exits. Optional auto-play with a speed setting.
- Highlighted nodes are emphasised and the rest are dimmed. Highlighted edges show an animated dot moving from source to target.
- A flow picker lets the presenter jump between flows, like pages.
- The presenter can pause on any step and keep talking. Edits are disabled while presenting.
- Respect the reduced motion setting by replacing animation with a simple highlight.

### Technical approach

- Build a small custom player inside the existing React Flow canvas. Do not adopt a slide framework: reveal.js, Slidev and Marp are all MIT licensed, but they are built for slides authored as text, and here the content is the diagram itself.
- Drive highlighting through node and edge data or classes, so the player only changes which ids are active.
- Animate edges with the same animated edge used on the canvas, restricted to the active edges.
- Keep the player state, which is the current flow and the current step index, in a small separate store. It must not enter the undo history.
- Keep flow logic free of React imports, so it can be tested and reused for exports later.

### Optional later additions

- Title and summary slides around the flows, possibly using reveal.js, if people ask for conventional slides.
- Export a flow as an animated GIF or a short video, and as a standalone HTML file that plays without the app.
- Step notes visible only to the presenter.
- Linking a flow step to a review finding, so a failure variant also shows the question it raises.

### Build order

1. Add the flow types and the `flows` array to the model and schema, with validation.
2. Add the flows panel with create, rename, duplicate and delete.
3. Add record mode and the step editor.
4. Build presentation mode with next, back, keyboard control and dimming.
5. Add the animated edge dot and the reduced motion fallback.
6. Add variants with failed node styling.
7. Add tests for step navigation, missing ids, and round-tripping flows through JSON download and upload.

### Acceptance criteria

- A user can create a flow of five steps in under two minutes, without typing anything except captions.
- Presenting plays the flow with next and back, keyboard controls and a visible animated path.
- Flows survive reload and a JSON download and upload round trip.
- Deleting a node that a flow uses does not break the flow or the file.
- A failure variant shows failed nodes in red with its own captions.
- Presentation mode works fullscreen and respects the reduced motion setting.

### Across diagrams

A step can go into the diagram a block it lights opens, and the next step is back in this diagram. See `07-linked-diagrams.md`, Presentation across diagrams. Note that the step shape built in `src/model/types.ts` (`edge`, `nodes`, `failedNodes`, `parallel`) is the real one; the highlight fields in the example above are older.

### Open questions

- Should ordinary scenarios support the same custom timing as product briefs?
- Do presenters need branching, such as a step that offers two possible next steps, or is a straight line enough for v1?
- Should the player work from a shareable link that opens straight into present mode?
