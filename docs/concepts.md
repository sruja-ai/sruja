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
| **Rule** | A check supplied by a pack or policy. It evaluates the drawing and may produce findings. |
| **Test** | A method for checking whether a requirement holds. In Sruja, `check` runs rules against a diagram; a rule is not itself a recorded test plan or proof that a real system behaved as expected. |
| **Policy** | A JSON collection of design questions evaluated by the same rule engine. User policies are advisory: even a `high` severity policy question does not block `check`. See [policies](policies.md). |
| **Finding** (question) | A result raised by a rule for one or more blocks or connections. The Review shows it as a question; the CLI calls the result a finding. |
| **Invariant** | A question the rules can prove from the drawing, such as a retry budget longer than its caller waits. An invariant blocks a check. |
| **Advisory** | A question a person has to answer, such as whether a store needs a cache. It stays in the review but does not block a check on its own. |
| **Decision** | A team's written architecture choice. A decision can be bound to blocks or connections so an invariant can check the drawing against it; a decision is not evidence that the choice is followed in production. |
| **Evidence** | Information about where a diagram value came from, or records and links a reviewer adds to a policy check. Evidence can support or contradict a claim; its presence alone does not prove the design is safe. |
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

## A decision, its rule and the result

In [Reporting reroute](examples/reporting-reroute.json), decision `d1` says only Payments may directly access Payments DB. Its binding names Payments and Payments DB. The core database-access rule checks connections against that binding. Reporting's direct read violates the decision, so the CLI reports a high-severity invariant finding and `check` exits 1. The drawing records the decision; the rule evaluates it; the finding is the result. The drawing does not establish whether a deployed service obeys the route.

Routing Reporting through Payments removes that violation in a corrected copy: `check` exits 0. Removing the Reporting connection also makes this rule quiet, but leaves a blind spot if Reporting still reads the database outside the drawing. Removing the decision binding also leaves the rule without the explicit scope it needs, so it reports no access finding. A successful check means the modeled diagram raised no blocking invariant; it does not validate omitted connections or live behavior. A separate automated test or operational evidence is needed to check those.

The [team archive example](examples/team-archive/diagram.json) shows a different boundary. Its custom policy asks whether an archive owner reviewed access and whether a backup was restored. Those are advisory findings because the policy asks for a human answer; even a high-severity advisory would not change the exit code. A severity describes importance, while invariant/advisory describes whether the rule can prove a violation from the diagram. Reusable tests attached to decisions are a possible future capability, not behavior these examples provide.
