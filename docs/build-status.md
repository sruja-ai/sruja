# Where the build stands

Against the stories in [the delivery plan](spec/01-overview-and-delivery-plan.md):

| Story | State |
| --- | --- |
| 1.1 to 1.7: foundation, model, canvas, inspector, undo and saving, the rule engine, the questions panel | Built. |
| 1.8: polish and first use | Built. On a first visit with no saved diagram, the order example opens on the Review tab with a dismissible bar of four tips (adding a block, connecting two, Review, and playing a scenario where something goes wrong) and a button to start from a blank canvas. Putting the tips away is remembered in browser storage, and a returning visitor opens their own diagram. |
| 2.1 to 2.4 and 2.6: pack format, registry, palette and inspector from packs, the packs menu, the rule evaluator, the healthcare pack | Built. |
| 2.5: context-aware palette | Built. With one block selected the palette lists likely next blocks, with the reason, at the end of its list, after the categories, which stay where they are; clicking adds one beside and joined to the selected block. Not at the top, as the specification says of the blocks used lately: [the decisions](decisions.md#panels) say why. |
| 2.7: contributor guide | Partly. "Add a pack" above is the guide. There is no template folder and no command that checks a pack. |
| 2.8: review comments | Not built. |
| 3.1 to 3.5: flows, presentation mode, failure variants, export and sharing | Built: the Flows tab, recording by clicking blocks, variants, presenting in full screen, and the diagram export (SVG, PNG, Mermaid). A share link is built (see the row for 12 December below), and since 14 December a link with `&present=1` opens straight into a talk, in the window: to an example, or to a shared diagram. Also since 14 December: an example opens from a link, `?example=<id>`, among them each of the twenty drawings of the evaluation. Not built: a standalone HTML file of a flow. |
| G.1: groups and layers | Built. Groups: drag in and out, wrap a selection, kinds, the group inspector, and a question before the contents of a group are deleted. Layers: bands, the Layers tab, a highlight, the inspector field. Not done: bands in exported pictures, and a link that crosses between layers marked for the rules. |
| G.2: the GCP data lake palette | Built: 24 blocks, a starter with three zones, six layers, suggestions, six questions and a sample diagram. |
| G.3: the data lake sample diagram and flows | Built. The sample opens in one click and carries five scenarios, one for when the pipeline stops. |
| On request, 13 December: the Component design pack, for the inside of one program | Built, one pull request for each change: a connection can say it depends on something or implements it; nothing is asked about a line inside one program unless a rule asks; the pack's five blocks, four layers and likely next; its six questions; the coding agent drawn again with it, asked 14 questions where it was asked 38; and a sample diagram, the inside of a booking service, with a circle and a layer reaching below it drawn wrong on purpose. |
| G.4: the UX baseline | Mostly built. What is left is in the list below. |
| G.5: collapse, expand and drill-down | Drill-down is built, by another way than the specification's collapse and expand: a block or a group opens another diagram, laid out by a person (see L.2 to L.5 below). Collapse and expand in place are not built, and are not planned: nothing in the canvas moves its neighbours. |
| Optional JSON policies | Not built. The specification does not schedule them. |
| On request, 5 December: blocks that sit on top of each other are found, outlined and moved apart | Built. Not in the specification. |
| On request, 5 December: the fixes asked for after testing across the four personas | Built: three critical bugs, seven improvements of impact, four of polish. |
| L.1 to L.7: modal expand of a section, linked diagrams, fold into a sub-diagram, presenting across diagrams, presenting aids, bundles ([spec 07](spec/07-linked-diagrams.md)) | Partly built, on 6 December, and differently from the spec in places: see [Another diagram](decisions.md#another-diagram). Built: L.2 a block or a group opens a saved diagram, from its marker or with `O`, with the way back in the header, the way back kept across a reload, and a missing target shown; L.3 the way back, which is a whole page and not a modal; L.4 moving a selection to a new diagram, which leaves one group that opens it and gives each outside block a stand-in there, not ports; L.5 a step that goes into another diagram, recorded by clicking the marker, and the presenter's return from it; L.7 a file of several diagrams. Not built: L.1 the section modal; a talk going deeper than one diagram; Tier 2. |
| On request, 7 December: a review of visual quality, code quality, ease of use, what a diagram can say and what it is like to draw one, agreed with a second reviewer | Built, ten changes: type around the canvas one step larger, with the type on the canvas held as it was; heavier connections in the projector theme; the count of open questions on a connection that has them; a mark on a block that has notes; layer bands that lie side by side, with names that are not written over each other; the reason under "Likely next" in two lines; zoom controls drawn like the tool dock; another icon for Cloud Composer; a user block in core, with no timeout question on a call a person makes; and a copy of the project under `.claude/` left out of the tests. Then three more, agreed the same way: an empty timeout is asked about gently, and only `0`, which says there is none on purpose, firmly; Download and Export are named buttons in the top bar; and a letter on its own always searches, the tools having moved to Shift and a letter. The reasons are in [the decisions](decisions.md). |
| The expression pass, agreed the same way on 7 December | Built: a connection says what it does and how it is carried, with a sentence in the inspector and the words on the line; a free note beside the blocks; and a legend, in an exported picture by default and on the canvas when asked for, leaving room in every fit. [The decisions](decisions.md) say why, including the three faults found only on screen: a key that was not a well-formed picture, a writing box that did not grow, and a note whose height lagged behind its width. |
| On request, 12 December: sharing by a link, with as little to run as possible | Built. One service in front of one private bucket, which keeps sealed bytes and cannot read them. Under More, Share makes a link, copies it, brings it up to date under the same link, and stops it. A link that is followed is opened as a new diagram before anything is shown. Tried in a browser against the service run on this machine, with Cloudflare's test pair for the check that a person is here; that found one fault, in how the check was asked for, and it is fixed. On 14 December the service moved to Google Cloud (Cloud Run + Cloud Storage + Firestore) for the long-term plan of accounts and team links; the Cloudflare Worker was never put out, so nothing was migrated. Accounts and team-only links are built (Firebase beside Drive; team links the server can read for one Workspace). It is still not put out: the owner-only steps are a copy-paste checklist in [sharing-deploy.md](sharing-deploy.md), beside [`server/README.md`](../server/README.md). While no service is named to the build, the app hides Share and says a diagram is kept in this browser only; verified on the site as it is now. [The decisions](decisions.md#sharing) say why it is as it is. Its security was reviewed on 13 December: [what holds, five faults found and fixed, and what is left for the owner](security/share-links.md). |
| On request, 12 December: draw real systems with the app and fix what it cannot say | Built, in commits of one change each. From the first drawings: a client app, a file store and a job; a connection can stream, be a use, and be said to be safe to repeat; "Likely next" after every block; ten new questions. From the second: read traffic asked of every store a service reads; a store that can be made again; a stalled stream; a job's line. Also a key of an exported picture that wrote its titles over its rows, found while making the evaluation's pictures. [The evaluation](evaluation/SUMMARY.md) has a report for each system, and the drawings are in `examples/`. |
| E.1 to E.3: draw real systems, fix, someone else draws ([spec 08](spec/08-evaluation.md)) | E.1 and E.2 done on 12 December, with twenty systems drawn from the command line: drawn once, the tool changed, drawn again, changed again, and judged a third time on what was new. Of the questions the drawings were asked, the share marked noise by whoever drew them fell from 43 per cent to 24 between the first and the second drawings, and stayed at 23 in the third pass. E.3 is not done: everyone who drew works with the builder, and no person has drawn any of the twenty. The materials for it are in [the outside-testing page](evaluation/outside-testing.md): a task of 30 minutes, a form and notes for whoever runs the sessions. No one has been through it yet. |
| On request, 7 December: a second review of the interface, by an agent that walked through it in a browser and was checked against the code by another | Built, fifteen changes: the best match of a search comes first; the view moves to show a block just added; messages stand above the bar for aligning; fits leave room for the small map; a selected dashed group has no second border; the Flows tab says what to do while recording; the blocks panel's search does not outlive its diagram or work unseen; a group's kind is written in an exported picture; the quick-add list ends on a row's edge; no question is counted while presenting; the mark of the end looks apart from the steps; the severity of a question sits level with the first line of its target; every form field has an id; and two icons. The reasons are in [the decisions](decisions.md). Four points from the same review are left for a design pass: see the list below. |
| On request, 7 December: a quieter interface, with nothing removed | Built, one commit for each change and `npm run check` green after each: the top bar kept six buttons until 13 December, and everything else is under More with its key beside it; no dock of tools on the canvas, the keys said in the status line; the small map off until it is switched on under More and remembered; one card for a question asked of several blocks, which opens to list them; messages go with their diagram, are never shown twice over, and are not on show while presenting; every diagram opens on the Review tab. The rule and each choice are in [the decisions](decisions.md#panels). Not done from the same brief, by its own leave: the simpler editor for a scenario step. |
| On request, 12 December: the look as a system | Built. Colour, radius, shadow and duration were already tokens. Space, weight, the space between lines, the height of a control, the size of an icon, what lies over what and the width of a window are scales now too, and `src/styles/system.test.ts` finds a value written by hand. The look is as it was, a pixel here and there. Found while looking at the result, and fixed: the key of an exported picture wrote one meaning of a line over the other. [The design system](design-system.md) says what each scale holds, and [the decisions](decisions.md#the-look-as-a-system) why. |
| On request, 12 December: the site published from this repository | Built. [sruja.ai](https://sruja.ai) is served by GitHub Pages from this repository alone: the workflow that checks every push and pull request publishes `main` as the site. There is one site and no staging site. [The decisions](decisions.md#the-site) say why. |
| On request, 12 and 13 December: the fix plan | Built, in fifteen pull requests of one change each. The review says why it asks nothing: the canvas is empty, nothing joins the blocks, the rules have no question for the drawing, or every question was put aside. Under every review it says what the rules do not check: capacity, security and access, and data correctness. Seven new questions: a load balancer on one instance; a client app, or a person, that reaches a store directly; calls that go round in a circle; a call that can outlast its caller; retries stacked on retries; a database that several services write to; and a service that writes to a store and then tells a queue. With them the twenty drawings of the evaluation ask 428 questions, where they asked 329, and the evaluation says which pass its numbers are from. Also: the blocks panel keeps its categories where they are, so two clicks on one spot do not add two kinds of block; a block too wide for the canvas is shown from its left edge; in a window under 1100 wide both panels start put away, and follow the window until one is shown or hidden by hand, while the count of questions in the status line opens the review whenever it is not on show, and a button in the top bar shows and hides the review panel; the words on a connection do not go under a block where the gap is narrow; and a question shows what it is about on the canvas while the review stays open, with its list of blocks still there on the way back to the Review tab. |
| On request, 12 and 13 December: a check of what had not been tried, before a release | Tried in a browser, and twelve changes, each its own pull request. Export: the background of a picture stopped above its key, and a picture could be narrower than its key. Scenarios and talks: after a reload the Flows tab could show a scenario whose steps did nothing; a chosen step and a recording stayed on when another diagram was opened; in a window under 980 wide a talk showed only its bar; and the hint in the bar was written over the scenario picker. Saving: in a browser set to keep nothing the app stayed on "Restoring your diagram…", and the message of a lost save was said once for as long as the app was open. The keyboard: with a block chosen the arrow keys on the tabs moved the block, so three tabs could not be reached; a chord held with Ctrl or Cmd changed the drawing behind a dialog; the keys closing a sheet or a dialog dropped the focus to the page; and the count on the pill that starts a talk stood under 4.5 to 1 in all three themes. Found sound: the GCP and healthcare packs, and SVG, Mermaid, PNG at two and three times, and a file saved and opened again. Measured, on a development build in a hidden Chrome: 300 blocks and 500 connections opened from a file are drawn and asked about in 0.39 seconds, and 1,000 blocks and 1,500 connections in 1.8; kept in the browser, they come up at start in 0.45 and 0.93 seconds; a scroll is answered at 60 frames a second at 300 blocks. What was found and left is in the list below. |
| On request, 13 December: the improvement plan, Phase 1, the canvas and the badges of questions | Built, in five pull requests of one change each. The view keeps the whole diagram on show as a panel opens or closes and as the window changes size, until it is moved by hand; `1` and the Fit View button bring that back, and the button now fits as the key does, with the app's room and not the canvas library's, which laid the top of a tall diagram under the play pill. In a window 1440 wide or narrower the blocks panel is a rail of icons while the review panel is open, and the button in its header brings the names back for that visit. A badge on a block or a connection lists its questions while the pointer rests on it or the keys hold it, and a press opens the review at those cards, marked for five seconds; in a card about several things the list opens and the row of that block or connection is the one marked. On the way: `+`, which on most keyboards comes with Shift, zooms in as the help sheet says, where it opened a quick add seeded with a plus. A tester's report on the live site was checked against the code: a first visit starts on an empty diagram and not on the example, a block added by clicking lands at the nearest clear place, a layer band is the bounds of its blocks, and the key to the diagram stays from one diagram to the next, all as designed; the search box staying filtered and Shift+L in a note could not be reproduced. Left to be chosen: the two links of a sample to a diagram it does not bring, and typing in a number field, which adds to what is there. Phases 2 to 4 are not built: they wait on the choices in designs 09, 11, 14 and 15. |
| On request, 14 December: the numbers of spec 14, access and tenancy, and nine rules that read them | Built, in one pull request. Four optional numbers — requests per second, data size in gigabytes, a latency target in milliseconds on a connection, an availability target to three decimals — and `access`, who a block lets in, and `tenancy` on a store. Each is empty until it is given, nothing stored while it is not, and none written on the canvas or in a picture. They sit in the inspector under Numbers, after the block’s or the connection’s own fields. Nine rules read what is given: the rate against one instance (gently where autoscaling is on), a chain of latency targets that promises more than its head — only calls that wait followed, only the targets given added, asked once and naming the longest path — an availability target on one copy, a door whose access is unsaid, a block that takes the system only reached from outside, a store open to anyone, a multi-tenant store written by several services, the tenancy unsaid where a store is shared, and the size of a store behind a decided rate. “Ten times read traffic” says the store’s own number where it gives one. The timeout, the retries and the breaker are offered only on a call that waits; a stream keeps its timeout and loses the retries and the breaker. The schema was written again (`npm run schema`), the file-format page says the keys, and the twenty drawings and the trap were asked with the new rules: the record is in [the evaluation](evaluation/numbers-rules.md), which also holds the one fault found (the door question asked of the person’s own app) and its fix. Done when: every new rule has passing and failing tests, and no drawing was asked about a number it had not given. |
| On request, 14 December: phones and Safari, before outside testers | Built. Under 600 wide a diagram is only looked at until **Edit diagram** is pressed: a drag pans, a pinch zooms, blocks cannot be moved by a slip, and the keys that would change the diagram are not read; **View only** goes back. Where a finger is the pointer every control is 44 on a side, on the canvas too, whatever the zoom. Under 600 each sheet of the bar is the window less a margin, the review is the window wide, a sheet that asks something is never taller than the window, and the name of the diagram is cut short to share a row with four buttons. Safari: a share request no longer needs `AbortSignal.timeout`; copying a link or Mermaid text falls back where the clipboard is refused; and a sheet is measured by `100dvh`. Found in WebKit, the engine of Safari, and fixed: the whole app stood 461 wide in a window 375 wide, with the right of the canvas cut off, because the bar's least width was taken as its name and its buttons together; the bar kept one row with the name under the buttons, since WebKit does not count the room between the two; and the review came out one pixel wide. A smoke test in WebKit now runs on every push (`npm run smoke:webkit`). Not done: a real iPhone was not in hand, so iOS itself was tried only as WebKit with a touch screen of 375 by 812; the blocks panel under 900 is still a rail of icons with no search; and a block cannot be joined to another by a drag on a phone, where the dot it starts from is 44 on the screen only around its own small ring. |
| Challenges ([spec 17](spec/17-challenges.md)), 14 December | Built: five challenges under More, each a small drawing of core alone to change until the review has nothing left to ask, with goals checked live against the rules, hints, a debrief that says what the change costs, and a Challenge tab opened first. A diagram names its challenge in the file, and the browser remembers which were cleared. Tried in a browser at 1440×900 and 1024×768, in the light and projector themes: all five cleared through the inspector, with the goals and the mark brought back by a reload, a download and an upload. [The decisions](decisions.md#challenges) say why goals count questions put aside, why one is met when its rule only asks gently, why some goals keep the subject in the drawing, and why progress lives with the preferences. |
| On request, 14 December: open a diagram from and save it back to a file elsewhere | Built: a `FileProvider` interface with local files via the browser's File System Access API (`Open a file…`, `Save to a file…`, Ctrl/Cmd+S saving back with conflict detection and lost-handle recovery) and Google Drive via Google Identity Services (`drive.file` scope only, in-memory tokens), Google Picker and Drive REST v3 (shown only when `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY` and `VITE_GOOGLE_APP_ID` are set). Diagrams menu layout checked in a browser at 1280×800 and 1920×1080; interactive Chrome OS file-picker round-trip and live Google Drive sign-in/Picker round-trip (with a test Google project in `.env.local`) left to try in Chrome. [The decisions](decisions.md#files-elsewhere) say why the browser stays first. |

What the specification asks for and the built parts do not have yet. All of it is in the UX
guidelines unless another section is named.

- **Canvas:** a toggle for the grid; snapping to other blocks' edges and
  centres, with guides, and a key that switches snapping off; hiding small labels at low zoom; a
  zoom menu; a waypoint added by dragging a connection; a connection's end dragged to another block;
  aspect lock while resizing.
- **Layout:** side panels that resize; a tab and a tool for comments; a group of most-used blocks,
  which now has no place on the bar and would go under More; the suggestions strip.
- **Questions:** an icon for each severity (today a word and a colour); a reason when a question is
  put aside; a cap on the markers; filtering by severity or pack. A question asked of several blocks
  is one card since 7 December; questions from different rules that read alike are not grouped.
- **A design pass on four points from the second review of the interface (7 December)**, to be
  agreed with the second reviewer as the rest was before any is built: connections that route
  around blocks, or waypoints dragged by hand and the side a connection leaves chosen by hand;
  layer band names that stay in view while the diagram is panned; more canvas on a laptop screen,
  between 1024 and 1280 pixels wide, where the panels leave under half the window; and a click on a
  question that leaves the Review tab open instead of opening Properties. The last is built since
  12 December: a question picks out what it is about and the review stays, and its card then offers
  the properties of what was picked. More canvas on a laptop screen is met since 13 December, by the
  fix plan: under 1100 wide both panels start put away, and the canvas has the window until a panel
  is shown by hand, and then it stays.
- **Files:** a standalone HTML file of a flow. A picture asked
  for at three times is kept to 8192 pixels on a side, the most a canvas gives in Chrome and Firefox,
  so a wide drawing comes out at less than three times and the sheet does not say so.
- **On a window narrow enough for the top bar to wrap, the sheet under More was pushed off the left of the
  window. Built since 13 December; [the decisions](decisions.md#canvas) say how.** At 390 wide, with a
  diagram called "video-meeting (2)", the bar takes two rows. The actions began the second row at the left,
  so the More button landed near the middle, and the sheet kept its 340 pixels under it: 137 of them were
  off the window, and with them the names of every row. It was so before sharing, and was found on 12
  December while trying Share on a phone-sized window. Share is under More, so it could not be reached
  there. The sheet opens whole now, from 320 wide.
- **The sheet under Packs and the list of diagrams still open off the window at that width.** Each is wider
  than the room under its button: at 390 wide the first begins 56 off the left of the window and the
  second ends 24 off the right. Where a sheet opens in a window that narrow is a choice about phones,
  left for the owner.
- **A phone-sized window, tried on 13 December with a mouse, since a hidden browser cannot be given
  touch.** A first visit is the canvas alone. Once the blocks panel is shown by hand it is a rail of
  icons with a button of its own to hide it, and a click on the rail adds a block without covering
  the canvas. Under 900 wide the rail shows no names and has no search, so a block can be found only
  by its icon. The status line wrote its items over each other, at 500 wide and below and wherever
  its contents were too long for the room: built since 13 December, and [the
  decisions](decisions.md#panels) say how. In the top
  bar the buttons are 32 pixels high, and the links in the status line 17. None is fixed: each is a
  choice about phones, which the specification leaves an open question.
- **Access:** built on 14 December: the page has one heading of the first level, hidden, which
  says the app's name however narrow the window and whatever is on show; a block's label says its
  name, its type as the palette names it, whether it is a block or a group, and what else is asked
  of it; and two blocks can be joined from the keyboard alone, with the connect tool chosen by
  Shift+L, the block chosen with the arrow keys and Enter. Still open: the icons drawn inside the
  canvas are not marked as decoration, and nothing says that a block was added, renamed or deleted
  from the keyboard. Not looked at: a real screen reader and forced colours. Built on 13 December,
  from the same look: the arrow keys move between the tabs; a chord pressed in front of a sheet, a
  menu or a dialog changes nothing behind it; the keys closing a sheet or a dialog give the focus
  back; and every piece of text on show, in the three themes and with every sheet, dialog and the
  bar of a talk open, stands at 4.5 to 1 or better, the count on the pill that starts a talk
  included. Tried with a touch screen on 14 December: see the row above.
- **Small, seen on 12 and 13 December and left for a word from the owner:** a new scenario is called
  "Flow 3", where everything else says "scenario"; at 25 per cent zoom the handles of a chosen block
  cover it; the canvas library's mark stays on show in a talk, and whether it may be hidden is for
  the owner to settle with the library's terms. Safari was not tried, since it needs a setting only
  the owner can switch on. A talk in real full screen was not seen, since a hidden browser does not
  grant it; it was tried with full screen refused, a case the app means to support. After a talk the
  view stayed closed in on the step last shown: that is built since 13 December, and
  [the decisions](decisions.md#scenarios) say how.
- **The file:** the `comments` array. The `flows` array is built.
- **Not measured:** first load under two seconds. 300 blocks and 500 connections were measured on
  13 December: the row for that date above says what was found.
- **What a diagram can say.** The first list came from drawing three systems on 7 December. Twenty
  more were drawn twice, on 12 December, and each item says where it stands. What is still open
  needs a decision with the second reviewer before it is built, and
  [the evaluation](evaluation/SUMMARY.md) says which drawings met each.
  - **No block for a client app.** Built: a client app is a block outside the system, like a person,
    and nothing is asked about it. Twelve of the twenty first drawings had needed it.
  - **No way to say a connection is a stream.** Built: a connection can stream, carried by UDP
    where it is, and it is asked about stalling rather than about hanging.
  - **A cache beside a service silenced the question about read traffic.** Built: every store a
    service reads is asked, at Info where each reader has a cache beside it.
  - **Managed stores.** Still open. A warehouse run by the provider is a database with one replica,
    which is asked about. None of the twenty drawings could say someone else replicates it.
  - **Timeout, retries and the breaker are offered on every connection**, including those that send
    or take. Still open; two of the twenty met it.
  - **The words on a line** can land nearer the other line when two connections join the same pair,
    and can be hidden when a line passes behind a block. Still open, and seen again in the pictures
    made for the evaluation. Where the gap between two blocks is narrower than the words, they stood
    over the two blocks until 13 December, when 234 of the 894 words on connections in the twenty
    drawings had letters under a block; now they are moved, set on more lines or shortened, in that
    order. On a line that turns they can still be hidden.
  - **A store that only a job reads is not asked about read traffic**, and one whose reads do not
    grow with user traffic is: the rule decides by whether a cache is beside the reader.
  - **"takes" names the head of its arrow.** Still open.
  - **Delivery guarantees** (at least once, in order, exactly once) have nowhere to go but the label.
  - **A decided value ends the conversation.** Nine of the questions added from the first drawings
    are asked only while a value is left undecided, so a drawing with plausible production values is
    asked nothing firmly. What follows the decision is asked by nothing: what makes a line safe to
    repeat, what a restart must undo, who looks at the dead letters, what happens after a stalled
    stream is given up.
  - **A store that can be made again** is no longer asked how it is restored, but nothing asks what
    making it again costs, or how long the system goes without it.
  - **A job cannot say how many runs go at once**, and a standing worker that takes from a queue and
    runs to the end for each message is neither a service nor a job to the rules: it is asked
    nothing per run.
  - **A number has nowhere to go**: a rate, a size, a count, a deadline. "Ten times read traffic"
    is asked without anything saying ten times what.
  - **Access, tenancy, privacy and residency** are facts a rule cannot read, outside the one domain
    the healthcare pack covers; and that pack asks storage questions of caches, queues and stateless
    blocks, which were five of thirteen noise marks in a hospital drawing.
  - **A client app has no properties**, so what works offline and how stale it may be cannot be said.
  - **One thing in many parts**: an index in thousands of shards, one active holder per document,
    copies that may lag.
  - **A queue** cannot say its depth, its lag, its retention or its replay, and a cache cannot say
    which reads it takes.

Also not built, from the specification's open questions: an export of answered questions as design
notes, labelled as notes and never as a record of an audit; and clause-level references in the
healthcare pack, which need legal and compliance colleagues.

## Design notes

Why the code is as it is is in [the decisions](decisions.md), by area, and how it is arranged is in
[the README](../README.md#how-the-code-is-arranged).
