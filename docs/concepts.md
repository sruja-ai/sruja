# Concepts

The words the app, the CLI and these docs use. [The README](../README.md) shows them in use, and
[the diagram file](diagram-file.md) says how they are written down.

| Word | What it means |
| --- | --- |
| **Diagram** (drawing) | One canvas: its blocks, connections, groups, layers and notes, saved under a name. |
| **System** | A diagram and every diagram its blocks open, kept together under one name. A system has one root diagram; the Map shows the tree. Opening a block's marker opens the diagram inside it, and the way back lands on that block. |
| **Block** | One box of the system in the drawing: a service, database, queue, user, or one of the kinds a pack adds. A group and a note are drawn on the canvas too, but they are not blocks. |
| **Connection** | One arrow between two blocks. It says what the interaction is (a call, a message, a read, and so on) and how it is carried. |
| **Pack** | A folder that adds blocks, properties and rules. The core pack is built in; AWS, Azure, healthcare, the GCP data lake and component design are others. [Writing a pack](packs.md) says how to add one. |
| **Rule** | A check that asks a question about the drawing. Rules come from packs. |
| **Question** (finding) | One card in the Review: something a rule asks about a block or a connection. The code and the CLI also call the underlying record a finding, and one question can hold several of them when it is about several targets. |
| **Invariant** | A question the rules can prove from the drawing, such as a retry budget longer than its caller waits. An invariant blocks a check. |
| **Advisory** | A question a person has to answer, such as whether a store needs a cache. It stays in the review but does not block a check on its own. |
| **Severity** | How much a question matters: `high`, `warn` or `info`. It is separate from invariant/advisory. |
| **Review** | The default **This diagram** view lists questions for the open drawing. **Whole system** groups questions by diagram. Dismissing an invariant hides its question but leaves the check blocked. |
| **Check** | The CLI command `sruja check` uses its process exit code to report the result. The MCP server stays running and returns a `blocking` array in the JSON-RPC result for `review_open`. See [commands and exit codes](cli.md). |
| **Scenario** (flow) | A recorded sequence of steps through a system, played back to show how it behaves, including when something fails. The Flows tab records and plays them. |
| **Presentation** | A full-screen talk through a scenario or diagram, with the camera following each step. |
| **Group** | Blocks kept together as one area: a region, zone, cluster, project, network, team or plain group. |
| **Layer** | A named stage drawn as a band behind the diagram, such as a client, service or data tier. |
| **Stand-in** | A block in one diagram that stands for a block in another, so a moved or nested part keeps its outside connections. It follows the original's name and type, and is left out of the rules except those written for the inside of a block. |
| **Anonymous link** | A share link whose copy is encrypted in the browser. The key is in the link, after `#`, and the service cannot read the diagram. |
| **Team link** | A share link that a Workspace signs in to open. It keeps versions, watchers and channels, and the service can read the diagram. |
| **Workspace** | The company account that owns team links, and the people who may open them. |
| **Baseline** | The review a person marked as checked. Comparing it with the drawing now says whether the drawing changed after it was reviewed, which `freshness` reports. |
| **CLI / MCP** | Two ways to run the review outside the browser: `npm run cli -- …`, or a stdio MCP server that agents call. Both read files an operator allows and never write. |
