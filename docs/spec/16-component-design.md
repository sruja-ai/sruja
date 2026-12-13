# 16. Component design

Proposed and approved on 13 December 2026, and built the same day. What was built, and the four
places where it is not what is written here or needs the owner's eye, are in
[the last section](#what-was-built).

From plan 2, task 2.5a: a pack for the inside of one service, with blocks for the parts of one
program, connections that run inside one process and are never asked about timeouts, retries or
instances, and the questions that matter at this level. "Owner decides: the pack's name and blocks,
the dependency threshold, and whether this comes before the C4 component level in 2.4." The owner
handed those three to the builder on 13 December. They are decided below, each with its reason.

## The gap, measured

Every block is treated as something deployed. The evaluation's coding agent is one program on a
developer's machine, drawn as services because nothing else could hold its parts.

| The coding agent | Questions | Marked noise | Kept | Marked by nobody |
| --- | --- | --- | --- | --- |
| The evaluation's third pass | 33 | 25 | 8 | 0 |
| On `main` today, the same drawing | 38 | 25 | 8 | 5 |
| Redrawn with this pack | 14 | 6 | 6 | 2 |

The marks are the evaluation's own, each tied to what a question is asked about, so they can be
counted again on the same drawing. The five asked since the third pass are from the rule about a
call outlasting its caller, which came with the fix plan.

Of the 38: eleven "What happens when this instance dies?", of parts of one process. Seven "What
happens when the downstream hangs?", five of them of calls inside the process. Five "What happens at
ten times read traffic?", four of a settings file, a transcript, a memory file and a working tree on
one laptop. Four "What happens if this store is lost?", one of them rightly.

## Decided

1. **The name is Component design.** It says what is drawn, and it is the plan's own name for it.
2. **The blocks are the five the plan lists**: component, interface, adapter, domain model and
   in-memory state. Nothing is added. A local file the program keeps is not a sixth block: a file
   worth losing is a store of files from core, and is asked what a store is asked.
3. **A component has too many dependencies when it depends on more than seven things.** Counted by
   its own lines, each thing once. Seven is a number structured design has long used for the most a
   part should deal with directly. On the coding agent redrawn, the agent loop depends on eleven and
   every other component on at most two, so seven asks about the loop and about nothing else. Eight,
   or ten, would ask the same.
4. **It comes first**, before the rest of the C4 levels in [12](12-more-diagrams.md), and it is the
   component level of C4. It uses what is built, the way into another diagram and the layer bands,
   and it mends the evaluation's noisiest result.

## The design

**Blocks.** None is a kind of a core block, so no rule of core asks anything about one. All five are
tagged `in-process`, as core's stores are tagged `stores-data`: the tag is how a line is known to
run inside one process.

| Block | What it is |
| --- | --- |
| Component | A module or a package of one program |
| Interface | What a component offers, drawn apart so that others depend on that and not on the component |
| Adapter | The code that talks to a store, a queue or an outside system for the rest of the program |
| Domain model | What the program knows of its world, apart from the code that uses it |
| In-memory state | What the program holds in memory between calls |

**Lines.** A connection can say two more things: **depends on** and **implements**. A line that says
either is not a call, and nothing waits on it.

**A line runs inside one process when both its blocks are of this pack**, whatever it says, or when
it says it depends or implements. So a component that calls an adapter is inside one process, and
the adapter's line to a store is not.

**Never asked about timeouts, retries or instances.** One rule of the engine, beside the one it has
for a block that stands in for another diagram: a question about a line inside one process, or about
a stand-in, is left out unless its rule says that it asks about the inside of a program. Core's
rules do not say so, so none of them asks about such a line. The rules still see the lines, as they
see a stand-in. The inspector offers such a line what it does and its words, and no timeout, no
retries, no breaker and no protocol.

The rule goes by what a question is asked about, a line. A rule that is set off by a line and asks
about a block is not caught by it, and needs none. Such a rule, and core has several, needs a
service, a store, a job, a queue or a load balancer at one end of the line. A line inside one
process has a block of this pack at both ends, and none of this pack's blocks is one.

**The way in.** A service opens its component diagram as any block opens another, with `O` or the
marker. What feeds the service and what it feeds stand in at the edge, and are joined by hand to the
parts.

**Layers.** The pack offers four, ready to add on the Layers tab: Presentation, Application, Domain
and Infrastructure, in that order.

**The questions.** Each is asked in a diagram that has the pack on.

| Asked of | Question | Strength |
| --- | --- | --- |
| The components of a circle of dependencies | What breaks this circle? | Consider |
| A dependency from a layer to one that comes after it | What does this layer need from the one below it? | Consider |
| A component that depends on more than seven things | What takes some of these off this component? | Consider |
| A component with a line of its own to anything outside the program | What does going out from here leave out? | Info |
| In-memory state that two components write | What happens when both write this state at once? | Consider |
| A stand-in at the edge that nothing inside is joined to | What in here takes this? | Info |

- A dependency is a line that depends, calls, implements, reads or writes. A line that sends or
  streams is not one: the block it reaches does not know the one that sends.
- A circle is one question, whatever it goes round, and names what is in it.
- A layer is one the block belongs to, in the diagram's own order. A block in no layer is not asked.
- Outside the program is a store, a queue, a service, a person, an app or another system. A job and
  a stand-in are not: a job can be work inside the same program.
- The last is asked once the diagram has a component, so a diagram just begun is not asked.

## Measured: the coding agent redrawn

Done in a scratch file with the real engine, and taken out again. The parts of the program became
components, and four of them adapters by what they do: the model client, Git, the telemetry shipper,
and one adapter put in for each thing the program reached without one. The lines kept the words and
the times they had. Lines inside one process were left out of core's questions, and the pack's two
were counted by hand from its rules.

| | Today | Redrawn |
| --- | --- | --- |
| Asked by core | 38 | 12 |
| Asked by the pack | 0 | 2 |
| Carrying the evaluation's mark for noise | 25 | 6 |

The twelve, and the two:

- Six that the evaluation kept, and are still asked: the working tree if it is lost; the quota
  ledger at ten times the traffic; the model line and the remote MCP line about retries piling up
  and about going through twice.
- Six that carry its mark for noise, and all are gaps in core that the evaluation named before this:
  three local files asked what happens if they are lost, where there is no low gear for a store that
  is cheap to remake; two lines to the working tree asked about hanging; and the once-a-day update
  check asked about retries.
- Two of the pack's: the agent loop, which depends on eleven things; and the terminal UI, which
  reaches the update service itself.

**Two the evaluation kept are not asked**, and both are named here:

- The loop's wait on the permission gate, which waits on a person. Nothing inside one process is
  asked about hanging, and this one was worth asking.
- The loop's wait on the model. Its real limit is on the wire, where a time is chosen, so nothing is
  asked there either.

**The five asked since the third pass are not asked**: three were of calls inside the process, and
two of the time budget of the MCP calls, whose retries now sit on an adapter's line. That rule reads
a service or a job in the middle, and an adapter is neither.

## What the owner may overrule

- **Two words for a line, where the plan lists four.** "Calls in process" and "publishes in process"
  need no words of their own: a line between two of the pack's blocks is inside one process whatever
  it says. Fewer words to choose from, and the same lines left alone.
- **The two words are offered on every connection**, in any diagram, as `stream` and `uses` were. A
  line that depends or implements says nothing about waiting, so it is not asked about timeouts in a
  drawing of services either.
- **Two questions the pack could ask, and does not.** A component that waits for a person or for a
  lock with no end. And a call made through an adapter that can outlast what the rest of the program
  will wait. Neither is in the plan; the first is the evaluation's kept question above.
- **A component using another component's adapter.** The plan's wording is "reaching another
  component's store or adapter directly". Nothing in a drawing says which component an adapter
  belongs to, so the question is asked only of a component with a line of its own to the outside.

## Pull requests, one change each

1. The two things a connection can say: the words on the line, the sentence, and the inspector. The
   twenty examples and the trap drawing are asked what they were.
2. The engine: a question about a line that depends or implements, a line inside one process, or a
   stand-in is left out unless its rule asks about the inside of a program. Tried with a small test
   pack. No drawing's questions change.
3. The pack without questions: five blocks and their icons, four layers, and "Likely next".
4. `examples/coding-agent.json` redrawn with the pack, with the listing before and after.
5. Six pull requests, one per question, each with its test and the listing of the twenty drawings.
6. A new example, a service drawn with the pack, with a circle and a layer reaching below it planted
   in it, and its page in the evaluation.
7. [12](12-more-diagrams.md) takes this pack as its component level, and its C4 work shrinks to the
   two levels above it.

## Done when

- The coding agent redrawn asks 14 questions where it was asked 38, and 6 carry the evaluation's
  mark for noise, where 25 did.
- The new example raises the circle and the layer reaching below it, and nothing it was not drawn
  with.
- The other nineteen examples and the trap drawing are asked exactly what they were.
- A file from before opens unchanged, and a line that says it depends, in a file opened by a version
  from before, opens as one of the lines that version knows.
- Seen in a browser at 1440 by 900 and at 1920 by 1080, in the three themes.

## Left out

- A style of its own for a line inside one process. Its ends say what it is.
- The components of two programs in one diagram. The second program is one block, which opens its
  own diagram.
- The low gear in core for a store that is cheap to remake. It is the evaluation's second ask, it is
  core's, and three of the six noisy questions left wait on it.

## What was built

Built on 13 December 2026, as [the pull requests above](#pull-requests-one-change-each) have
them: one pull request for each of the first four, six for the questions, one for the sample, and
one for the words in the README, the build status and the decisions.

- **The two words on a line.** A connection can say it depends on something, or implements it. A
  line that says either is written as one that does not wait beside its own word. A version from
  before the pack opens no file with such a line: the fourth place below says so.
- **The engine's rule.** Nothing is asked about a line inside one process, or about a stand-in,
  unless a rule says it asks about the inside of a program.
- **The pack.** Five blocks, four layers as bands across, and what usually comes next.
- **The coding agent, drawn again.** It asks 14 where it was asked 38, and 6 carry the
  evaluation's mark for noise, where 25 did.
- **The six questions**, each asked as the table above has it.
- **The sample**, the inside of a booking service, with a circle and a layer reaching below it
  drawn wrong on purpose. Its page is in the evaluation.

Done when, as measured:

- The coding agent redrawn asks 14 questions where it was asked 38, and 6 carry the mark for
  noise where 25 did.
- The sample raises the circle and the layer reaching below it, and nothing it was not drawn with.
- The other nineteen examples and the trap drawing are asked what they were: 398 questions,
  before the pack and after it.
- A file from before opens unchanged. The other half is not met: a line that says it depends, in a
  file opened by a version from before, does not open as one of the lines that version knows. The
  fourth place below says what happens instead.
- Seen in a browser at 1440 by 900 and at 1920 by 1080, in the three themes.

Four places where what was built is not what is written above, or needs the owner's eye:

1. **The sample is the pack's own, in the list of examples**, and not a twenty-first file in
   `examples/`. The twenty are the systems drawn to judge the app, and this one is drawn wrong
   on purpose.
2. **The picture export does not draw the layer bands.** The sample's page says so, and gives each
   block's layer in a table. The build status already names bands in exported pictures as not done.
3. **The layer question is asked of a dependency on the very next layer too**, since "one that
   comes after it" gives no exception. The plan's example, the domain on the infrastructure, is
   one of them. The sample is drawn with each layer's needs as an interface of its own, which is
   the drawing the question asks for. A drawing in the more usual style would be asked it of each
   line from one layer to the next. If only some pairs of layers are to be asked, it is one
   condition in the rule.
4. **A version from before opens no file that has a line saying it depends or implements.**
   "Done when" asks that such a line opens as one of the lines that version knows. The version
   published before the pack lists the eight words a line may say and allows no other. Tried on its
   code, it refuses a file with one such line: `edges[0].props.interaction: must be one of "call",
   "sends", "takes", "reads", "writes", "read-write", "stream", "uses"`. The app writes `call`
   beside the new word, as it does beside every word, but that version does not get as far as
   reading it. Nothing built now changes a version already published. The redrawn coding agent is
   not held back, since none of its lines uses either word. Whether a version is to open a file
   with a word it does not know, as a plain line and with a warning, so that the next new word
   costs less, is the owner's decision.
