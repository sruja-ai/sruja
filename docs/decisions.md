# Choices made where the brief was silent

The brief asked for the simplest option, recorded here.

### The name

- **The product is called Sruja.** It was called Architecture Review Companion until it was made
  open source. The name goes wherever the product is named: the package (`sruja`), the page title,
  the top bar, the author of each pack, and the keys the browser keeps things under (`sruja`, with
  `:previous`, `:unreadable`, `:undo` and `:tips` beside it). The one place the earlier name stays is the
  key an earlier release kept under, which is read once to bring what it held across: see
  [Saving](#saving).
- **The mark is a block, a connection that draws an S, and a block still being made, on an indigo
  tile, with an amber dot.** Sruja means creation, and the dot is a review question. It says the
  name and what the app draws at once. `public/favicon.svg` is the drawing: the icon of the
  browser's tab, the icon a phone shows and the mark in the top bar are all that file or made from
  it by `npm run icons` (`scripts/write-icons.mjs`). The curve cannot be made out at 16 pixels, so
  the image of that size comes from a drawing of its own, `public/favicon-16.svg`. Both are rendered
  by `@resvg/resvg-js`, a development dependency: the first mark was four plain blocks, drawn by
  the script itself, and this one has a curve and circles. A phone rounds the corners of an icon
  itself and shows black under anything transparent, so its icon is rendered with the tile as the
  whole square. A test holds the files kept in `public/` to the two drawings.

### Scope

- **Core first, then packs, in one run.** The core was built and checked against its acceptance
  criteria, then the packs phase was added. The brief calls packs "phase two" and its stop rule names
  only the core criteria, so which to build was asked and not answered. This is the builder's call.
  The core was shaped as a pack from the start, so nothing was rebuilt for phase two.
- **The expanded specification in `docs/spec/` is being built in its one-week order, without the
  design review it asks for first.** The request was to build as much as possible, so the order,
  where each story stops, and every choice below were the builder's call.
- **What brings people in: animated scenarios, reached through a one-click sample.** On 5 December
  the owner listed the planned directions and asked which would bring in the most users. The call:
  the scenarios, because they are the one thing someone who has not heard of the tool will watch,
  share and click, and the sample is what makes a first visit end in a story that played. The other
  directions then either turn that interest into use (a gentle first run, questions that can be
  trusted), fit more people (AWS and Azure palettes), or keep a team using it (a check that runs in
  CI, diagram changes shown in pull requests). So flows and presentation come next after the GCP
  pack, and the sample with them. `docs/spec/06-animation-and-scenarios.md`, which extends file 03,
  was added to the specification the same day. Both are built, and the fixes the owner asked for
  after testing across the four personas are recorded in the plan under Task C.

### Model and file

- **The core rules live in `src/packs/core/rules/`, not in `src/rules/`** as the brief's
  suggested layout has it. The brief also asks for the core to be a pack in the same format as any
  other, and a pack's rules belong with the pack. `src/rules/` holds the engine.
- **Every finding carries `packId` from the start.** The packs section adds it later. Adding it now
  means no migration.
- **`props` is open.** A property a pack defines is checked against its type. Any other key is kept
  as it is. Switching a pack off leaves its values on the blocks, and a file must never stop loading
  because of them.
- **Optional fields are filled in when a diagram is read.** A block with no saved position gets one
  beside the others, and a missing `dismissed` list becomes `[]`.
- **A diagram has a name, kept in the browser beside its model and not in the file.** A file is
  named after its diagram (`orders-system.json`), and one opened from a file takes the file's name.
- **A connection's `label` and `line` are the app's, not a pack's**, so they sit beside `props`, as a
  block's `locked` does. The usual line and no label are left out of the file.
- **What a connection does is one property, `interaction`, with `protocol` beside it.** It `calls`
  and waits for an answer, `sends` a message or an event, `takes` them, `reads`, `writes`, or
  `read-write`. Whether the caller waits used to be the only thing a connection could say. It is
  still written beside `interaction`, as `call`, for a version that reads only that; a file that has
  only it opens as `sends` where it said `async`, and as `call` where it said `sync`. Neither new
  property is in the pack's defaults, so a file from before still equals the defaults, and nothing
  shows on it that was not stored. `protocol` is HTTP, gRPC, WebSocket, SQL, file or something else,
  which is said in the label.
- **An undecided interaction is explicit (19 December).** Selecting `unspecified` omits `call`
  and skips checks that require a synchronous call. The canvas, SVG and Mermaid use a dotted
  line so a custom label can still describe the data being exchanged. Choosing a concrete
  interaction restores `call`. Older diagrams that omit both properties still default to a
  synchronous call.
- **A connection can `stream`, and can say that a person `uses` something.** Both came from drawing
  real systems. `stream` is sound, picture, telemetry or tokens: a flow that goes on while the
  connection is open. Nothing waits for it to finish, so it is drawn dashed with the lines that do
  not wait, and it is not asked about hanging: it is asked about stalling (see Rules). `uses` is what
  a person does with an app on their own device. It is drawn solid, since a dashed line to a person's own app would read as messages, and
  it does not say they call it: the line used to read "User 1 calls Load balancer 1 and waits".
- **A connection can say that the one `depends` on the other, or `implements` it.** Both came with
  the design of the Component design pack, as the words a line needs for the inside of one program.
  They are offered on every connection in any diagram, as `stream` and `uses` are, because a pack
  cannot add to a field of the core pack's. Nothing travels along such a line, so it does not wait,
  it is drawn dashed, it is asked nothing about hanging, and how it is carried is not said of it. The
  inspector offers it what it does and its words, and no timeout, no retries, no breaker, nothing
  about being safe to repeat, and no protocol. A line between two blocks of that pack is inside one
  process whatever it says; these two say it where the blocks are any others.
- **A connection can be said to be safe to repeat, as `idempotent`.** It is left out until someone
  says so, as `interaction` is: a file from before still equals the defaults. One question reads it,
  about a retried connection.
- **UDP is a way a connection is carried.** It is how sound and video travel, and seven of the
  twenty drawings had no word for a flow of them.
- **A note is a block of type `note` whose `name` is its text**, over as many lines as it takes. It
  has no other property. A connection drawn to one in a file is kept and shown; the app never draws
  one.
- **A pack's `requires` and the version in a diagram's `packs` list are recorded, not enforced.**
  Core is the only pack another depends on, and it is always on. A diagram runs with the version
  installed in the app.
- **The kind an outline is guessed from is decided by the word its name ends on.** "Describe your
  system" reads names, not sentences, and the word a name ends on is the thing the name names: a
  name that ends in service, API, worker, server, backend or handler is drawn as one of ours,
  whatever else the name says — "Payments service" is ours though it takes payment, "Email worker"
  ours though it sends email. Before, one keyword anywhere in the name won, and it won in the order
  of a fixed list, so "Payments service" came out an outside system and "API gateway" a balancer.
  A name is only outside when a word says someone else runs it — provider, vendor, partner,
  third party, external — or names a vendor: Stripe, Twilio, SendGrid, Mailgun, PayPal, Adyen. The
  bare words payment, email and post are not the outside: they are what our things carry. The core
  kinds that no word named before are heard now: a gateway (`apiGateway`, and "gateway" is no longer
  a balancer), a search index (Elasticsearch, OpenSearch, Solr, Algolia), a CDN (CloudFront, Akamai,
  Fastly), a log of events (Kinesis, event store), the one that says who a caller is (Auth0, Okta,
  Cognito, Keycloak, IdP, SSO), and more of the stores by name (MongoDB, Cassandra, Spanner,
  BigQuery, Snowflake). **Kafka stays a queue**: in these drawings it is the bus of the system, it
  has been asked about as a queue since the first outline, and a log of events keeps the words that
  say log. A worker whose name also says when it runs — "Nightly worker" — is a job. The ids of an
  outline come from the same table the palette reads, so a kind that extends another borrows its
  prefix (a gateway is a service to the ids, a search index a store) and an app of the outline is
  `app1`, where the outline used to keep a short list of its own and numbered it `client1`.

### Undo and redo

- **Redo is Ctrl/Cmd+Shift+Z, as the brief says, and also Ctrl/Cmd+Y.**
- **A change that leaves the diagram as it was is not an undo step.** Setting a property to the
  value it already had does nothing.
- **Switching a pack, and opening a file or the example, are undo steps** like any other change.
- **Undo while typing finishes the edit first**, so undo always takes back the last change to the
  diagram.
- **Enter saves what is being typed and Escape puts it back.** Neither leaves the field. Typing a
  value is one undo step, not one per character.
- **The last 40 undo steps are kept with the tab**, in the browser's session storage, one list for
  the open diagram. A reload used to empty them; now only opening another diagram, or starting a
  new one, starts a new history. Closing the tab clears them. The way back to a diagram reached
  through a block is kept another way, with what the browser saves and for every tab: see [Another
  diagram](#another-diagram).

### Saving

- **One storage key, `sruja`, holds every diagram**:
  `{ version: 2, open, trail, prefs, diagrams: [{ id, name, model, viewport, savedAt }] }`. The diagram
  alone is what gets downloaded. Its view rides along, so a reload restores exactly what was on
  screen, and so does the way back to it when a block led there (see [Another
  diagram](#another-diagram)). A save from before this, `{ model, viewport, prefs }`, opens as one
  diagram called "Untitled diagram".
- **What an earlier release kept is brought across when this one first starts.** Before the app
  was called Sruja it kept everything under `architecture-review-companion`, with the same two keys
  beside it. Each is moved to its new name once, and only where nothing is kept under the new name,
  so nothing saved by this release is ever written over. One that cannot be written stays where it
  is, to be brought across the next time. The steps kept with a tab are not: they belong to a tab,
  and a tab does not outlive a release.
- **It is saved 400 ms after a change**, and again when the page is closed.
- **Nothing is saved before a diagram is open**, so a start that goes wrong cannot write an empty
  diagram over what was saved.
- **A browser that gives a page no storage stops nothing.** One set to block what sites keep, as
  Chrome and Firefox can be, throws at the reading of `localStorage` itself, and of `sessionStorage`,
  before any method of either is reached. Both are read in one place that expects this, and where
  there is none a storage that reads as empty and takes nothing stands in: the app starts fresh, the
  light says "Not saved", and the message offers the diagram as a file. Until 12 December every
  function that saves read the browser's storage for itself, before anything could catch it, and in
  such a browser the app stayed on "Restoring your diagram…" for good.
- **The last save that held any blocks is kept one step back**, under `sruja:previous`. When
  everything saved is empty, start-up offers to open it. A saved diagram that does not hold together
  is set aside under `sruja:unreadable`, with a message, and never wiped.
- **Text that cannot be read is kept, not erased**, under the same `:unreadable` key. The app
  starts fresh and says so.

### Phones, touch and Safari

- **Under 600 wide a diagram is only looked at, until the person asks to draw in it, since 14 December.**
  A finger on a canvas is nearly always meant to move the view, and every drag on a block moved the
  block. So the canvas starts in a view-friendly mode: the view pans and zooms, a block can still be
  picked to read its properties, the review and the scenarios are where they always were, and nothing
  can be dragged, resized, joined, renamed, pasted or deleted. The bar keeps to the few things a small screen
  can name, and the More sheet says the rest in words: **Edit diagram** brings the drawing's tools back,
  **View only** goes back, and **Share** — or **Publish**, where the diagram's team link is this person's
  own — stands beside them. The mode follows the width of the window until it is switched by hand, and is
  kept for the visit alone. A window of a laptop is
  never phone-sized, so nothing changes there. The width is 600 rather than "about 600": a step of the
  widths the sheets already ask about, and a test holds it to that.
- **Where a finger is the pointer, every control is 44 on a side.** The three heights of a control
  are made one in `tokens.css`, under a rule for the pointer, so every button, tab, field and row
  takes its size from one place. The few things that are no height of a control are made 44 in the
  sheet that draws them. What is drawn on the canvas is drawn at its zoom, so a badge or a dot there
  is given a room of 44 on the screen divided by the zoom, which the canvas tells the sheets as
  `--zoom` as the view moves. On a screen with a mouse nothing of this is asked. The keys of the tools
  are not said in the status line there, since they are no use without a keyboard.
- **The name of a diagram is cut short under 600 while the diagram is only looked at.** Four buttons
  and a name fit on one row if the name gives way, and a bar of one row leaves the canvas 48 more. The
  bar is told by its class that the diagram is only looked at, and does not work it out from the room:
  WebKit does not count the room between two things on a row when it decides whether they fit, and
  kept them together.
- **The shell has one column that is `minmax(0, 1fr)`, and the bar may be narrower than its least width.**
  A column of `auto` is never narrower than the least width of what stands in it. In WebKit, the engine
  of Safari, the bar's least width was its name and its buttons together, though the bar is made to
  wrap, and the whole app stood 461 wide in a window 375 wide, with the right of the canvas cut off and
  nothing to scroll to it. Chromium takes the larger of the two.
- **Under 600, each sheet of the bar is the window less a margin, and the review is the window wide.**
  A sheet hangs from the bar and not from its button there, and is never taller than the window less
  the bar, so its last rows can be reached whether the bar is one row or two. The review, which
  floats over the canvas under 900, covers all of it under 600: at 288 wide a card's words were broken
  four to a line. It is taken out of the third track of the body, for a panel placed in a track that
  is not there is placed by it, and it was one pixel wide.
- **Safari needs 16.4 or newer.** The sheets ask about the width of the window as `width < 900px`,
  which Safari understood from 16.4, and nothing older is promised. What was found in a reading of the
  source for 16.4 and newer, and mended: a share request waited on `AbortSignal.timeout`, which came
  in 17.4, and now waits on a controller of its own; the clipboard was asked for a method it may not
  have, and copying a link or Mermaid text now falls back to a field selected and copied, as a
  keyboard would; a field is 16 pixels tall in its words on a touch screen, since iOS Safari zooms the
  page in on a smaller one and does not zoom out; a control is tapped without the wait for a second
  tap; and a sheet is measured by `100dvh`, since `100vh` in iOS Safari is the window with the
  browser's bars put away.
- **A smoke test runs in WebKit on every push.** It serves what was built, opens it at 1440 by 900 and
  at 375 by 812 with touch, opens an example, and fails if the page goes wrong, if anything stands
  outside the window, if a control is under 44 on the phone, or if the review is not the width of the
  window. It is what found the three faults of WebKit above, none of which Chromium shows. It needs
  `playwright`, a development dependency; see [Tooling](#tooling).

### Exporting

- **A picture is drawn from the model again, not taken from the screen.** So it shows the blocks,
  their icons and summaries, and the connections with their labels and styles, but no selection, no
  question markers and no small map. The lines are the canvas's own, worked out by the same router,
  and the words on them cut the line away under themselves as they do on the canvas. Groups are drawn behind what is inside them, in the colour of
  their kind, with what kind they are written after the name as on the canvas. Layer bands are not drawn.
- **The colours come from the theme's design tokens**, read at the moment of exporting. Light and
  dark use those themes; transparent keeps the theme in use and paints nothing behind.
- **A PNG is the SVG drawn on a canvas**, at 1×, 2× or 3×, and never larger than 8192 pixels a side.
- **In Mermaid, a block keeps its id when Mermaid can read it** and is called `n0`, `n1` and so on
  otherwise. Stores are cylinders, queues are double-edged boxes and outside systems are rounded.
  A group becomes a subgraph, an asynchronous call is a dotted link, and layers are left out, since
  Mermaid has none.
- **The export sheet shows what comes out**: the Mermaid text itself, or the drawing an SVG or a PNG
  is made from, on checks when nothing is painted behind it. Copy says "Copied" beside the button,
  and says so too when the browser will not let the text be copied.
- **A picture can carry its key under it**, on by default, with the choice remembered as a
  preference and not per export. The key has each kind of block with its icon and its colour, the
  two kinds of line and what they mean, the kinds of group, and the mark of another diagram when
  there is one; only what is in the diagram, and no line style, since the styles carry no meaning.
  Its height is counted in the picture's, and the background runs under it too. Until 12 December
  that stopped where the drawing ends, and the key stood on a clear band: its words, drawn for the
  picture's colour, took the colour of whatever the picture was laid on.
- **A picture is never narrower than its key.** What a line means is a sentence, wider with its
  sample than the room a single column of blocks leaves, and the edge of a picture cuts whatever
  runs past it. Where the drawing has not the room, the picture is made as wide as the key's words,
  by a whole number of units, and the drawing stays in the middle. Until 12 December a picture of
  one column ended its sentences early ("Waits for an answer: a call, a read or").
- **A note is drawn in the picture and left out of Mermaid**, as layers are: Mermaid has nothing
  that is not a block or a connection. Any connection drawn to one in a file is left out with it.
- **Every tag of an exported picture is checked to be well formed.** One that is not does not open
  in a viewer, and the other tests look for words in the picture, which does not notice. A doubled
  quote in the key's first line was found on screen, and would have been in every SVG and PNG saved
  with the key.
- **An Animated SVG is drawn from the model again, on one clock shared with the dot on the canvas and
  the embedded Player.** Each step holds for the Player's time — at least 3 s, the caption's reading
  time within the cap — and the presenter's own pace is unchanged. The file keeps the running clock,
  the break and the "again" marks at the edge of a step, which the embedded Player leaves out. Reduced
  motion is honoured where the SVG is inlined on a page, frozen by construction: every animated
  property rests at a value a rule sets back — but under Playwright's emulation the rule was not
  honoured inside an `<img>` in Chrome and WebKit, and a real system setting was not tested, so the
  export sheet shows a still there instead and says so. Inside an `<img>` the Auto look follows the
  viewer's system appearance, not a site's own theme. Ids are prefixed with a hash of the diagram
  and the scenario, so two different files of one diagram on a page do not collide; two copies of one
  file do, their ids being the same. A step that plays in another diagram is shown as words over the
  whole home picture.

### Sharing

- **A link is a share on a service and a key in the link.** The owner's choice, on 12 December, after four ways
  were weighed. The whole diagram in the link was set aside as brittle. A store with sign-in would have needed
  accounts, and a recovery key once a diagram was sealed. GitHub gists would have needed a token from everyone
  who shared. A bucket and a small service need nothing from the person sharing.
- **On 14 December the owner approved accounts and team-only links.** Firebase Auth stays beside Drive's Google
  sign-in. A team link is **not** encrypted: the server keeps the diagram so a signed-in teammate in the maker's own
  Google Workspace (the verified `hd` claim) can open it. Anonymous links stay sealed, with the key only in the link.
  Team links last 90 days by default (30/90/365 on request). Turnstile is asked only of anonymous uploads. The Share
  sheet says which mode is which, and that we can read a team link. See
  [`spec 18`](spec/18-accounts-and-team-sharing.md) and [the security review](security/share-links.md#team-links).
- **On 14 December the owner moved sharing to Google Cloud for the long term.** Accounts, "my links" on every
  device, team-only links, comments and server-side review all need a database and sign-in; Firebase gives those
  on the same platform. The Cloudflare Worker + R2 service was built but **never deployed**, so nothing was
  migrated and no live link was broken. The wire protocol, the browser-side sealing and the `#s=<id>&k=<key>`
  link are unchanged: only the address the app is built with points at Cloud Run now. Phase 2 (accounts and
  team links) is specified in [`spec 18`](spec/18-accounts-and-team-sharing.md).
- **The app is still kept in the browser first.** Nothing is sent until a link is asked for, and the save is the
  browser's own. The service is a way to hand a copy to someone, and not where a diagram is kept.
- **The diagram is sealed in the browser, with a key made for that link.** AES-GCM, through the browser's own
  cryptography. The key is in the link after its `#`, which a browser sends to no server. The service holds sealed
  bytes and cannot read them. It cannot put another diagram under a link, since that takes the key. It can
  withhold one, so a link is a way to share and not a place to keep the only copy.
- **What is shared is what a downloaded file holds**: the open diagram, and every diagram its blocks open, each
  with its name. It opens the way a file opens, as new diagrams beside those kept there. What is opened is a
  copy: a link is not kept up to date with the diagram by itself, and the copy does not change the original. A
  view that can be looked at and not changed is not built.
- **The link is `#s=<name>&k=<key>`**: a name of sixteen characters, which is the share's name on the service,
  and a key of forty-three. Once the diagram is open the link is taken out of the page's address, so the key is
  left in no history, and a reload finds the copy among the kept diagrams. A link that opens nothing stays in the
  address, to be tried again.
- **A word of the share's own lets it be replaced or taken away.** It is never in a link, and the service keeps
  its digest. This browser keeps the name, the key, the word and the day the link stops working, under
  `sruja:shares` and apart from the diagrams. A diagram that is removed takes its entry with it. Its share stays
  where it is until its year runs out.
- **The same link can be brought up to date.** The sheet says when the diagram has changed since the link was
  made or last sent, and offers to send it again under the same key, with a fresh start to the sealing. The share
  is given a new year.
- **The service refuses** more than 512 kB, which a diagram of forty blocks does not come near at 15 kB sealed; a
  share 365 days after it was last made or replaced; a write from a page not named in `ALLOWED_ORIGINS`; more than
  twenty shares a minute from one address; anything unsigned, without the proof of a person where a check is set up; and,
  since 13 December, anything not shaped as the seal the app makes, so that it is a store of sealed diagrams and of
  nothing else. What it gives back is bytes to save, and is never shown as a page. With one half of a check set up
  and not the other, it keeps nothing and says why.
- **Cloudflare's Turnstile is the check that a person asked.** Its site key is a variable of the service and its
  secret key lives in Secret Manager. With neither, the service keeps a share only where every page that may write is on this
  machine, as it is when the service is tried. Until 13 December it kept a share from anywhere with no check, so a
  service put out before its two keys were set was open to scripts. The service is a public API on Cloud Run; the
  check is the one thing between a script and the bucket; a signed-in put stands in its place with the sign-in itself.
- **On 2 January the check became a guest's check.** Every sign-in the service accepts — Google, or a GitHub account
  it has confirmed by address — stands as the proof of person on a sealed put, where before only Google did. This
  replaces the 27 December rule that asked GitHub sign-ins for the check. The app now sends the sign-in with the
  sealed put, so a link made or updated while signed in carries the owner and shows in My links, and taking over a
  link that already has an owner stays refused. Guests keep the check; a limiter outage still lets signed puts
  through.
- **The service is written to be tried without any cloud.** Its whole logic is one function over the part of a
  bucket's interface that it uses. Its tests, and the app's tests that talk to it, run it on a bucket that is a
  map. It was then run in Cloudflare's own runtime on this machine, and later behind a thin Node adapter for
  Cloud Run, with the whole round tried in a browser with Cloudflare's test pair for the check.
- **Found in that trying: the check's options were handed over under names of the app's own.** The script loaded,
  and the sheet said the check could not be, because Cloudflare's `render` was given `site` and `onProof` where it
  looks for `sitekey` and `callback`. No test could see it, since it takes Cloudflare's script. The names are
  Cloudflare's own now, in the one place they are used.
- **Left out on purpose.** Compressing what is sent: a browser without `DecompressionStream` could then never
  open a link, and 15 kB needs no compressing. A list of shares, an account, and sending as the diagram
  changes. A link that opens straight into present mode, which story 3.5 asks for, was left out with them
  until 14 December: it is built now, and [the decisions on examples](#canvas) say how.
- **A team link keeps its versions, and a publish is guarded by the number the browser last saw.** On
  15 December. The link carries its newest version's number, and every publish appends one document under
  it, the newest twenty kept and the oldest taken away in the same transaction. The guard rides in
  `If-Match`, chosen over a timestamp because the browser already knows the number — the link's own
  answers carry it, and nothing second has to be kept in step. A publish that arrives after a newer one is
  refused with `409 { error: 'version' }`, and the sheet offers to reload the latest: two tabs publishing
  at once leave one beaten and told, and nothing quietly lost. A version is read back three ways: the head
  of the link, which is the number, the day and the note alone; the history, which says who published
  what, when, and what changed, and never a diagram body; and one version whole.
- **What changed is said in the browser, at the publish, and the server keeps it as it was sent.**
  `diffDesigns` matches blocks and connections by id, `compareDesigns` runs the two reviews and says which
  questions the change settles and which it adds, and `summarizeChanges` says it in lines. The sheet shows
  the lines before the send, with a note of at most 140 characters above them. The server runs no rules, so
  it stays a store that guards writes and tells channels: a change to a rule never asks for a change to the
  service. One gap is accepted for now: a kept connection rewired to join different blocks is not reported,
  since the id is the connection and only its properties and words are compared — revisit when testers ask.
- **A version expires when its own publish said, and the history answers on the link's expiry.** Each
  version document carries the expiry its publish set, and the TTL — which may run a day late — takes it
  when it comes. The head, the history and one version are refused once the link itself has run out. So the
  TTL need not be exact: while the link stands, nothing readable is taken.
- **A publish is told on every channel that is on, until email brings the two-button distinction.** There
  is one telling and no choice of audience: when email (W.5) is built, telling the watchers and telling the
  channels come apart, and until then a publish says so everywhere at once. Email is deferred with the
  owner's leave. The tell goes out after the reply is answered, in a promise nothing waits for, so a slow
  or dead channel never holds a save; a channel that misses three tells in a row is switched off — the only way
  back is to remove it and add it again — and one that answers is counted as hearing from the start again.
- **A watcher's document keeps no channel yet.** It holds the email, the day they joined and the version
  they last saw — the least a Watching list needs. How a watcher is told waits for W.5, when there is more
  than one way to tell them and a choice worth recording.
- **An opened version is a fresh copy, editable from the start.** The app has no read-only mode; the
  specification's "read only until it is changed" is met by nothing ever being written over: a version
  opens beside what is here, as a new diagram named for its number, and what is done to the copy reaches
  neither the link nor any other copy. The bar says the number, the day and the note, and nothing more of
  the change, because `head` stays small; the summary in full is one press away, in the version list.
- **The two hook messages are worded where the person reads them.** The sheet says "A hook that misses
  three times in a row is switched off." — the specification's own sentence about a hook that misses is its
  prose, not copy to pin, and this repository's wording guard holds the app's words. A host the service
  will not send to is refused with its reason, and the words are chosen at the one call site that knows the
  cause — "That is not a webhooks address Sruja may send to. Use the channel's own incoming webhook URL."
  — so the app's book of reasons is untouched.
- **The trade taken with the version expiries: a publish restarts the link's 90/30/365 days, and its
  earlier versions do not all follow.** Each version keeps the expiry its publish set, so on a long-lived
  link the oldest rows of the history can be tidied by the TTL before the link itself stops. The list stays
  readable to the end — the endpoints refuse on the link's own expiry — but it may thin out from the oldest
  first. Accepted (plan decision c): the other way rewrote up to twenty documents at every publish.
- **Watcher and hook documents carry the expiry their moment's link had.** A publish extends the link's
  life but not the watcher or channel docs already kept — the same accepted trade as the versions — while
  every endpoint refuses on the link's own expiry, so nothing readable outlives the link even while the
  TTL lags a day. Watching again picks up the link's newer expiry; a channel removed and added anew does
  the same. The TTL policy on the `watchers` and `hooks` collection groups joins the one on `versions`.
- **A reviewer is told in Slack by address, in one workspace the owner connected, and only on a press
  (#1078, 27 December).** Over a directory sync or a picker of our own: Slack itself finds the person
  with the address the review already names, so no teammate list is read and no account is matched in
  Sruja. The workspace is bound to the link by an OAuth install whose one-time state the service keeps
  on the link for the owner who asked, and the bot token never leaves the service. The app asks for the
  two scopes a notice needs and for `users:read`, which Slack requires beside `users:read.email` and
  which the service never uses to list people; a test holds it to its three Slack addresses. Chosen
  because the alternative, a channel webhook, tells everyone and so cannot carry a private assignment; the
  channel hooks stay as they were. **The claim is kept before the message is sent**, keyed by workspace,
  link creation, version, recipient and assignment generation: a retry after Slack confirmed, or did not
  confirm, sends nothing again, since telling a person twice is worse than a copy of the link. A refusal
  Slack stated outright, or a rate limit, releases the claim, because nothing was posted. Every press
  rechecks the sender, the link, the review and the reviewer's access in the transaction that read the
  link, so a removed reader or a replaced reviewer is told nothing. A guest, a bot, a deactivated
  account, a user of another team and a display name are refused rather than guessed at. The words are
  chosen where the person reads them, on the review card, and every one says nothing was sent. The same
  delivery rules are meant to serve Teams later. Off until a Slack app exists, and no live installation
  was made while building it: the tests and the browser walk stand a fake in for Slack.

### Files elsewhere

- **The browser stays first.** A diagram is still saved in this browser every 400 ms as you work, with
  no Sruja account and no server change. A file on this computer or on Google Drive is a place to open
  from and save back to, not a live sync store.
- **Files are written only when asked.** Pressing Ctrl/Cmd+S, or choosing Save or Save to…, writes the
  same bundle JSON that Download writes (`bundleText`). Nothing is written to a file behind your back,
  and when the file has changed elsewhere since it was opened here, Save stops and offers to save over
  it rather than overwriting quietly.
- **Each diagram remembers its file apart from its model**, under `sruja:files`, as shares are kept
  under `sruja:shares`. Removing a diagram drops its link; renaming keeps the link without renaming the
  file. Local file handles live in memory only, so after a reload Save says the browser lost its way to
  the file, drops the link, and points to "Save to…".
- **No tokens are kept.** When Google Drive is used, the OAuth access token stays in memory only,
  never in `localStorage`, `sessionStorage`, a URL or a log, and only the `drive.file` scope is asked
  for.
- **Drive's conflict check is a read before the write.** Before saving to Google Drive, Sruja reads the
  file's `version` and stops if it moved. Drive v3 cannot make that check part of the `PATCH`, so a
  write that lands between the read and the `PATCH` is not caught.

### Canvas

- **The row of sample diagrams on an empty canvas is drawn from the first paint.** The empty canvas
  stands centred, so a row that arrives late pushes every button above it up by half its height, and
  a click meant for one lands on the other. The packs load lazily, which stays: their drawings are
  not read until a button is pressed. So the row is built from a small list of the bundled samples'
  names, said beside the loader of `examples.ts` and known before any pack is; the buttons wait,
  taken up, until the packs are in. A test draws the list beside the packs as they really are, so
  the two cannot drift — which they had already: the folder a pack lives in and the pack's own id
  are not the same word for two of the four.
- **One handle per block.** A connection attaches to the side of each block that faces the other, so
  no handle id is stored and a reload is identical.
- **Connection handles use screen pixels for hit testing (19 December).** Hovering or selecting
  a block expands the target to 24 CSS pixels without changing the geometry used for routing.
  The height is capped at 48 canvas units to keep corner badges reachable at low zoom. Touch
  targets remain 44 CSS pixels. During a drag, source handles disappear so the entire destination
  block accepts the drop.
- **Positions snap to whole canvas units.**
- **A block starts at 200 × 64, wider when its name or its summary needs it and never wider than 320,
  and shrinks no further than 140 × 52. Zoom runs from 20 % to 250 %.**
- **A block with open questions shows how many**, coloured by the most severe one, so the gaps are
  visible on the canvas itself.
- **A connection with open questions shows how many too**, in a badge on its line where the router
  finds room beside its words, so that it covers no block, no other line and no other words. Only
  blocks carried a count at first, and the three timeout questions of the order example could not
  be seen without the Review tab. Its badge is pressed as a block's is, below.
- **The badge of a block or a connection lists its questions, and a press opens the review at them,
  since 13 December.** Until then the badge said its count and nothing else, and pressing the one on
  a connection selected the connection, which pressing its line or its words does as well. While
  the pointer rests on a badge, or the keys hold it, its questions stand beside it, the most serious
  first: four are named, each with how serious it is, and the rest are counted. The list is drawn
  over the canvas at the size it is read at, whatever the zoom, and it takes no pointer. A press
  opens the review where it is closed, brings each card it stands for into view and marks it, and in
  a card about several things opens the list and marks the row of that block or connection. The
  block or connection is picked out as a card's question picks it out, and the review stays open.
  The mark goes after five seconds. Tab reaches a badge, Enter and Space press it, Escape puts the
  list away, and by the keys the focus follows to the card. A badge starts no drag of its block,
  and its keys are its own: the block or connection around it does not act on them. Nothing of this
  is kept, and there is no badge and no list while presenting.
- **An empty canvas offers "Load an example"**, a small order-processing system drawn with the packs
  that are on, then the sample diagram of each pack that has one, and starters.
- **Examples open as a new diagram**, unless the one open is empty and was never named, in which case
  the example takes its place and its name.
- **An example can be opened from a link, since 14 December.** `?example=<id>` names one of the examples by
  its id (`orders`, `component-booking`, `gcp-data-lake`), or one of the twenty drawings of the evaluation by
  the name of its file, as `order-saga` is. Those twenty now ship with the app, each fetched the first time a
  link asks for it and never as part of the first page load, and each is called in the app by its file name as
  words: "Order saga". The example opens as any example does, beside the diagrams kept in the browser, so
  nothing of the person's own is written over and nothing is asked. Once it has opened, the link comes out of
  the address, so that a reload does not open another copy; whatever else the address had stays. A link that
  names no example stays where it is and says so, and the start is the usual one.
  The one time opening another diagram loses work is where the browser keeps nothing: the diagram on screen
  lives in memory alone, and another takes its place for good. There a message that stays asks first, with the
  way to open the example all the same. A page reached by a link has just loaded, so it cannot meet work of
  that kind; the asking is for the opening itself, wherever it is set off from.
- **A link can open straight into a talk, since 14 December.** `&present=1` on a link to an example, or on a
  shared link before its `#`, starts the talk of the diagram at its first step. The screen is not asked for: a
  page that has just loaded is never allowed it, since nothing was clicked, and the talk runs in the window.
  For that talk, and for any talk the browser would not give the screen to, the bar has had a button that fills
  the screen since the same day. It is not shown where the browser has no way to ask, as a phone's has not.
  One that names a diagram with nothing to play opens it as it is, and says so. A link to a shared diagram
  comes before a link to an example, and starts a talk only where its diagram opened: never on the person's
  own.
- **A first visit opens nothing, and offers a walkthrough of a first review, since 14 December.** Where nothing
  saved in the browser holds a diagram (a diagram is something drawn, so the empty system a fresh browser mints
  does not count) and the offer was never put away, the canvas stays blank — the review panel with it — until the
  person chooses. The order sample (seven blocks, nine open questions, and two scenarios, one where the database
  is down) is what the walkthrough opens, when it is taken; the empty canvas keeps its own way to start, and
  examples still stand in the Library.
- **The walkthrough is offered, not forced, and opens nothing by itself, since the same day.** A bar above the
  panels and the canvas, in the row the tips had, says what it is — one question of the sample, resolved step
  by step — with a button to take it, one to put it away for good, and later a step of its own. Taking it opens
  the sample as any sample opens and walks its one open question about the notification call: find the
  question and press its card, open the properties, set a timeout. The bar moves on as the diagram shows each
  step done, keeps its place while another diagram is on screen, and can be put away at any point. Putting it
  away is kept under `sruja:tips`, the key the tips had, and More → Learn → Walkthrough brings the offer back.
  While a talk is on, the bar is not, and it comes back as it was afterwards. Nothing in it moves, so reduced
  motion asks nothing of it, and its buttons meet the same target size the tips' did. Every storage call is
  guarded, and a source test holds that `localStorage` and `sessionStorage` are reached nowhere outside the
  guarded helpers.
- **The walkthrough's offer stands on the first screen, and its bar never stands over a diagram of the person's own, since 29
  December.** The empty canvas puts **Add a block** first, as its words always taught, with **Describe your system** and
  **Import existing system** beside it; the sample is one quiet route under one caption, the guided **Take the walkthrough**
  beside the same sample unguided, named **Orders example** for what it is. The full-width bar no longer stands above a
  blank canvas. Over a drawing it offers only over a diagram opened as a sample — told by the diagram's id, set when an
  example opens and never by reading a diagram's names — when asked for by name from More → Learn → Walkthrough, or when
  the sample could not be opened. Starting a diagram of your own from the first screen (Add, Describe, Import) puts the
  offer away for good, as Not now did; a refusal stays for the bar to explain, with the keys following to its button, and
  a walkthrough running elsewhere is left as it is. The whole walkthrough is said in the language of the screen.
- **A selected connection is drawn in the accent colour with a halo.** A thin grey line was hard to
  pick out from the others.
- **Nothing moves along a connection at rest.** The pulse that travelled along every synchronous
  call was a moving speck on each line, and more to watch than to read. The dot that shows a step of
  a scenario stays.
- **A line is 1.5 wide and its arrow 16**, where 1.75 and 18 were heavier than the blocks around
  them.
- **A fan of lines into or out of one block is drawn straight** where the sample diagrams have one,
  with `line: 'straight'`: a line that turns for each of them is busier than a fan.
- **A link let go on empty canvas adds a block right there, joined to the one it was dragged from.**
  Clicking the dot does the same.
- **While a link is being drawn, every other block shows that it can take it.** The only block it
  cannot go to is the one it starts from, which is marked as the start rather than dimmed.
- **A connection can be drawn four ways**: smooth (right angles with rounded corners, the usual
  way), straight, curved and angled. Connections between the same pair of blocks run side by side,
  so they do not lie on top of each other.
- **Every connection is drawn with all the others in mind** (`src/canvas/routing.ts`), not one by
  one. Each attaches where the two blocks meet along the side that faces the other: one point for
  both when their edges overlap, so that the line between them is straight. Where several
  connections share an edge of a block, their points are 24 apart, each as near where it was as the
  others leave it. A line that has to turn does so once, running 28 straight out of each block, with
  corners rounded by 14; where two would run along the same stretch, each is given a lane.
- **A line goes round a block it does not join, where there is a simple way to (24 December, #644).**
  The router used not to look for blocks in the way, on the grounds that a diagram is laid out so
  that no line meets one. That did not hold: in the thirty diagrams that ship with the app, 346 of
  the 993 lines ran through a block they do not join, and 246 after a Tidy left to right. The side a
  line leaves by is chosen from the two blocks it joins alone, so in the outline of the issue the
  line to Redis ran down through Payments DB and read as a line from the one to the other. Now, only
  where the usual line crosses such a block, a small fixed set of others is tried
  (`src/canvas/routeAround.ts`): one corner, one stretch between two corners, or a detour to either
  side of what is crossed, from each side of the two blocks. The shortest that keeps 10 from every
  block and 12 from every line beside it is drawn. 834 of the 979 such lines, over the diagrams as
  drawn and tidied both ways, have one; the rest are drawn as before, and no other line is put where they
  run. An exported picture is made larger where a line runs outside its blocks further than its margin. A clear line keeps the
  line it had, a line drawn straight or curved by choice is left alone, and nothing is stored. Notes
  and groups are not in the way. A general path search was not wanted: it costs more on each step of
  a drag, and its lines have more corners than a person would draw. While a connection is being
  drawn by hand it does not go round anything; it does once it is let go.
- **The words on a connection sit on its line, with the line cut away under them.** One mask, shared
  by every connection, does the cutting, so the words read over anything behind them, the tint of a
  group included, and no line is ever drawn over words. They keep 6 from the start of the line and 20
  from its arrow, step along the line where a block, another line or words already placed are in the
  way, and stand beside it only as a last resort.
- **Where a line has not the room for its words on one line, the words go on more.** In a gap 80
  wide, "WebSocket · streams" stood with both its ends under the blocks its line joined, and "SQL ·
  reads and writes" the same; in the twenty drawings, 234 of the 894 words on connections lay under
  a block. On the longest stretch of a line that runs between two blocks, the words are now set on
  up to three lines of whole words, the separator left out where the line breaks after it: as far
  from the blocks as words are kept where there is the room, and, where a word is then too wide for
  its line, as near as the blocks. Where no whole word fits, the words stand over the two blocks,
  above them or under, before any is left out; and only where both places are taken does a line end
  with an ellipsis, the whole being said while the words are hovered. A word is never broken. A
  line that turns is left as it was: there the words are as wide as the room beside the line, and
  128 of them still lie under a block in the twenty drawings.
- **The words on a connection are as dark as a block's name.** In the lighter grey they were the
  faintest thing on the canvas.
- **The words on a connection are its label, or else what it says it does.** With no label, the
  protocol and the interaction are written on the line: "HTTP", "SQL · reads", "sends", "takes",
  "reads and writes". They are drawn in the lighter grey, so that words someone wrote and words
  worked out from the properties can be told apart. Only what is stored is read, so nothing new
  shows on a file from before.
- **The inspector says what the arrow means, as a sentence**: "Orders API reads from and writes to
  Orders DB over SQL", "Payment provider sends messages to Payment webhooks over HTTP". There is no
  one rule for which way an arrow points, so each connection says what it means.
- **A note is a third kind of thing, beside blocks and groups.** `kindOf` says which of the three a
  thing is, and every place that used to ask only whether something was a group asks it. So a note
  is left out of the legend, of the layer bands, of the overlap warnings, of the counts of blocks
  (the status line counts it apart), of what a group holds, of flow recording, of "start a diagram
  for this block" and of Mermaid; it is still in the way of a new block and of the words on a
  connection, though not of the line, which may cross a note. It can sit inside a group and moves with
  it. A note laid over a block is usually a note about that block, so nothing warns of it.
- **A note is never joined.** One guard, `canJoin`, is the last word for every way of joining: the
  drag from a dot, the connect tool, the inspector's pickers, quick add from a dot, and the store.
  A note has no dot and nothing to drop a link on. With the connect tool, the link is given up and
  a message says why. A note that points at blocks, by a dotted line with no arrowhead, was
  preferred by the second reviewer and is left for later: the guard is written so that this one
  case can be allowed in one place.
- **A note is written in a box on the canvas.** Enter starts a new line; Ctrl/Cmd+Enter, or a click
  anywhere else, keeps what was written; Escape puts it back. What is written goes into the diagram
  once, at the end, as one undo step. A new note arrives with nothing in it and opens for writing
  at once; it opens with the caret at the end, and not with its words selected, since writing goes
  on from them. Ctrl/Cmd+Enter is also the Present shortcut: while a note or a name is being
  written, the key belongs to the box.
- **A note is wrapped by the browser, and a block by the table of letter widths.** In the box, the
  words wrap as the browser wraps them. A finished note that wrapped them the way the table does,
  which is wider than any font, would have every line move when the note was finished, and move
  back when it was opened again. So a finished note is wrapped by the browser too, and is as tall
  as it measures its words to be. An exported picture has no browser, and wraps a note by the
  table, so a long line can break one line earlier there. Nothing is cut short either way. This is
  the one place where the canvas and an exported picture can lay the same words out differently.
- **A thing is measured whenever its words change size.** The canvas gives a thing its new width
  one step after its own words change, and while it is resized by hand its words are re-wrapped
  before the drag ends. So a thing's height is settled when the browser reports that its words
  changed size, and again when the stored size changes, and never in the middle of a drag.
  Measured only at the end of rendering, a note's height lagged one step behind its width.
- **The legend is off until it is asked for, from the status line**, and not remembered from one visit to
  the next. It is worked out from what is in the diagram, from the same `legendOf` the exported picture's
  key is drawn from, so the two cannot disagree. It stands above the Legend button at the right end of the
  canvas and floats over the diagram, so asking for it moves the view no more than it does. A press outside
  it puts it away, as do Escape — which gives the focus back to the button — and the button again; on a
  canvas too narrow for it beside the diagram, where the small map already hides, it is a sheet along the
  foot. It stays on in a presentation, where the caption bar stands to the right of it.
- **Every fit leaves room for the legend while it is showing.** Nothing a fit brings into view ends
  behind it, as nothing is shown behind the caption bar. Switching it on moves the view not at all: it
  floats over the diagram, and a view that was already looking at part of the diagram is left where it is.
- **The view goes on showing the whole diagram as the canvas changes size.** It was fitted once, when
  a diagram was shown, and never again. With the review panel opened after the load in a window 1000
  wide, nine of the lake sample's 27 blocks stood outside the canvas, the furthest 210 pixels past
  its edge, and a sample opened in a window 1100 wide stayed at 23 per cent when the window was made
  1440. Now, where the whole diagram was on show and the view has not been moved by hand since it was
  fitted, it is fitted again when a panel opens or closes or the window changes size, in the canvas
  as it is sized then. Panning, a turn of the wheel, and the
  zoom keys and buttons end the following; `1` and the Fit View button start it again. A saved view
  with the whole diagram in it follows, for a fit is saved as the view. Nothing refits while
  presenting, or under 900 wide, where the panel floats over a canvas that keeps its size.
- **The Fit View button of the canvas fits as the `1` key does.** Left to itself, the canvas
  library's button fitted with 5 per cent of room, where the app's fit leaves 80 pixels and more at
  the foot for the legend and the small map. So the button showed a diagram larger than the key did,
  and on a short window it laid the top of a tall diagram under the play pill: at 1920 by 600, two of
  the lake sample's governance blocks. The button is given the app's fit. The room is taken when the
  fit itself runs, not when the page was drawn: the button's fit is queued, and its options are read
  when the queue is emptied, after the page has settled — a thing the render that asked for the fit
  mounted, the key to the diagram or the small map among them, stands on the page by then, and the
  fit leaves room for it as it stands. A room taken when the page was drawn missed the key, and the
  first Fit laid the right-hand blocks of the Orders example under it at 1200 by 650 and 1200 by 900
  with the small map drawn. The key above the small map keeps within what a fit can hold for it: it
  reaches no further up than three quarters of the canvas less the fit's own room, and on a canvas
  too short for that to hold a head and two lines of the key (491px tall), it goes back to the foot.
  The fit that puts the view back when a talk ends is made once the page's own changes are done: the
  talk's leaving moves the key and the small map, and under reduced motion even that instant change
  is a transition of its own, whose first reading is the talk's box — a fit that read it laid the
  Orders example's right-hand blocks under the key at the same two sizes.
- **The small map is off until it is switched on**, under More, and that is kept with the other
  preferences. It was drawn from three blocks on, in the corner a diagram often reaches. Once it is
  on it is drawn whenever the diagram has a block, since someone who asked for it should not have to
  guess why it is missing.
- **The small map is left the same room.** It stands 126 pixels up from the foot of the canvas, and
  a fit left 80, so on a short window the block at the bottom right of the diagram ended behind it:
  on a 1366 by 768 laptop, the lake sample's Data API. What stands at the foot of the canvas is now
  measured, legend and small map alike, and every fit leaves at least that along the bottom
  (`withFootRoom`, which was `withLegend`). On a short window a fit is a little smaller for it.
- **The view moves to show a block just added.** One added beside a selected block, or from a
  block's dot, used to land out of sight when that block was near the edge of the view. Now the view
  moves, without zooming, by as much as brings the new block in with the room a fit leaves, and
  clear of what stands at the foot of the canvas. Nothing moves while it is already on show.
- **A block too wide for the canvas is shown from its left edge.** The view moved to show a block
  just added with the room a fit leaves on one side, and left whatever was left of the canvas on the
  other; where that was not the room too, the other side of the block went off the canvas. In a
  window 1017 wide, where the canvas is 477 across, a group added by click stood with 83 pixels of
  its left side, its name among them, off the canvas, and 80 pixels of empty canvas to its right; a
  service at 250 per cent, with 103. A block that fits now goes to the middle of what there is, and
  one as wide as the canvas is shown from its left edge, where its name stands, with as much of it
  as the canvas holds. The zoom is still not changed.
- **A selected zone, network or plain group has no resize line.** These kinds have a dotted or
  dashed edge of their own, and the solid line drawn round a selected group beside it read as a
  second, darker border: on the frame of a diagram begun from a block, and on the lake sample's
  zones. The edges still resize, and the corner handles and the ring still say it is selected.
- **A block is never cut short.** Its name and the line under it wrap, and the block is as tall as
  they need; when there is no room for more lines, the last ends with an ellipsis. A new block
  starts wide enough for each of them on one line. The words are measured from a table of letter
  widths (`src/model/text.ts`), not by the browser, so the exported picture lays them out the same
  way; should the font on screen prove wider, the block is made taller for what the browser wrapped.
- **Where a summary breaks at the dot between two of its parts, the dot is left out**, so that no
  line ends or starts with a bare one.
- **A new block leaves room for its connections.** It goes 100 from the block it is placed beside,
  and 48 below or above what it clears, where 16 was too little for a line to turn in.
- **A connection's ends are changed in the inspector**, by picking another block or swapping the
  two. Dragging an end to another block is in the specification and is not built.
- **Tools: select (Shift+V), hand (Shift+H), connect (Shift+L) and box (Shift+B).** They are chosen
  with their keys and have no buttons. They sat in a dock on the top left of the canvas, because the
  toolbar had no room for them, until 7 December. The connect tool is our own two clicks, one block
  then another, because React Flow's click-to-connect insists on a handle order. With the box tool, a drag on empty canvas draws a box round blocks instead of moving the
  view. Escape clears the selection and goes back to the select tool.
- **The tools have no dock.** The dock took the corner a diagram's first block usually lands in,
  and three of the four tools had a way that never needed it: Space-drag pans, Shift-drag draws a
  box, and a drag from a block's dot joins. Someone who does not use the keyboard never leaves the
  select tool, so nothing is lost to them; everyone else has the keys, which the status line now
  says while nothing else is being done ("Shift+drag selects several · Space-drag pans · Shift+L to
  connect") and the help sheet lists as before. Escape still returns to selecting. A test holds the
  canvas's source to drawing no dock, and the two clicks to join have a module and tests of their own.
- **A letter on its own always searches for a block, and a tool is chosen with Shift and a letter.**
  The tools were on the plain letters, and `l`, `b`, `v` and `h` are the first letters of "Load
  balancer", "BigQuery", "Vertex AI" and more, so typing a name chose a tool instead. Someone typing
  a capital pressed Shift for the first letter, and a letter with Shift did nothing at all. Now a
  letter searches with a capital or without. That leaves one clash: Shift and a tool letter is also
  how a capitalised name begins. So a tool key is held for 500 ms. If a letter follows at once, as
  the "i" of "BigQuery", the tool stays as it was and the search opens with both letters. Anything
  else, a later letter, another key, the pointer or the time running out, commits the tool. The tool
  is not changed until it is committed, so nothing flickers while a word is typed. The keys are
  written once, in `canvas/toolKeys.ts`, for the dock, the help sheet and the keyboard. `O`, which
  opens the diagram a selected block opens, moved to Shift+O for the same reason.
- **Shift and 1 fits what is selected, on every keyboard.** The key was looked for as "1", but on a
  US keyboard Shift and 1 give "!", so the shortcut did nothing there.
- **The zoom keys are read without their Shift, since 13 December.** The help sheet says `+` zooms
  in, and on most keyboards `+` is Shift and the equal key. Since 12 December every key pressed
  with Shift was taken to be a tool key or the first letter of a name, so this one opened a quick
  add seeded with "+" instead. `+` and `_` are now read as the zoom keys they are, as `=` and `-`
  always were.
- **An arrow key belongs to a control that moves with it.** The canvas moves what is chosen with
  the arrow keys wherever the focus is, and sees each key before anything else does. A tab, a menu
  item, a radio or an option moves with them too, and there the key is left to the control. Until
  12 December the canvas took it from the tabs of the right panel as well: with a block chosen, as
  it is after one is added, the right-arrow key moved the block instead of going to the next tab,
  and since only the open tab is a stop for Tab, Review, Layers and Flows could not be reached by
  keyboard at all. The question of whose key it is, `arrowsAreFor` in `canvas/toolKeys.ts`, has
  tests; the one place that asks it runs only in a page, and is seen by pressing the keys.
- **A chord pressed in front of a sheet, a menu or a dialog changes nothing behind it.** The
  canvas takes the keys of the whole page first, and the chords held with Ctrl or Cmd were stopped
  only while a field had the focus. Until 13 December they acted on the diagram behind what was in
  front: with the Export dialog open, Ctrl+D doubled the drawing, Ctrl+A chose every block, and
  Ctrl+Enter started a talk. Undo, redo and saving as a file work anywhere, as before, since they
  are about the diagram and not about where the focus is. The guard runs only in a page, so it is
  seen by pressing the keys and no test holds it.
- **The zoom controls are drawn like the tool dock**: the same panel, with the same buttons. They
  were the canvas library's own, a second style of control on the same edge of the canvas.
- **A block with notes carries a small mark on its bottom corner**, so that a decision or an owner
  written on a block can be found on the canvas. The notes are read by resting on the mark. While
  the block is selected the mark steps aside, since its resize handle is at that corner and its
  notes are open in the panel.
- **A connection that repeats one already there is not added.** Drawing a link between two blocks
  that are already joined, the same way round, when neither carries a label or a line of its own,
  selects the connection that is there and says so. To have a second connection between two blocks,
  give the first something of its own.
- **A connection is picked up to 14 pixels from its line, at any zoom.** React Flow's own picking
  area is 20 canvas units, which is 4 pixels when zoomed out to 20 %.
- **Blocks added by a click, or dropped onto something, go to the nearest clear place**: below what
  is in the way, or above it when that is nearer, each a row's room from it.
- **Under 900 pixels wide the blocks panel is an icon rail and the review panel floats over the
  canvas.** Under 980 the toolbar wraps onto a second line. The play button and the small map move
  out from under the floating panel.
- **The actions of the top bar stand at the right on its second row too, since 13 December.**
  Under 980 the bar wraps, and a line's only thing is put at its start. So the actions began the
  second row at the left, and in a window 390 wide the More button stood 187 from its right edge.
  The sheet under More hangs from its button and is 340 wide: it began 137 off the left of the
  window, and with it the names of every row, so that nothing under More could be reached on a
  phone-sized window. The actions now stand at the right on that row, as the tools of a talk do,
  and no sheet is wider than the window less a margin at each side, so it opens whole from 320
  wide. The sheet under Packs and the list of diagrams are wider than the room under their
  buttons, and in a window 390 wide the first still begins 56 off the left and the second ends 24
  off the right: where a sheet opens in so narrow a window is left for the owner to say.
- **A block brings its size as measured every time the canvas is drawn.** React Flow forgets what it
  measured of a block, and leaves its connections off, whenever a block is drawn again without a
  size, until a frame is drawn and it is measured anew. The size is the model's, so there is nothing
  to wait for.
- **Right-click opens a menu with what fits the click**: rename, copy, cut, duplicate, delete, six
  ways to align, two to spread out, bring forward or send back, and lock. Shift+F10 opens it from
  the keyboard, and its keys work without a mouse.
- **Copy and paste is JSON text**, marked so that only our own is pasted, and read through the
  browser's paste event so no clipboard permission is asked. The menu's Paste reads the system
  clipboard only when it is chosen. A copied group brings its children; a child copied alone lands
  at the top level, where it already was.
- **Locked blocks stay put when dragged**, with a small lock on the block.
- **An id is never given to a new block while anything in the diagram still refers to it**, such as
  a question put aside for a block that is gone.

- **The page has one heading of the first level, hidden, since 14 December.** Everything on the page is a part of the one app, so the heading says its name alone. It is its own element rather than the wordmark's, since the wordmark leaves the bar under 1180 wide — and a heading that is `display: none` is heard by no screen reader — and the bar is put away while a talk is on. It is hidden the usual way, for the eye alone.

- **A block's label names it and its type, since 14 December.** A screen reader on a block hears “Orders API, Service, block” — the name, the type as the palette names it (or the type's name in words where no pack is active), whether it is a block or a group, and what else is asked of it. Until then the type was missing, and the palette's own words were the only place it was said.

- **In the connect tool, the keys join two blocks, since 14 December.** Shift+L chooses the tool; the arrow keys then carry the choice from block to block — they move no block, for the link is being picked, not placed — and Enter makes the press a click would: the first one starts the link from the block chosen, the next, on another block, joins the two. The clicks themselves are unchanged, and the status line says both ways while the link waits. Escape gives the tool up, as it did.
- **The connect tool starts from the selected block, since 23 December.** With exactly one block selected, Shift+L
  starts the link there, so the block is not picked twice. The first press on that block keeps the link, because
  people who learned the tool before pick it by hand; the next press on it gives the link up. The cost is that a click
  meant as a fresh start joins the selected block instead, which one undo takes back.

### Groups

- **The group a dragged block lands in is decided by the middle of the block, not the pointer.** The
  rule is then the same for every size of block, and the group lights up exactly when the block
  would land in it.
- **Only the outermost selected blocks go into a new group.** A selected group brings what is
  inside it, and a block inside it stays where it is. The new group goes inside the group the
  blocks all share, if they share one, and otherwise at the top level.
- **The new group is selected after Ctrl/Cmd+G**, as it is in other design tools, so its kind can
  be set at once.
- **Groups are behind links as well as behind blocks**, so a link always reads over a group.
- **The core pack lists `group` as a seventh block type.** Ids read `grp1` and names `Group 1`, or
  `Zone 1` for a zone. `kind` is not checked when a file loads, so a kind from a pack that is not
  installed here opens as a plain group.
- **A region is a kind of group, and not a property on a block.** Decided by the owner on 13 December for the
  second plan, over a property that each block would carry: a group can hold whole services and stores, can
  be seen on the canvas without a block being selected, and is already carried by a file. It is named first
  among the kinds, since it is the widest thing a group stands for, and it keeps a whole line as a project
  does. The three examples that had drawn a region as a zone say `region` now; their questions did not
  change.
- **A rule that applies to `node` asks about every block that is not a group.** A rule names groups
  with `group`.
- **Deleting a group that holds blocks asks first**: keep them, and they move up one level each
  where it is, or delete them too. A group is never removed with its contents because a path forgot
  to ask: removing one without asking always keeps what is inside.
- **A block with no saved position is placed inside its group**, from the group's corner, when the
  file gives it one.

### Layers

- **A band is not stored.** It is drawn round the blocks of its layer along the way the band runs,
  and across the whole diagram the other way, so the bands of a diagram cover it edge to edge. A
  layer with no blocks has no band.
- **Bands that run different ways do not lie on top of each other.** One that runs down stops short
  of one that runs across when its own blocks are clear of it, and the other way round at the side.
  So a band across the top, such as governance, has the top of the diagram to itself and the stage
  bands under it start beneath it. A band is never split: where one that runs the other way lies
  among its blocks, the two overlap as they always did. Each band's name is at its top left. Where
  that place is taken by another band's name it goes under that one, and where the band is too short
  for that, at its top right. Before, the names of the governance band and of the first column were
  written over each other in the lake sample.
- **A layer left out of the file gets its place in the list as its `order` and is drawn as a
  column.** Layers with the same order keep their places.
- **A `layer` the diagram does not define is ignored but kept in the file**, since it may come from
  a pack that is not installed here. The inspector says it is not a layer in this diagram.
- **While blocks are being dragged they are left out of the bands.** So a block is seen leaving its
  layer, and the band it would land in lights up. Without that, a block alone in a layer dragged
  its own band along and could never leave it.
- **A drop puts a block in a layer only while the bands are showing.** Where bands overlap, the
  smallest one takes the block.
- **Highlighting a layer is kept until it is switched off**, across tabs, since it is for showing
  the diagram to other people. Escape switches it off.

### Overlapping blocks

- **Worked out from the layout, never stored, and not a question from a rule.** A block inside its
  group, and a group inside another, share space on purpose and are left out. Anything else that
  covers part of another block or group counts: a block over a group it is not in, two groups that
  overlap, a block of one zone that sticks into another. Blocks that only touch, or share less than
  half a unit, do not count.
- **Moving them apart is one rule and one undo step.** What comes later in the file goes down below
  what it landed on, with a gap of 40. Locked things stay put and the others move around them; what
  covers a locked thing and cannot move is left alone. A group takes its contents with it, so only
  the group's own position changes. The view follows when a moved block would be off screen.
- **It shows in three places, for three moments:** the outline while drawing, the count in the status
  line while working, and a toast when a file that has overlaps is opened.

### Scenarios

- **One step shape.** `type` (intro, message, response, process, timeout, retry, fallback, note,
  conclusion), `caption`, and what the step marks: `actor`, one `edge`, `nodes`, `failedNodes`, and
  `parallel` steps that play with it. File 06 asks for one shape to be picked.
- **A click records a hop.** The first block clicked is a process step named after it; the next is a
  message along the connection from the last block to it, drafted as "A calls B", or a response back,
  as "B answers A". The line is there to be edited. A connection is not clicked to be recorded: the
  hop between two blocks is the connection.
- **Shift+click records a step that happens at the same time as the last**, and starts where that
  step started.
- **The scenario open in the Flows tab is the one named, and when none is named, or the one named
  is gone, the first one**, for the canvas and for the recording as well as for the tab. The tab
  has always shown the first one when nothing was named, as after a reload. Until 12 December only
  the tab knew that: a step chosen in it showed nothing on the canvas, and nothing came of clicking
  blocks with the recording on, until its name was pressed in the list. Found while checking what
  the fix plan lists as not yet tested.
- **While recording, a scenario with nothing recorded yet says what to do next**, and not that
  nothing was recorded, with a button to start: a new scenario starts recording at once, so that
  was said while the banner already said "Recording".
- **No question is counted on a block or a connection while presenting.** The counts are for the
  people drawing; a talk shows the diagram and nothing else, as a picture does. They come back when
  the talk is over.
- **The mark of the end in the presenter's bar is an upright bar, set a little apart from the marks
  of the steps.** It was drawn like a step, so a three-step scenario showed four marks beside a
  count of 3 / 3 and read as a slip. It still jumps to the end.
- **A variant names its base flow and the step it branches after** (`base`, `branchAfter`). It plays
  the base's steps up to that one, then its own. The shared steps are read-only in the variant and
  edited in the base, so a change there is picked up by every variant.
- **"What if" drafts say what went wrong, not what happens next.** "The call from A to B times
  out." or "B is down.", the second marking B as out of action. What happens after is the author's.
- **A block out of action is greyed, with a red ✕ on its corner.** The specification says it shows
  in red; this way the block still reads as itself, and the mark says what happened to it.
- **A group stays clear while something inside it is lit or out of action.**
- **Steps are reordered with buttons, not by dragging**, and each edit to a scenario is one undo
  step.
- **Nothing of a recording or a presentation is saved or undone.** Which step is on show, and that a
  presentation is running, are screen state. Nor does a chosen step or a recording outlive the
  diagram it was in: another diagram goes on screen with no step chosen and nothing recording.
  Steps are named by their id, and a copy of a drawing has the same ones. Until 12 December a copy
  opened with the step's blocks lit, and a recording went on into the copy's scenario.
- **A talk has the whole window at every width.** The app is laid out in three rows, for the top bar,
  the canvas and the status line, and in one row while a talk is on or the app is loading. The rule for
  a window under 980, where the top bar wraps, gives three rows again and stood later in the sheet, so
  it won there: until 12 December a talk in such a window showed only its bar, over no diagram at all.
  The two rules for one row now name the app twice, as the sheets do for a state elsewhere, and a test
  holds that they say more than the other and that the row is one. Found while checking what the fix
  plan lists as not yet tested.
- **What the first row of the bar has no room for goes on to the next line, at the right.** With the
  legend at the foot of the canvas the bar is narrower, and in a window under 980 the line of keys was
  written over the scenario: the box round the scenario shrank while the scenario kept its width. The
  row wraps now, as the top bar does in a narrow window, and the scenario is sized by what it holds, so
  that the line breaks before it rather than through it. The tools, on a line of their own, stand at
  the right, where Stop is at every width. Until 12 December this was hidden by the fault above it,
  which left a talk in such a window with nothing on show.
- **Presenting steps by hand.** Click, Space, Enter or → goes on; ← goes back; Home and End go to the
  first and the last step; Esc leaves. There is no auto-play and no loop. The page asks to fill the
  screen and, when the browser will not allow it, presents in the window.
- **The camera follows each step**, fitting the blocks it lights, large, with room for the caption
  bar; a frame that shows the whole diagram fits all of it. F turns following off. The first view is
  worked out from the canvas element as it is sized at that moment, because React Flow's own fit
  works from the size it noticed a frame before.
- **A talk leaves the view as it found it, since 13 December.** The camera is the talk's while it is
  on: where it goes is kept neither as the diagram's view nor taken for a move by hand. When the talk
  ends the view is put back at once: the whole diagram, fitted again in the canvas as it is sized now
  that the panels are back, where the view went on showing it, and the view as it was left where it
  had been moved by hand. Until 13 December nothing was put back, and every move of the talk's camera
  was kept as the diagram's view, so a diagram opened again, after a reload, on the step last shown.
  The view was saved only where every block happened to be inside the talk's canvas at the step it
  left: leaving "Place an order" in a window 1440 wide from its fifth step kept the view at 125 per
  cent, with four of the seven blocks behind the review panel. It is put back at once and not in a
  move of its own, because the window can still be coming back from full screen when the panels
  return: a fit made for a canvas that changes size again leaves blocks off screen.
- **A step with no line says so.** While presenting it reads "No caption written yet for this step."
  An unknown step kind in a file loads as a note, with a warning.
- **Both examples carry scenarios.** The order example has two, "Place an order" and "The database
  is down". The data lake sample has five; "When the pipeline stops" branches after the third step,
  with the streaming job out of action.
- **Not built:** auto-play with a speed setting; a loop; a transcript, or notes only the presenter
  sees; a link to a single step; steps dragged to reorder.

### Another diagram

[Spec 07](spec/07-linked-diagrams.md) proposed linked diagrams, a fold into a sub-diagram, presenting
across diagrams and bundles. On 6 December the owner asked for a block to open another diagram in
place of the canvas expanding, so that the layout is left to people. This is what was built, and
where it differs from the spec.

- **Going deeper opens another diagram, drawn and laid out by a person.** A block or a group carries
  `opens`, the id of another saved diagram. A small mark sits along a block's top edge, or in a
  group's title row, and a click opens that diagram, shown whole. The header then shows the way back
  (`GCP data lake › Ingestion detail`), and a crumb returns to that diagram and lands on the block.
  Double-click and Enter rename a block, as they do everywhere. `O` opens the diagram when one block
  with a marker is selected; with anything else selected, it starts a quick add, as any letter does.
  The spec proposed a modal
  over the parent instead. The full page was chosen because editing, undo and the review panel
  already work there, and a diagram at depth is a whole diagram, not a peek. Going back restores the
  view as it was, which is what the modal kept.
- **A diagram already on the way back is gone back to, not opened again**, so the way back never
  runs in a circle. A stop whose diagram was removed from another tab is dropped from the way back,
  and a message says why nothing opened.
- **A diagram can be begun from a block**: under Another diagram in the inspector, or from its
  right-click menu. It begins with what is needed to read it: what feeds the block on the left and
  what it feeds on the right, each a stand-in that opens the diagram it came from, and an empty
  frame for its parts. The blocks around it can be left out.
- **A stand-in is not asked about.** It carries `standIn` — since 15 December, the block it stands
  for and the diagram that holds it — and the rule engine skips it: the block it stands for is asked
  about where it is drawn in full. The inspector says so, and offers to ask about it there too. Its
  name and type follow the original, so renaming a block in the parent renames its stand-ins when a
  child is opened again (and on download, upload and a share, where the same pass runs). An older
  `"standIn": true` is upgraded by name when its diagram is opened, only when that names one block
  without doubt; otherwise it stays as it is. When the original is gone the stand-in keeps the last
  name it had and its marker is hollow, as a missing `opens` is. Place, size and connections never
  follow: those are the stand-in's own. Spec 19's N.1; the later map, search and trace build on it.
- **A busy area can be moved out in one step**: select blocks, then "Move to a new diagram" in the
  bar under the selection or in the right-click menu. One group takes their place and opens the new
  diagram. Every connection that reached them from outside reaches that group, which is joined like
  a block and has the same link dot. In the new diagram the blocks keep their places in relation to
  each other, and each outside block joined to one of them has a stand-in, joined as it was. It is
  one undo step on the parent. Undo takes the group away, and the new diagram stays in the list, as
  the spec says. A block inside a group that moved keeps its place in that group. A step that lit
  one of the blocks, or marked it down, now does so to the group in its place, so the scenario still
  plays here; since the group opens the new diagram, such a step can be switched to go into it. A
  question put aside for a block or a connection that moved is put aside in the new diagram, and
  one put aside for a connection that crossed the edge is put aside for the connection made in its
  place there. With no name given, the group and the diagram take the name of the first block.
- **A step can go into another diagram.** A step that lights a block with `opens` can be marked
  `into: true` in the Flows tab, or by clicking the marker while recording. It goes in through the
  first block it lights that opens a diagram kept here: the canvas and the Flows tab go by the same
  rule, so they never disagree. When it plays, the view closes in on the block and rests there, then
  that diagram is shown with the step's line read over it. The next step, or Back, returns. A step
  marked to go in whose diagram is gone plays as an ordinary step. The Flows tab keeps its mark on
  show, saying the diagram was removed, so that it can be taken off.
- **A talk goes one diagram deep.** The presenter can also click a marker during a talk, and the
  bar then offers the way back. Once the presenter brings the talk back from a step that goes in by
  itself, by that button or by a marker, the step does not go in again until the presentation
  leaves it. Inside a diagram the talk has gone into, a marker that opens a diagram on the way back,
  such as a stand-in's, brings the talk back there. Any other is drawn quiet, and says on a click
  to use Next or Back to leave the diagram. If the diagram the talk belongs to is removed from another
  tab while the talk is elsewhere, trying to come back ends the talk, and a message says why.
- **An intro or a conclusion shows the whole diagram, unless it goes into another one.** The view
  then closes in on the block it goes in through, so the jump has a start.
- **A block's marker is never drawn smaller than it can be made out.** Below 75% zoom it is drawn
  larger than the canvas would draw it, and keeps 15 pixels on screen. A group's marker sits in its
  title row, between the kind and the lock, so it is drawn at the canvas's zoom.
- **A file of several diagrams is a bundle.** One diagram saved alone is the same file as before.
  When its blocks open other saved diagrams, Download writes `{ "diagrams": [{ "id", "name",
  "model" }, …] }`: the diagram and every diagram its blocks open, down the line. A bundle opens
  whole or not at all. Each diagram in it gets a new id and every `opens` is repointed, so nothing
  kept in this browser is overwritten. A link that points nowhere shows a hollow marker, and the
  inspector says so, with the field to choose another diagram or begin one. In this browser such a
  link cannot be made: removing a diagram clears every link to it. It comes from a file made by
  hand, alone or in a bundle, or from a diagram removed in another tab. The spec's "repaired by
  name" is not built: a link holds the id alone.
- **Removing a diagram clears every link to it**, there and on screen, and says how many blocks no
  longer open it. A diagram opened in its place is shown as it is now, so the next save does not
  write a link back.
- **The way back is kept with the open diagram**, as `trail` in what the browser saves. A reload, or
  a new tab, opens where the last one stood, with the diagrams above it. Each is named as it is now,
  not as it was when the way back was written, and one that is gone is no way back. It is kept for
  the browser, not for the tab as the steps back are, so of two tabs the last to save says where the
  next one opens, as it already does for which diagram is open.
- **Pictures carry the marker.** An exported SVG or PNG draws it on the corner of each block and
  group that opens another diagram. Mermaid has no place for it.
- **Not built:** the section modal of the spec (L.1), a group opened on its own with ports for what
  crosses its border; going deeper than one diagram in a talk; and Tier 2: callouts, a peek on
  hover, the count of questions inside a linked diagram, a presenter window and an auto tour.

### Panels

- **A flowchart pasted in Mermaid's words is read leniently, and no dependency came in for it.**
  Teams already hold drawings in Mermaid, and "Describe your system" takes them on a second tab,
  Paste Mermaid: boxes in the marks of any shape a flowchart draws become blocks, every link between
  them — arrows, lines, dotted and thick ones, `&` to several — becomes a connection, and what a link
  says, between pipes or inside it, is written on the connection. Statements ended by `;` are read
  as lines. A piece that is not one box is left out rather than drawn as a block nobody named, and
  another kind of Mermaid diagram (a sequence, a class diagram) is said to be one, not read as boxes. The
  kinds are guessed by the same words an outline is guessed by, shown first in the same list to
  change. What a flowchart says that a diagram cannot draw — directions, styles, classes, the
  clicking of a box — is left out, and a line that cannot be read is passed over, so a chart copied
  from a page that says other things too still gives what it can read. The reader is ours, small and
  tested, where the Mermaid library itself would draw charts and carry its own ideas of what a
  diagram is: a new dependency would have to earn its place, and this one would not have.
- **What the review's questions cost is counted in the browser, and sent nowhere.** More, under
  Advanced, holds Review stats: per diagram kept here, how many questions were asked, how many were
  put aside, and how many a change settled, with a download of all of it as a JSON file that the
  person sends by hand ([outside testing](evaluation/outside-testing.md) says how it measures noise
  in the pilot). Nothing calls out: a question put aside stays in what was asked, and both are read
  from each diagram as it is kept. What a change settled can only be seen while it happens — a
  question open at the diagram's last change and gone now, with nothing of it put aside — so it is
  counted as the diagram changes and kept for the session alone: a question is counted once however
  often an undo brings it back and a redo settles it again, and one brought back and left open is
  not settled; opening another diagram is no change of either; a diagram never opened here says
  nothing settled in it, and a diagram replaced whole, as when an example is opened in its place,
  counts its old questions as settled. The noise of a pilot is read from what was put aside against
  what was asked, which a replacement does not touch.
- **The More sheet starts with the four that a first visit has no call for put away.** Compare
  designs, Custom blocks, Check against a policy and Challenges sit under an Advanced heading,
  closed until it is pressed, and the everyday rows — Examples, Describe a system, Download,
  Export, Share, Tidy diagram, Select everything, Keyboard shortcuts — are what the sheet opens
  with. Nothing is taken away: the rows are behind the heading, every key still does what it did,
  and the rows keep their shortcuts beside them. The sheet was one list of twenty where the four at
  the top read as if they were all equally needed; a first-timer scanning it had to wade past them
  to reach Download. The README's guide is cut the same way: ten rows of Getting started, the rest
  under Everything you can do, and the status bar's Documentation link follows the new heading.
- **A described system shows its guessed kinds before anything is drawn, and is called what the
  person names it.** The guesser is words, and words are wrong often enough that a kind should be
  looked at while changing it is still one press of a dropdown: Draw it shows one row per line of
  the outline, with the kind beside it and every kind of the core to change it to, and only the
  second press draws. The drawing used to be named after the first line of the outline, which named
  one thing of the system — often a balancer — and not the system; the sheet now asks, and
  "Described system" stands where nothing is given.
- **The Review tab is open when the app starts, and whenever another diagram goes on screen.**
  The first thirty seconds are about seeing questions. Opening, creating or loading a diagram used to
  keep whatever tab was open, so one opened from the Flows tab arrived on an empty Flows tab. Going
  back the way diagrams were opened is the one arrival that lands on a block, and that block's
  properties open, as they do for any block chosen.
- **A control is on show when it is relevant, and under More when it is not.** The rule for the pass
  made on 7 December: what is wanted all the time, or every few seconds while drawing, stays on the
  bar or the canvas; what is wanted once per diagram, or once per visit, goes under More with the
  key that does the same beside it. Nothing is removed as long as another way to it remains, and
  every keyboard shortcut kept working. So Present is on the bar only when there is something to
  play, the row for the layer bands only when the diagram has layers, the small map only when it has
  been switched on, and Fit is on the canvas's own buttons and the 1 key. Two tests hold it: the bar
  is drawn with at most seven buttons, and its sheet lists what it keeps out of sight, each row doing
  what it says.
- **The top bar kept six buttons, from 7 December until the 13th: the diagram's name, Undo, Redo,
  Packs, Present and More.** It had fifteen. Under More, with its key beside it: Examples, Download, Export, Select everything,
  Keyboard shortcuts, the four themes side by side, and show or hide for the blocks panel, the review
  panel, the layer bands and the mini-map. The sheet has three pages, and the ? key opens it on the
  shortcuts as it always opened that sheet. A row that does one thing closes the sheet, so the
  diagram is in view to see what was done; the themes and the show-or-hide rows leave it open, to try
  another.
- **Download and Export moved under More on 7 December.** They are the one thing the pass took off
  the bar that the bar had been given on purpose (the entry below). With them the bar could not come
  down to six, and the list under the diagram's name has both, as it always had. Ctrl/Cmd+S still
  downloads. If they turn out to be missed, they are one change away from the bar again.
- **The way to the documentation and the source is in the status line, and not under More.** Until
  12 December nothing in the app led out of it. The site has one page, the app, and the documentation
  is the repository's README and `docs/`, read on GitHub. By the rule above for what goes under
  More these belong there, and they were built there first: the sheet then stood 846 tall, and a
  laptop's window leaves it 719, so on every laptop the two rows were below what shows. They stand
  at the foot of the window instead, in view at every size. `Documentation` opens the README's guide
  and `Star on GitHub` the repository, each in a tab of its own, so the diagram, its view and its undo
  steps stay as they are. They are links and not rows that open a window, so the browser's own ways
  with a link work on them, and a screen reader is told that each opens a new tab.
- **Under 900 wide, the status line gives up what is written elsewhere.** With the two ways out, the
  line's right side reached its left one at about 820 wide, with a long name of a pack on show and
  nothing selected. A half-screen window on a laptop is that wide. So the boundary where the review
  panel starts to float over the canvas is where the line lets the names of the other packs go, which
  the Packs menu shows too, and the way to the source with them, which stands beside the guide in the
  repository. The way to the guide stays, as the only one from the app. Measured with the longest
  name of a pack on and everything selected, the two sides then keep 3 pixels apart at 901 wide and
  98 at 720. Since the line goes on to another row (below), at 901 wide the second side takes one.
- **Where the status line is too short for its two sides, the second goes on to another row, since
  13 December.** Until then the line was one row of a fixed height. Its sides shrank, but nothing
  written in them could: in a window 500 wide and narrower they were written over each other, by
  200 pixels at 320, and with a second pack on show and everything selected, by 22 pixels at 901
  wide, 24 at 1280 and 55 at 1180. No width is asked about. The line goes on to a second row when
  its own contents are too long for the room, whatever makes them so, and the second side stands at
  the right there. With a drawing of two blocks and one connection, it is one row from 560 wide.
  A side that is too long for a row of its own wraps what it holds: in a window 320 wide the widest
  example says "Saved" on one row and its counts on the next. What the line says of the tool in use
  is wrapped in the same way, and "Link from …" takes two lines at 320. The names of the other
  packs keep to one line and their ellipsis, as the ways out and the zoom do. The keys of the tools
  remain the first to give way, as they are in the help sheet: they take the room there is between
  the two sides, up to the width of their words, and are shortened from their end where there is
  less. Where the line fits on one row nothing in it has moved: measured on a production build
  before and after, with the same drawing, each thing stands at the same pixel from 560 wide up.
  The messages at the foot of the window stand on the line, 24 pixels above it as before, however
  tall it is; above a bar for a selection they keep their 8.
- **A question asked of several blocks is one card.** A rule that asks the same thing of four stores
  gave four cards with the same words, and the review was four times as long as what there was to
  read. The card says how many things it is about ("2 blocks") and opens to list them: each block is
  chosen on the canvas, with its properties, as a card always did, and the list stays open while that
  happens, since choosing a block opens the Properties tab. The card's own button puts the whole
  question aside in one step, with one undo, and each block in the list has its own. Findings of one
  rule are kept together when they read the same: a rule that asks at two strengths, as the one about
  a timeout does, still gives two cards, the firmer first. The counts on the tab, the status line and
  the pack's heading still count one question for each block or connection asked about, so they agree
  with the numbers on the blocks.
- **Messages belong to the diagram they are about.** An error stays until it is read, and goes when
  another diagram is opened or a new one is started: after that it described something not on screen.
  What is about the browser itself, such as its storage being full, stays, because it is true of
  every diagram. A message that is already on screen is not shown again: the one that came later
  takes its place, with the later action.
- **The message of a save the browser could not keep is on show exactly while something on screen
  is kept nowhere.** It is said after each change that is lost, and since a message already on
  screen is not shown again, it is on show once. Once it has been dismissed, the next change brings
  it back: its own action, "Download it", takes it away, and what is drawn after that is kept
  nowhere else. Until 12 December it was said once for as long as the app was open, and what was
  drawn after it was dismissed was lost in silence. A save that keeps everything takes it away. The
  diagrams say the same words, with the same action, when they cannot write their list, so one
  cause is never two messages.
- **While presenting, no message is on show and no question is counted on a block.** A talk is the
  diagram and its caption. Nothing is taken away: what was unread is there again when the talk is
  over. One message used to be raised during a talk, when a marker that opens a diagram further on
  was clicked; it is gone, and the caption bar's "← back · Esc to leave" says what it said.
- **Clicking a block or a connection opens its properties.** So does a question, from its card:
  a question picks out what it is about on the canvas and brings it into view, and **the review
  stays open**. Until 12 December a question opened the properties instead, and a person reading
  through them lost the list at the first one pressed. The card of a question about what is picked
  then offers "Open the properties of" it, at its foot, so the way is one press and said in words.
  The badge of open questions is the one thing on a block or a connection that does not open the
  properties: since 13 December it opens the review at those questions and picks out what it is on,
  in the same way.
- **A review card is read as its own text.** Nothing on it overrides the question with a shorter
  name, and a hidden "Show it on the canvas." follows the question for its button.
- **Each question shows its severity as a word**: High, Consider or Info. Severity always means the
  same thing. `high`: the likely outcome is an outage, lost data or exposed personal data. `warn`:
  a gap that hurts under load or repeated failure, or that needs a decision. `info`: worth knowing,
  low blast radius.
- **Light, dark and projector themes, following the system setting by default**, switched under
  More.
- **The type around the canvas is one step larger than it was**: 12 to 15 px for most of it, from
  11.5 to 14. The type on the canvas is not changed, because it is measured to lay a block and a
  connection out. It has tokens of its own in `tokens.css`, and a test holds them to the sizes the
  model and the router measure with.
- **The projector theme draws connections heavier**: 2 wide, with a longer dash on an asynchronous
  one. From the back of a room a hairline is hard to follow, and a short dash reads as a solid line.
- **A property left at its default is marked "default" and shown quietly**; one that was changed
  offers Reset. Several things selected show only the properties they share, mixed values are
  marked, and a change goes to all of them in one undo step.
- **Changing a block's type preserves its connections (19 December).** The preview flags an
  explicit interaction when it differs from the new suggestion. Legacy defaults and undecided
  interactions stay unflagged. Applying the change removes incompatible properties and their
  evidence together. The inspector shows the source of the new type separately from the block's
  import history. For outline and Mermaid imports, choosing a type replaces the original type
  guess. One undo restores the previous block and its evidence.
- **The blocks panel can shrink to icons only**, and its title, search and toggle stay in view while
  the list scrolls.
- **The categories of the blocks panel stay where they are.** "Likely next" used to lead the list
  and "Recently used" to come before the categories, so one click on Service moved it 283 pixels
  down, and a second click on the same spot added a database. Both are listed after the categories
  now. The header, which stays put while the list scrolls, says that what comes after the selected
  block is at the end of the list, and takes you there when pressed. The list moves only when that
  is asked for.
- **A search in the blocks panel does not outlive its diagram**, and counts for nothing while the
  panel is down to icons. Both used to leave a filter at work with no box in sight to clear it: the
  panel is started afresh for each diagram, as the canvas is, and with icons only the search is
  ignored until its box is back.
- **A panel nobody has decided about follows the window.** In a window under 1100 wide both panels
  start put away. With both beside it the canvas is 560 across at most there, and a drawing of nine
  blocks opened at 25 per cent in a window 1017 wide, at 69 with the panels hidden. Whether it is
  that narrow is asked of the window again when the saved diagrams have come in, and not only when
  the page first drew. Reading them can take a moment, and a window made narrower meanwhile came up
  with both panels over a canvas with no room for them. A panel the person has shown or hidden by
  hand is kept, each one apart, and is as they left it in every window; the other goes on following
  the window as it is made wider and narrower. Only what was
  decided by hand is kept. Until now both were written to the save with any other change, so a
  choice could not be told from the starting state, and a panel put away by the app would have been
  read back as one the person put away. While the blocks panel is put away, the empty canvas says
  how to get a block all the same and offers to show it: it said to drag one from the left, and
  there was nothing there. The width is the fix plan's own, given as one to confirm; 1180 is the
  nearest that the design system holds, and 80 wider.
- **The blocks panel is a rail of icons while the review panel is open in a window 1440 wide or
  narrower, since 13 December.** Beside both panels the canvas was 900 across at 1440, and the order
  example was drawn at 71 per cent. It is 1060 with the panel as a rail, and the example at 87. The
  fold follows the right panel whatever tab is on show, for following only the Review tab would
  resize the canvas each time a tab changed. The button in the panel's header shows the names for
  this visit, and opening the review again does not fold them again; pressed once more, it folds the
  panel for this visit. The setting kept from before, of icons only, is not written to: the width of
  a window is not a preference. So a first visit at 1440 and narrower starts with the rail, since the
  review is open from the start. In the rail there is no search box, as there was not; the header
  button brings names and search back.
- **The count of questions in the status line opens the review whenever the review is not on show.**
  With the panels following the window, a first visit in a window under 1100 wide had no review on
  screen and nothing on screen that opened it: the way was under More, in Show and hide, then
  "Show the review panel". A second look at the site, before it was called ready, clicked "8
  questions" at the foot of the window and got nothing; tried here on a first visit with the
  example loaded, the count read 9, and a click on it changed nothing. Now, while the review is
  not on show, on another tab or put away, the count is a button that shows the review on its
  questions; with the review on screen it is plain words, as it has nothing to open. Where that
  meant showing the panel, the panel is the person's own from then on, as under More; where the
  panel was on show already, it is only turned to its questions. Opened with the keys, the focus
  goes to the Review tab, since the panel stands above the line and past every block on the canvas
  for Tab; where the review is on show already, it is taken there at once, and nothing is left
  waiting to take it at a later opening. The count of blocks that overlap led to the review
  without showing it, and opens it the same way.
- **The top bar has a button for the review panel again, since 13 December.** The pass of 7 December
  put showing and hiding it under More with the other panels, and brought the bar down to six
  buttons. Since the panels follow the window, a first visit in a window under 1100 wide has the
  review put away, and the second look at the site found no way to it that could be seen. The
  questions are what the app is for, so their panel is wanted all the time by the rule above: it is
  the one panel with a button on the bar, pressed while the panel is on show, and the bar has seven
  buttons. The row under More stays, as another way to it. The blocks panel keeps its place under
  More and its own button on the canvas, as before.
- **The best match of a search comes first.** A name that begins with what was typed, then one with
  a word that begins with it, then one that holds it, then the type, the category, and lastly what
  the block is for. Typing `q` used to offer Service before Queue, because a service answers
  requests. Of matches as good as each other, the palette's order stands.
- **Messages stand above the bar for aligning a selection.** With several blocks selected the bar
  sat 46 to 88 pixels up from the foot of the window, where a message lands, and the message covered
  its middle buttons.
- **The severity of a question sits level with the first line of its target**, however many lines
  the target takes. They were aligned by their baselines, and a browser takes the baseline of a
  block's name that wraps from its last line, so with two packs on, a long target put `High` beside
  its second line and the button to put the question aside beside its first.
- **Every form field has an id.** A browser lists a field with neither an id nor a name as a fault
  of the page, and all 29 had neither. A test reads the sources and holds them to it.
- **Packs has a package for its icon and the shortcuts a keyboard.** Packs shared the layers icon
  with the button for the layer bands, a few buttons away.
- **Typing on the canvas, or pressing `/`, opens quick add at the pointer**, with a capital first
  letter or without.
- **Download and Export were named buttons in the top bar, until 7 December** (see above). They had
  been only in the menu under the diagram's name, and getting a picture into a document is the most
  common thing to want after drawing one. The row under More says "Download" and not "Save", because
  the status bar already says "Saved" for the browser's own keeping: a Save button beside it would
  say that the work was not saved until it was pressed. The menu keeps both, as the complete list of
  what can be done with a diagram.
- **When the keys close a sheet or a dialog, the focus goes back.** A sheet gives it to the button
  that owns it, and a dialog to where it was before the card took it. Until 13 December both let it
  fall to the page as soon as the focus was on one of their rows: the rows were gone with them, and
  the next Tab began again at the top of the document. When a press of the pointer closes one, the
  focus stays where the press put it. A row taken out of the page still counts as focused for a
  moment, and so does the card, and both are read as nowhere. Where the focus was is read by the
  dialog only the first time its effect runs, since in development the effect is tried again with
  the card itself focused. Both run only in a page: they are seen by pressing the keys, and no test
  holds them.

### Rules

- **The question about read traffic is asked of every store a service reads, and of a store of
  files as of a database.** It used to go quiet as soon as any cache was beside the reading service.
  When the same twenty systems were drawn a second time, that silenced twelve stores in seven
  drawings, and in eight of the twelve the cache took none of their reads: it held the keys that stop
  a request going through twice, or counters, or a live position index. So a cache beside a reader
  no longer settles it. Where every service that reads a store has a cache beside it, the question
  is Info and says that nothing shows which of its reads the cache takes; otherwise it is Consider.
  Six drawers had moved a store of files to the file store block, as the tool now asks, and found
  that its question about read traffic had gone with it, so the rule asks of both kinds of store.
- **The core rules treat a pack block as the block it extends.** A patient record store is asked
  about replicas.
- **An empty timeout is not a decision to wait for good.** A new connection has none chosen, and
  `no-timeout` used to raise a high question about it, so a first diagram came out covered in
  alarms. Now the same question is gentle while no timeout has been chosen, with a word on what to
  do, and firm only at 0, which says there is none on purpose. For that, `raise` takes a strength
  and words of its own for some of what a rule is worried about. The question stays the rule's own,
  so a question put aside stays put aside. A diagram saved with a timeout of 0, which was quiet
  before, is asked about firmly now.
- **`no-timeout` asks nothing of a line that starts outside the system**: at a person, at a client
  app, or at an external system run by someone else. The question is about what piles up behind the
  caller, and nothing of the system waits behind what is outside it. In a payments drawing, all four
  questions marked as noise were about another company's server calling in. Nor is it asked of one a
  load balancer makes, which waits on its own settings that the connection does not carry. A system
  we run ourselves, drawn as external, is asked about, and so is what a service calls.
- **A job's line is not asked firmly about hanging.** A run that reads its input to the end waits
  for good on purpose, and nothing waits behind it. Of the five such firm questions in the second
  drawings, four were marked noise; of the nine gentle ones, on lines with no timeout chosen, none
  were. So at 0 a job's line is left alone, and while no timeout has been chosen it is asked gently.
- **A stream is asked about stalling.** `stream` says that nothing waits for an answer, so the
  question about hanging passes it by, and nothing at all was asked of a stream. Three drawers named
  one that stops sending without closing as the failure they most wanted asked about: a page that
  spins with no answer, a tab that quietly stops updating, a model's tokens that stop between
  chunks. `stream-stalls` asks "What happens when this stream stalls?" of a stream with a service
  or a job at one end, gently while no timeout has been chosen and firmly at 0, as with a call. On a
  stream the timeout says how long it may send nothing.
- **The rules ask about the interactions that wait, and read neither a note nor a connection drawn
  to one.** `no-timeout` asks about `call`, `reads`, `writes`, `read-write` and `uses`. For
  `db-no-cache`, a connection that says `reads` or `read-write` is the plain question; one that says
  only `call` counts as a read, since it may read; one that only writes is left out. `node` in a
  rule's `appliesTo` names every block that is neither a group nor a note, and inside `evaluate`
  the `nodes` and `edges` of the context hold neither a note nor a connection drawn to one.
- **A property that leaves something open is read by a question.** Before twenty systems were
  drawn, `stateless`, `backups`, `ttlSeconds`, `deadLetter` and `consumers` were written on blocks
  and read by nothing, and a cache or a queue was asked nothing at all. Ten questions were added:
  one for each of those, one for a cache with one instance, and one each for a file store with one
  copy, a job that cannot start again, a job nobody is told about, and a retried connection that
  may go through twice. Two properties are still read by nothing, `autoscaling` on a service and
  `instances` on a load balancer: each says how a design is built, and no drawing showed a question
  that needed it. The README lists every question with its condition.
- **A store that can be made again is not asked how it is restored.** A database has always had
  `stateful`, which nothing read, labelled "Stateful". Seven of the second drawings held a search
  index, scores or live traffic that was asked how it is brought back after a mistake, with a reason
  true only of data that cannot be remade. The property is labelled "Cannot be made again" now, and
  a database without it says "can be made again" under its name. Two rules read it: a store that
  can be made again is not asked about backups, and with one replica it is asked Consider, not High,
  about the time the system goes without it.
- **A question waits until its subject is in use.** A cache, a queue or a job that nothing is joined
  to has just been placed, or has been forgotten, and is left alone. A queue is asked about taking
  only when a service or a job takes from it: a change stream that hands to a store is not a queue
  with consumers, to the question about a consumer.
- **A database with no backups said is asked about them at any number of replicas.** The question
  was first written to wait until there was more than one replica, so that a new database was not
  asked two things at once. A single copy with no backup is the worse case, and is not hidden behind
  the other question.
- **A service nothing calls is asked about its one instance, gently.** The question used to need
  something to arrive, so a worker that a queue fed, or a service started by a clock, was never
  asked. Now anything joined to it is enough. The reason says that nothing in the diagram calls it,
  and the suggestion names the job block. It is Consider and not High, since nobody gets errors
  while it is down. A queue that hands to a service is not a caller: it was counted as one, so a
  worker with one instance was asked firmly, with a reason about every caller seeing errors, though
  nobody calls it. A service that keeps state is told apart at one instance too: the reason then
  says a replacement starts without it, and with more than one instance the question is about where
  the state goes.
- **The only copy of a service that keeps state is given advice of its own, since 13 December.**
  It used to be told, as a service without state is, to run at least two instances. A second copy of
  a service that keeps state is no answer until its state reaches that copy and the two are kept
  from both being active: on the live site a matching engine drawn with one instance was told only
  to run at least two. The question stays the rule's own, so one put aside stays put aside. The
  advice asks for the three things a second copy needs: how the state is replicated, who takes over,
  and how two active copies are prevented. One that nothing calls is told the same, and still that
  work which ends is drawn as a job. With a second copy, the question about where the state goes is
  asked, as before.
- **A client app that only reads a store is asked gently.** The question about a client reaching a
  store was asked as firmly of a line that only reads a database as of one that writes to it. A
  second look at the site, before it was called ready, drew a BI dashboard reading a warehouse and
  was told at High to put a service in front of it. That is a false alarm: reading a warehouse
  directly is what a dashboard is for. Now a line from a client app that only reads is Consider,
  with a reason that says a dashboard or a report may be meant to read the store directly, and that
  the read still goes around every check; and with a suggestion that the store itself keep who may
  connect and what each one may read. The question stays High where the client app writes, where
  the line does not say what it does, which is how a write is left, and for a person's line: a
  person reaches a store through some app that is not drawn, and nothing says it only reads. Where
  the database can be made again, being built from other data, a read spoils nothing that is kept,
  so the question is asked only as information, about who may read. A write to such a database is
  asked firmly, as any write is. A store of files keeps its own gentler words, and a cache a client
  only reads is asked nothing.
- **A block drawn under one name in more than one region is asked what moves traffic to the
  standby.** From the second plan, task 0.4. Blocks with one name, each in a region, are one thing
  drawn more than once: the app gives a new block a name of its own, so one name on two is said on
  purpose. The question is Consider, since the design has a standby and what is open is how the work
  is moved. It is asked where a load balancer is drawn in front of both as well, since that says
  where work may go, and not how, nor how fast, it is moved when a region is down. A copy outside
  every region is not one, and two in one region are not.
- **A store joined to one in another region is asked how much is lost when one takes over.** From
  the second plan, task 0.4, with the question before it. It is asked of the line, whatever the
  line says: a store is joined to another to copy what it holds, and whether that is a write, a
  pull or a stream of changes is the same loss when a region fails. A cache at either end is left
  out, since what it holds is made again, and so is a store outside every region, since there is no
  other region to take over. The suggestion names both decisions: how much may be lost, and that
  only one of the two takes writes at a time.
- **Nothing is asked about the inside of one program, unless a rule says it asks about it.** From the
  design of the Component design pack. A line that depends on something or implements it, and a line
  between two blocks of a pack for the inside of a program, whatever it says, are left out of every
  rule but one written with `inside: true`, as a stand-in is. A line has no timeout, no retries and no
  instances to decide when it never leaves one process. The rule goes by what a question is asked
  about. A rule that is set off by a line and asks about a block needs no flag, so no rule of the core
  pack is changed, and none of them asks a component's call about hanging, about retries or about a
  time budget. A line joined to a stand-in is not a stand-in, and is asked about as any line is.
- **A retried connection is asked whether it is safe to repeat**, unless it is a read or a take. On
  the drawings as they were first made it was the most asked question of all: fourteen findings in
  the order saga, on the lines that retry a charge, a reservation or a refund. They share one card.

#### The numbers, the door and the tenants, since 14 December

- **Four numbers, each empty until it is given (spec 14).** A block can say the requests a second
  it is sized for, the gigabytes it holds, and how much of the year it is up to three decimals; a
  connection can say what it takes at the 99th percentile, everything it waits for included. They
  sit in the inspector under **Numbers**, after the block's or the connection's own fields, and
  nothing is stored until one is given, as with safe to repeat. The canvas and the picture are
  unchanged: no number is written on a block. Where no pack is active to name a type, the label of
  the type is said in words from its own name.
- **A chain of latency targets is asked once, naming the longest path.** Only a call that waits is
  followed, and only the targets that are given are added, so a path is asked about only when the
  numbers known already exceed: it cannot be asked by mistake. The question itself stays the rule's
  own, so a question put aside stays put aside; the amounts are said in what is read of it.
- **"Ten times read traffic" says the store's own number where it gives one**, in what is read of
  the question, at the strength it had. The question's words stay, for the sake of the ones put
  aside.
- **The door questions.** Who a block lets in — anyone, a signed-in account, the system only — is
  empty until it is decided. Where a person or a client app reaches a block directly and nothing
  says, the review asks gently who is allowed; where the block takes the system only, it asks how
  the outside reaches it; and a store that says anyone may call it is asked what stops a stranger
  writing. The person's own app is not a door, and neither is a system run by someone else; and a
  block inside one program is not asked, for the person is using the program from within.
- **The tenants.** A store can say whether it holds one tenant or many. Where several services
  write a multi-tenant store, the review asks how one tenant's data stays apart from another's;
  where several write and the tenancy is unsaid, it asks which the store is — a follow-up, so a
  shared store is not left unasked because nobody has drawn a tenant on it yet.
- **A decided number leads to what it decides.** Where the rate reaching a writer is given and the
  size of the store it writes is not, the review asks how much data the store holds in time.
- **The timeout, the retries and the breaker are offered only on a call that waits.** A line that
  only sends or takes, and a person's use of their own app, wait for nothing, so nothing about
  waiting is decided on them; how it is carried and whether arriving twice does the same stay, for
  they are said of the messages themselves. A stream keeps its timeout, which says how long it may
  send nothing, and is no longer offered the retries and the breaker. The rules that read those
  fields are unchanged: a file that says them anyway is still read.
### Challenges

- **A question put aside still counts as asked, so it never clears a goal on its own.** The check
  includes the questions that were put aside. Putting a question aside is a way to set it down for
  now, not an answer to it: a challenge is cleared by changing the design, and a drawing that has
  its questions in a pile of things to look at later has not finished. The same reading is what the
  review means by a put aside question: it is still there to be brought back.
- **A goal is met once its rule only asks gently.** Some rules go on asking softly even where the
  design has answered them: "what happens at ten times read traffic?" is still asked, gently, of a
  database that a service reads through a cache, to say check that the cache takes these reads. A
  goal that waited for the rule to fall silent would teach that a service with a cache never reads
  its database, where the usual setup reads it on every miss. So a quiet goal is met when what is
  left of the rule's asking is its gentlest voice: an Info question, from a rule that speaks more
  strongly elsewhere. A rule that speaks only at Info, such as the one about a cache's copies, is
  never gentle about what it asks, so its question counts like any other.
- **Some goals ask for what must stay in the drawing, so that taking the subject away does not
  clear the challenge.** A has goal waits for a block of a kind, or a connection between two kinds,
  and it is what keeps the lesson in the drawing while the quiet goals do their work. A challenge
  about safe retries cannot be cleared by taking the retries away or the connection away; one about
  caching cannot be cleared by deleting the database and drawing only a cache. Without them, every
  quiet goal is met the moment the blocks are deleted, since no rule has anything left to ask.
- **Which challenges were cleared is kept with the other preferences, not in the diagram.** It is
  about the person, not the drawing: the same file can be downloaded, shared and opened by someone
  else, and it says what the system is, not who has worked on it. The mark travels with the
  browser, as the theme and the panels do. Undoing a change after a challenge is cleared shows its
  goals as Not yet again, and the mark stays: going back to look at a design does not unlearn it.

### Packs

- **A pack is a TypeScript file that exports `manifest`, not a JSON file.** Rules can be TypeScript
  functions, and the manifest is type-checked.
- **"A third-party pack added as a file works without any change to the core code" means a new
  folder under `src/packs/`.** The same section of the brief rules out loading packs from files or
  URLs, so this is the only reading that satisfies both.
- **A pack loads the first time it is needed, not only when it is switched on.** The menu has to
  list the packs before anyone can switch one on. Each is a small file of its own in the build.
- **Switching a pack on does not edit existing blocks.** Every property reads as "what is stored,
  or else its default".
- **A property appears once on a form, where it is first defined**, so a pack cannot put a second
  control for a core property there.
- **`author` and `licence` are part of the manifest and are not shown in the app.**
- **A new diagram starts with the core pack alone.** "New with the same packs" in the diagrams list
  starts one with the packs that are on. An example is opened with the packs it was drawn with.
- **Core has a block for a user**: a person who uses the system, outside it and with nothing of its
  own to be asked about. Every system has someone who uses it, and without a block for them the
  first connection of a diagram had nowhere to start. With a user selected, the blocks panel
  suggests a client app, then a load balancer and then a service, so a first diagram draws itself
  from the person inwards.
- **Core has three more blocks: a client app, a job and a file store.** Twelve of twenty drawings
  had a program on the user's own device, drawn as a service and asked what happens when its
  instance dies. Eight had work that starts from a clock and ends. Six had a store of files, drawn
  as a database and asked about a primary. A client app is outside the system as a person is, with
  no properties of its own. A job is not a service: it says whether a run can start again and
  whether someone is told, and nothing about instances. A file store is not a database to the rules:
  it has copies, and whether all of it can be made again.
- **"Likely next" is offered after every block, and a suggestion says what the new line does.** It
  used to be offered only while a person was selected, so every line after the first was joined by
  hand, and one to a queue said it called. A pack's own kind of a suggested block counts: a line
  drawn to a Pub/Sub topic says it sends, because a topic is a queue.
- **A suggestion's reason is read whole in the blocks panel.** The panel gives it two lines of about
  22 characters, and the reasons ran to 71. Twenty-one of the forty-four suggestions in the two packs
  were cut off with "…", ten of them from before this work. Each is 45 characters or fewer now, and
  where the panel is narrower, below 980, the reason takes three lines: there two lines cut even a
  reason of 37 characters.
- **The parts of one program are a pack of their own, Component design, and not more blocks of core.**
  Every block was something deployed, so a program drawn in parts was asked about instances and
  timeouts for what runs in one process. The pack has the five blocks plan 2 names: component,
  interface, adapter, domain model and in-memory state. None is a kind of a core block, so no rule
  of the core pack asks about one. All five are tagged `in-process`, and a line between two of them
  runs inside one process whatever it says: it is offered only what it does. The way in is the one
  every block has to another diagram, and the pack offers the four layers of a layered program as
  bands across the canvas. It is the component level of C4, and it comes before the levels above it.
- **The pack asks six questions, each about one thing that goes wrong inside a program.** What breaks
  a circle of dependencies; what a layer needs from the one below it; what takes some of these off a
  component; what going out from a component leaves out; what happens when two components write one
  in-memory state; and what in the diagram takes a stand-in that nothing is joined to. Each is asked
  of the thing it is about, with a reason that says what was drawn: the blocks of the circle and the
  way it goes round, the two layers, the things depended on, where the component goes out to. Going
  out, and a stand-in joined to nothing, are said at Info. Both point at something to settle rather
  than at something wrong, and the last is asked only once a diagram has a component.
- **A component has too many dependencies at more than seven.** The owner handed the number to the
  builder. Seven is a number structured design has long used for the most a part should deal with
  directly. It is counted by a component's own lines, each thing once, and a line that sends or
  streams is not one. On the coding agent the agent loop depends on eleven and every other component
  on two at most, so seven asks about the loop and about nothing else. Eight, or ten, would ask the
  same.
- **The layer question is asked of any line from a layer to one that comes after it, the next layer
  included.** The plan said "a layer depending on a layer above it, for example domain on
  infrastructure". A drawing cannot say which layer is above which, so the design wrote it as the
  order of the diagram's own layers, and gave no exception for the next one. The cost is that a
  drawing in the more usual style, with the screen depending on the flow and the flow on the price
  list, is asked of each of those lines. The sample is drawn with each layer's needs as an interface
  of its own, which is the drawing the question asks for.
- **A pack's sample diagram is listed wherever a diagram is started from**: the Examples button, the
  diagrams list, the Packs menu and an empty canvas. Packs that are switched off are listed too.

### The healthcare pack

- **A second block, "Model or analytics"**, besides the patient record store the brief names. Its
  tenth rule needs a model block to point at.
- **How a rule knows data is personal.** A block holds personal data when its `dataClass` is
  `personal` or `sensitiveHealth`. A connection carries personal data when its `dataCarried` lists a
  personal class, or when that list is empty and the block it comes from holds personal data. An
  empty list means "not decided yet". Listing "No personal data" or "Anonymised" says plainly that
  nothing personal crosses.
- **A block holds health data if its own `dataClass` says so, or if a connection carrying health
  data feeds it.** The last two rules ask about such blocks.
- **The rule about access control and audit logging asks when either is off.**
- **Defaults are the careful ones.** Every yes/no property starts switched off, the data class is
  "No personal data", the consent basis is "Not decided" and no retention period is set. The pack is
  quiet until a block or a connection is marked as holding personal data.
- **References are for orientation.** They name the DPDP Act 2023 and a topic, and no clause, because
  clause numbers should come from legal. Each says to confirm with legal. The tenth rule has no
  standard reference yet, and says so.

### The GCP data lake pack

- **Its parts are TypeScript files, one per part, not JSON.** `palette.ts`, `rules.ts`, `starters.ts` (the
  layers, the suggestions and the pieces), `example.ts` and `manifest.ts`. They are type-checked, and the
  same checks look at them again when the pack loads. The specification left this open and showed JSON.
- **Three service names are not what the specification lists.** Checked on 5 December 2026: Google's
  governance product is now Knowledge Catalog (Dataplex was renamed Dataplex Universal Catalog and then
  this), so the block is called that and says what it was. Composer's documentation is now titled
  Managed Service for Apache Airflow; the block keeps the name Cloud Composer and mentions the other.
  Data Catalog was discontinued on 30 January 2026 and is left out. BigLake was renamed Lakehouse for
  Apache Iceberg and is left out too, as the specification marks it optional. Every other name and
  behaviour is as the documentation had it in December 2026 and should be confirmed before a talk. The
  pack's notice in the review panel says so.
- **The icons are neutral ones from the open icon library, not Google Cloud's.** Whether official icons
  may be used is an open question in the specification. Cloud Composer's is a path through points, for
  the workflows it orchestrates: a music note stood there at first, read as a joke about its name. The
  load balancer's, in core, is a hub with the copies it spreads what arrives over.
- **Each block stands in for the core block it behaves like.** The five sources extend the external
  system; Pub/Sub extends the queue; Dataflow, Dataproc, Cloud Composer and the API or application extend
  the service; Cloud Storage, BigQuery and Bigtable extend the database. So core asks its questions about
  them too. Bigtable is left as a single cluster, which makes the question about the primary a fair one;
  BigQuery is replicated by design.
- **A block can state the line under its name** (`summary` on its palette entry, such as
  `"{location} · {storageClass}"`). A part naming a property that is not set goes as a whole. Without it a
  pack block showed the line of the block it extends, which for Cloud Storage read "3 replicas · backups".
- **A zone is a group, so Cloud Storage has no "zone" property**, as the specification's table lists one.
  Instead the pack adds Owner, Data classification, Retention and Quality expectation to every group.
- **Two questions go by a zone's name**, because a zone is only a group of kind "zone": raw, landing,
  bronze and staging on the way in; consumption, serving, production and gold on the way out.
- **The governance layer is a band across the top**, so it spans all five stage columns.
- **`dataClass` is not defined again.** It belongs to the healthcare pack, and two definitions with
  different options would confuse its rules.
- **Connections get a Pattern** (Batch or Streaming) from the pack.
- **Suggestions that start from what a block does also reach plain core blocks.** With the pack on, a core
  database is offered IAM and Cloud KMS, as any store is.
- **The sample leaves a few things undecided on purpose** (an owner, a retention period, a dead-letter
  topic, who starts one transform, where two buckets' keys are held), so that its review has questions
  to show: five of this pack's, and two of core's.
- **The pack asks nothing about a dead letter of its own.** A topic is a queue to the rules, so when
  core gained a question about a message that keeps failing, the pack's own question about it became
  a second card about the same block, and was taken out. Core's question is asked of the sample's
  topic, and so is its question about the orchestrator, which runs as one instance.
- **The sample is laid out to be read at a glance, and tests hold it to that.** Each layer is a column
  of blocks one width, 120 from the next. The steps of the main path each have a row of their own, so
  that the line between two of them is straight, and a line that turns does so once, in the gap between
  two columns. No line crosses another or passes over a block, and every block has room for all its
  words. To get there the sample has four connections and one block fewer than at first. The lines from
  Cloud KMS, IAM and Knowledge Catalog to the warehouse could only be drawn across the lake, so they are
  gone, and the steps of two scenarios that travelled IAM's line light the two blocks instead. Cloud
  Scheduler and its line back to Storage Transfer Service went the same way, since that line would have
  crossed the lake too. Governance is a band with nothing joined to it: it covers everything, and a line
  to each block would be the busiest thing on the canvas. The warehouse is 120 tall, so that five
  connections attach to it a link's width apart.

### The look as a system

The rule of the pass made on 12 December: the look comes from `tokens.css` and from a few scales, and a test holds the sheets to them. What each scale holds is in [the design system](design-system.md).

- **The look is a system, held by a test.** Colour, radius, shadow and duration were already tokens, and the sheets took them from there. Space, weight, the space between lines, the height of a control, what lies over what and the width of a window were chosen rule by rule: 632 spaces in 40 sizes, none of them a token. `src/styles/system.test.ts` now reads the sheets as text and finds a value written by hand. One that must stay a number is listed in the test with its reason: ten today, which are the lines the model measures on the canvas, the white of a switch's knob, and three offsets with nothing behind them to take a token from.
- **Space is on steps of two pixels, then of four.** Nine lengths in ten were already on an even number of pixels, and six in ten on a multiple of four, so a grid of four would have moved most of the interface by two pixels to no purpose. The odd lengths went to the even one that is a multiple of four, or were written as what they are made of: the indent under a step is its number and the gap after it, and the height a message stands at is the status bar, the bar for a selection and the air above it. What changed on screen is a pixel here and there.
- **Four weights, and nothing between two of them.** The sheets asked for 550 and 650 in fourteen places. A font that lacks a weight draws the nearest it has, so on Windows those were already 600 and 700, and what was designed as one look was two. Each went to one or the other: titles to bold, names to semibold, and the way back through diagrams, which is read second, to medium. A picture an export draws follows the canvas.
- **Three ways of spacing lines.** There were seven proportions and five heights in pixels. Now a badge or a key has none, a title or a question has them close, and everything else has the body's own. The heights in pixels on the canvas stay, because the model measures them.
- **A control is 24, 28 or 32 tall.** Controls came in five heights between 24 and 32, two pixels apart, which read as accidents rather than as a choice. The strip of tabs is as tall as before, with tabs of 28 and more air around them. Chips, options and the choices of a list went from 26 to 28, and so did a name written in place and a row of the block's menu, from 30. The name of the diagram went from 30 to 32, as tall as the buttons beside it.
- **An icon is 12, 14 or 16, and 18 on show.** Fifteen was the most used size, in 36 of 101 places, beside 13 and 14. An icon in the usual button is 16, in a small one 14, beside the small words of a hint 12. The marks on a block on the canvas stay at 10: they are part of the drawing.
- **What lies over what is named.** There were fourteen numbers for it, nine of them used once. Now each sort of thing has a layer of its own, counted in tens.
- **The width of a window is asked about in one way.** Four widths, each written as the width the window is below: `(width < 980px)`. Two of them had been written as the pixel below (899 and 979), and 980 had been written both ways, so at exactly 980 the panels were slim and the bar did not wrap.
- **What the canvas measures stays a number.** The blocks, groups, notes, connections and bands are measured in the model before they are drawn, and a test holds the sizes together. A length there is not put on a step.
- **Found while looking at the result: the key of an exported picture wrote one meaning of a line over the other.** The key set its entries in columns 200 wide, and the two meanings are about 260 and 250 wide, so a diagram with both kinds of connection had one written over the other in every picture exported from it. A part whose entries are sentences now has columns as wide as the longest, and a second entry goes under the first where there is not room for two. A test measures the distance between the two, and failed first.
- **Found the same way, in the pictures made for the evaluation: a title of the key was written over the first row under it.** "BLOCKS" over the first kind of block, "LINES" over what a line means, in every picture exported with the key since the key was made. A title drew its line and the rows started on the same one. A title has a line of its own now, and a test holds the first thing under it a row below.
- **The count on the pill that starts a talk stands on the pill's strong shade, and a test works
  out its contrast from the tokens.** The count is a chip on the pill, shown when a diagram has
  more than one scenario. The chip was a tint of the words' own colour, which stands towards the
  words in every theme: the count read at 3.0:1 in the light theme, 4.33:1 in the dark and 4.39:1
  in the projector, where 4.5:1 is the least for words that small. The strong shade stands away
  from the words in every theme (deeper in the light and projector themes, lighter in the dark
  one), and the count reads at 4.77:1, 7.09:1 and 8.12:1. The chip is as quiet against the pill
  as it was. The test reads the colours of each theme from `tokens.css`, and holds the words of
  the pill to the same least.

### The site

- **The site is published from this repository, by the check itself.** `.github/workflows/ci.yml`
  checks every push and pull request, and after a push to `main` publishes what it checked. So
  app.sruja.ai is always a build that passed, and nothing is needed outside the repository: no
  second one to hold what was built, and no step that is not in the workflow.
- **The app is at `https://app.sruja.ai`**, published from this repository. The older address
  `https://sruja-ai.github.io/sruja/` leads there.
  Turnstile is made for `sruja.ai`, which covers its subdomains.
- **The home page is at `https://sruja.ai`**, apart from the app, since 27 December 2026. New visitors met an empty
  editor that did not say what Sruja is. The page is in `site/` and is served by Firebase Hosting.
  CI publishes it with the app (`docs/app-hosting.md`). It loads nothing from other sites, because diagrams saved before the move are still in browsers' storage under that address.
- **Firebase Hosting serves the app and the home page**, since 27 December 2026. GitHub Pages, which served the app before,
  cannot send security headers, and its terms rule out running a commercial service. The setup, and how to go back to an
  earlier version, are in `docs/app-hosting.md`. The content security policy in `firebase.json` leaves out
  `frame-ancestors`, because the app allows for being embedded.
- **One site, and no staging site.** The owner's call, on 12 December: an app this size does not
  carry two environments. `main` is what is live, and a pull request is where a change is looked
  at before it gets there.
- **The page finds its files by a path relative to itself** (`base: './'` in `vite.config.ts`). One
  build is then served from app.sruja.ai, from the repository's own address, which leads there, and
  from any folder a copy of it is put in.
- **An address with nothing at it gets a page of its own.** The app has one page, at the root, and
  no addresses of its own: everything is done there. Firebase Hosting shows `public/404.html` for any
  other address, which says so and leads back to the start.

### Tooling

- **TypeScript 7.0.2, the native compiler, worked without the fallback to 6.x.**
- **oxlint instead of ESLint.** `typescript-eslint` declares support for TypeScript `>=4.8.4
  <6.1.0`, which leaves out 7.
- **Named exports only, and `.ts` and `.tsx` written out in relative imports.** Both are enforced.
- **`src/model/schema.json` is generated** from the core pack. A test fails when it is out of date.
- **In development only, saving a file under `state/`, `model/`, `rules/` or `packs/` reloads the
  page.** Hot reload otherwise kept an old copy of the store alive, and undo stopped working until
  the page was reloaded.
- **The schema validator and each optional pack are files of their own**, fetched only when needed,
  so neither is in the first load.
- **In a production build, each library is a file of its own**: React, the canvas library and the
  icon library (`codeSplitting.groups` in `vite.config.ts`). They change only when their versions
  do, so a browser keeps the one it already has when the app itself is put out again. All of it used
  to be one file of 709 kB, which the build warned about; the largest is now 249 kB.
- **The build leaves out the bundler's note about an instruction at the top of a library's file.**
  The canvas library and the icon library start their files with "use client", and the canvas
  library brings along a runtime that starts with "use no memo". Both are read only by tools this
  project does not run: a server that separates its components from the rest, and the React
  Compiler. The same note about a file of this project is still printed.
- **While developing, the three stores can be read in the browser console at `window.sruja`**
  (`diagram`, `diagrams`, `ui`), and `window.sruja.overlaps()` lists the blocks that sit on top of each
  other, so an agent that writes a diagram file can check its own layout. A production build leaves
  it out.
- **The theme is held together by a test.** `src/styles/tokens.test.ts` reads `tokens.css` and the
  style sheets: every theme defines the same colours; whatever carries words reads at 4.5:1 or
  better on what is behind it, on each of the four surfaces; a connection's line is 3:1 or better;
  and the two lightest greys (`--ink-400`, `--ink-300`) appear only on lines, icons and controls that
  cannot be used. Measured in the browser on 5 December 2026: 45 views across the three themes,
  none below those thresholds.
- **The test runner is told not to blank style sheets imported as raw text** (`test.css.include` in
  `vite.config.ts`). It handed them back empty, so the wording guard had been checking only the
  scripts. Both guards now also make sure no file was read as nothing.
- **The test runner and the linter leave `.claude/` alone.** Another copy of the project can sit
  under `.claude/worktrees`, and its tests ran with the project's own: the suite read as 111 files
  and 1355 tests where there were 58 and 741.
- **No formatter is configured.** Linting is oxlint; formatting is left to the editor.
- **`playwright` is a development dependency, for one smoke test in WebKit.** WebKit is the engine of
  Safari, and three faults were found in it on 14 December that Chromium does not show
  ([Phones, touch and Safari](#phones-touch-and-safari)). `scripts/smoke-webkit.mjs` opens what was
  built in it, on a laptop and on a touched phone; CI runs it as its own job in each browser — WebKit, Chromium and Firefox — and nothing is
  published until it has passed. The test runner is a script and not Playwright's own, since the unit
  tests have theirs. None of it is in the app.

### Navigate the whole system (spec 19)

- **A diagram's owner is the owners its blocks name.** The peek card's owner line joins the About owners named in the diagram beneath, in block order, once each; a diagram whose blocks name none shows no owner. Nothing new is stored: the line is read from the model each time the card is drawn.
- **The peek keeps its 400 ms rest, and the margins are timed on a development build.** The spec's done-when, "appears within 400 ms", is read as "visible right when the rest elapses": the card is not asked to arrive before the 400 ms it rests for, so the timed margin for the peek is 700 ms from the hover's start — the rest included. `smoke:perf` builds with `--minify false` (a development build, which hides none of the cost the margins speak of) and, at 300 blocks, holds the level move under 300 ms and the peek to that 700 ms; each measure is given one retry, on a fresh page, at the same margin, for CI noise. The margins are never loosened.
- **Recording across levels writes back to the home diagram rather than introducing a cross-diagram undo stack.** When a user clicks a block's marker while recording, `recordingContext` remembers the home diagram and flow, enters the child diagram with `keepRecording`, and saves each recorded step directly onto the home model's stored copy with `"diagram": "<id>"`. Pressing **Back up** sets `"out": true` on the leaving step if needed and steps back up.
- **Cross-level sequence views group participants into contiguous diagram bands.** `sequenceOf(..., scope)` orders lifelines by diagram in order of first appearance and scopes child-diagram keys (`${diagramId}:${blockId}`) so homonymous block ids across diagrams never collide, while keeping single-diagram calls identical.
- **About, checked freshness, and optional rules stay local and zero-noise.** Empty `about` fields and empty `enabledRules` are omitted from JSON; `about` URLs are restricted to `http(s)` links and left out of exported images; `core-no-owner` uses `defaultOff: true` so existing drawings and the 20 evaluation systems keep their exact finding counts unless switched on in Packs.
- **Deployed readers run in the browser with no YAML dependency.** `src/io/deployed/yaml.ts` parses the YAML subset needed for `docker-compose.yml` and multi-document Kubernetes manifests in linear time (< 2 s for 500 resources). Matching is strictly by normalized name (tie-breaking by kind), never guessing renames; accepting differences calls `replace` once so the whole sync is one undo step.
- **The owner filter is chips: one choice at a glance, never a form, per the navigator UX design.** Replacing the `<select>` dropdown in `MapPanel` with a wrapping `.chips` group (**All** first, then sorted owners using `aria-pressed`) lets newcomers see every team in the system without opening a control, and clicking the active chip again returns to **All**.
- **Notices open where it changed: the landing is chosen at publish, kept with the version, and followed by every way in.** At publish, `landingBlockOf` picks a single block from `diffDesigns` (added, renamed, connection target, or new child diagram), sending no landing when nothing structural changed; `toTeamJson` packs team links as bundles even for a single diagram so every link carries its `diagrams[0].id` for `localIdOf` to map on open. The server stores plain-id landings on the link and version, includes `&d=&b=` on webhook links, and returns `landing` on head, history, version, and Watching answers; the app routes page links, Watching rows, the newer-version bar, and Version history through one `landAt` helper.
- **A link to one finding carries ids alone, and is offered only for what the published version asks (#1103).** The finding part of an exact-version link is `&d=<diagram>&r=<rule>&t=<target>`, the ids as the published file has them (`fileIdOf` on the way out, `localIdOf` on the way in) and the finding known as `findingKey` knows it; no question text, reason, note or key travels. A card offers the link only after the version itself has been read back and its rules run there (`src/panels/publishedFindings.ts`), so a change made to the copy since neither offers a link the version cannot answer nor withholds one it can; the `linkMadeAt` in the link is the service's, never one kept locally. That reading is made once for an account while the page lives, under the account, link, version and copy: a version does not change, and asking again on returning to the page costs no read (#1002 counts these); only a read that could not be made is tried again. A copy is bound to the link instance it came from, by the link's `linkMadeAt`, kept beside its origin without changing the `Origin` record every reader knows: a share's name can be given to a new link once the old one is stopped, and a copy of the old one must not be linked to the new one however well its findings match. A copy of one exact version is bound as the service confirms it at the opening; any other copy is bound by the first reading of its link in the page that opened or published it — the name was that page's own doing — and after a reload only a binding counts, so an origin never bound offers no link. No extra request is made for this: the publish stays one request, and the open asks what it asked. The reading, the link builder, the copy button and the landing are fetched on first use, through `lazyPart` where a component is, so the entry carries only the hook and the card's place for the button. On opening, `src/io/landFinding.ts` follows the #232 way: what the finding is about is selected and the review opens, and the review's own return landing puts the focus on the one card asking that finding, in whatever section it stands. The landing reaches a diagram of that opening alone: `startup.ts` hands it the diagrams the import just made, and a diagram is found among them by the id the version gave it, so a `d=` that names a diagram this browser kept, or a copy of an earlier opening, lands on nothing and says so, however well its questions match. (The older `&d=&b=` landing in `landAt` is unchanged.) A finding the version does not ask is said and nothing stands in for it: no other card, no other version, and never the latest in place of an exact one.

## 2027-01-02 — Walkthrough entry point

Library → Examples → Take the walkthrough starts the Orders example directly. This supersedes the earlier More → Learn → Walkthrough path. The editor offers guidance on examples and leaves personal diagrams free of walkthrough prompts.
