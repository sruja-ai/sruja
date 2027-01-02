# Concepts and glossary

A **rule** describes what to check. A **test** runs a check against a particular input. A **finding** tells you what the check found. [See a worked example](#decisions-rules-and-results).

## Drawing a system

| Term | What it means |
| --- | --- |
| **Diagram** (drawing) | One canvas: its blocks, connections, groups, layers and notes, saved under a name. |
| **System** | A set of related diagrams. Start at the root diagram. Open the marker on a block to see the diagram inside it, or use **Map** to see the tree. |
| **Block** | A part of the system, such as a service, database, queue or user. Groups and notes organize the drawing. |
| **Connection** | One arrow between two blocks. It says what the interaction is (a call, a message, a read, and so on) and how it is carried. |
| **Scenario** (flow) | A recorded sequence of steps through a system, played back to show how it behaves, including when something fails. The Flows tab records and plays them. |
| **Group** | Blocks kept together as one area: a region, zone, cluster, project, network, team or plain group. |
| **Layer** | A named stage drawn as a band behind the diagram, such as a client, service or data tier. |
| **Stand-in** | A block in one diagram that stands for a block in another, so a moved or nested part keeps its outside connections. It follows the original's name and type, and is left out of the rules except those written for the inside of a block. |
| **Presentation** | A full-screen talk through a scenario or diagram, with the camera following each step. |

## Review results

| Term | What it means |
| --- | --- |
| **Rule** | A check supplied by a pack or policy. It evaluates the drawing and may produce one or more findings. |
| **Test** | A method for checking whether a requirement holds. Sruja's `check` runs rules against modeled diagrams. Tests written elsewhere may examine code or live behavior. |
| **Finding** | One result raised by a rule for a target. It may be proven `violated` or `unverified` when the drawing lacks a fact needed to decide. Either outcome for an invariant blocks `check`. |
| **Review question** | A card shown in Review. It can merge findings from the same rule for multiple targets. Count findings by target and Review questions by card. |
| **Invariant** | A rule result that blocks when a requirement is shown to be violated or cannot be verified from the drawing. For example, a connection to a bound database with no interaction recorded is unverified and still blocks. |
| **Advisory** | A question a person has to answer, such as whether a store needs a cache. It stays in the review but does not block a check on its own. |
| **Severity** | Priority in Review. High corresponds to `high`, Consider to `warn` and Info to `info`. An advisory can be High without blocking CI. |
| **Review** | The default **This diagram** view lists questions for the open drawing. **Whole system** groups questions by diagram. Dismissing an invariant hides its question but leaves the check blocked. |
| **Check** | The CLI command `sruja check` uses its process exit code to report the result. The MCP server stays running and returns a `blocking` array in the JSON-RPC result for `review_open`. See [commands and exit codes](cli.md). |

## Policies and decisions

| Term | What it means |
| --- | --- |
| **Pack** | A folder that adds blocks, properties and rules. The core pack is built in; AWS, Azure, healthcare, the GCP data lake and component design are others. [Writing a pack](packs.md) says how to add one. |
| **Policy** | A JSON collection of design questions evaluated by the same rule engine. User policies are advisory, so even a `high` severity policy question leaves `check` unblocked. See [policies](policies.md). |
| **Decision** | A team's written architecture choice. For the current database-access invariant, a separate binding pairs one permitted service with one database and names the accepted decision. Recording a decision alone does not create that binding. The binding records scope. Production evidence comes from elsewhere. |
| **Evidence** | Information about where a diagram value came from, or records and links a reviewer adds to a policy check. Evidence can support or contradict a claim. Its strength depends on source and scope. |

## Sharing and tools

| Term | What it means |
| --- | --- |
| **Anonymous link** | A share link whose copy is encrypted in the browser. The key is in the link, after `#`, and the service cannot read the diagram. |
| **Team link** | A share link that a Workspace signs in to open. It keeps versions, watchers and channels, and the service can read the diagram. |
| **Workspace** | The company account that owns team links, and the people who may open them. |
| **Baseline** | The review a person marked as checked. Comparing it with the drawing now says whether the drawing changed after it was reviewed, which `freshness` reports. |
| **CLI / MCP** | Use the command-line interface (CLI) to run `sruja check` in a terminal. A coding agent can ask the Model Context Protocol (MCP) server to review the same file. [Choose a connection](coding-agents.md#choose-a-connection). |

## Decisions, rules and results

In [Reporting reroute](examples/reporting-reroute.json), decision `d1` says only Payments may directly access Payments DB. The separate binding pairs that decision with Payments and Payments DB. The core database-access rule checks modeled connections against the pair. Reporting's direct read is one violated invariant finding. `check` exits 1. The written decision records the choice, the rule evaluates the binding and connection, and the finding is the result. The diagram describes intended design. A deployed service's route needs separate verification.

To try these examples, clone the Sruja repository and run `bun install --frozen-lockfile` at its root with Bun. Then run each command from that same directory.

| Command | Observed result |
| --- | --- |
| `bun run cli check docs/examples/reporting-reroute.json` | Exit 1. One violated invariant finding for Reporting's direct read, plus an advisory cache question. |
| `bun run cli check docs/examples/team-archive/diagram.json` | Exit 0. Three advisory questions from the core pack and two custom policies. The restore question names both archives in one merged question. |

These temporary copies of Reporting reroute show how the binding is checked.

| Case | Diagram change | CLI outcome |
| --- | --- | --- |
| Corrected route | Reporting calls Payments, and Payments writes Payments DB. | No questions, exit 0. |
| Missing interaction | Keep Reporting's connection to Payments DB but remove its `interaction` property. | An `unverified` invariant finding, exit 1. The connection's purpose is unknown. |
| Omitted Reporting edge | Remove Reporting's connection and retain Payments' valid write to Payments DB. | No access finding, exit 0. |
| Missing binding | Remove `decisionBindings` while leaving the connections in place. | No access finding, one advisory cache question, exit 0. |

A successful check covers modeled connections under recorded bindings. It says nothing about omitted connections or live behavior. A separate automated test or operational evidence is needed for those.

The archive fixture has two policies. Its access-review and recovery-readiness questions ask for human answers, so they are advisory. Severity describes importance. Invariant or advisory describes whether the finding blocks. Sruja does not yet provide reusable tests attached to decisions.
