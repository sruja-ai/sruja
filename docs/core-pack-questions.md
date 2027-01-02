# Built-in review questions

Open **Review** and find the wording on your question card below. **Strength** tells you how urgent the question is. The [type of finding](concepts.md#review-results) determines whether it can fail a check in continuous integration (CI).

Forty-nine questions, from thirty-nine rules, cover the core pack. A rule can ask the same question at different strengths depending on what the diagram shows.

## Checks that can fail CI

These five checks are **invariants**. A violated or unverified finding makes `sruja check` exit with code 1. Inspect the evidence before changing the diagram. [Try the retry example](retry-walkthrough.md) or [look up exit codes](cli.md#exit-codes).

| Strength | Question | When it appears |
| --- | --- | --- |
| Consider | What happens when retries stack on retries? | A chain of calls that wait for replies allows more than four attempts in total. Multiply the attempts at each step. A circuit breaker or a safe-to-repeat operation does not remove this check. |
| Consider | What happens if this call takes longer than its caller waits? | The timeout per attempt multiplied by the number of attempts exceeds even the longest caller timeout. Check both timeouts and the retry count. |
| Consider | What happens if every call behind this takes as long as it promises? | The stated latency targets on a chain of calls add up to more than the upstream target. Review the longest path. Only calls that wait and have known targets contribute. |
| High | Who may reach straight into this database? | A decision limits database access to one service. Another service reads or writes directly, or Sruja cannot verify the operation. Check the binding and the connection. |
| Consider | Has a person checked this value? | Evidence for a block or connection is still inferred, generated or marked as uncertain. Verify the source and confirm the value. Changing the value or moving a connection endpoint can clear confirmation. |

## Timeouts and retries

These and all remaining questions are **advisory**. Even a High advisory leaves the check unblocked. For timeouts, zero and an unknown value mean different things.

| Strength | Question | When it appears |
| --- | --- | --- |
| High | What happens when the downstream hangs? | A call, read, write or use has a timeout of zero and does not start at a job. |
| Consider | What happens when the downstream hangs? | A call, read, write or use has no timeout set. This includes jobs. A job with an explicit zero timeout does not trigger this question. |
| High | What happens when this stream stalls? | A stream involving a service or job has a timeout of zero. |
| Consider | What happens when this stream stalls? | A stream involving a service or job has no timeout set. |
| Consider | What happens when retries pile onto a struggling dependency? | A connection that retries with no circuit breaker. |
| Consider | What happens if this goes through twice? | The operation retries and is not marked safe to repeat. Reads and queue takes are excluded. |
| High | What happens when these calls go round in a circle? | Calls form a loop in which every caller waits for the next. Review the group once. |
| Info | What happens if this call takes longer than its caller waits? | Only some callers may time out. Trace which requests actually take this path. This version of the question is advisory. |

## Availability and failover

Check how requests keep moving if an instance or a region fails.

| Strength | Question | When it appears |
| --- | --- | --- |
| High | What happens when this instance dies? | A service with one instance that something calls. |
| Consider | What happens when this instance dies? | A single service instance has no direct calls but receives work from a queue or has another dependency. |
| High | What happens when this load balancer goes down? | A connected load balancer has only one instance. |
| Consider | What happens to its state when an instance dies? | A service keeps state across multiple instances. |
| Consider | What moves traffic to the standby when this region fails? | Blocks in two regions have the same name. Review each copy. |
| Consider | How much data is lost when one region takes over from the other? | A connection links data stores in different regions. |
| High | What happens when the peak arrives and it has one instance? | One instance serves the specified peak request rate without autoscaling. |
| Consider | What happens when the peak arrives and it has one instance? | One instance serves the specified peak rate with autoscaling enabled. Check the minimum number of instances. |
| High | How does it meet its availability target with one copy? | A block has an availability target but only one instance or replica. |

## Databases, storage and caching

Check which data you can recreate, who writes it and how you would restore it.

| Strength | Question | When it appears |
| --- | --- | --- |
| High | What happens if the primary fails? | A database has one replica and its data cannot be recreated. |
| Consider | What happens if the primary fails? | A database has one replica and its data can be recreated. |
| Consider | How is this database brought back after a mistake? | A database holds data you cannot recreate and the diagram shows no backups. |
| High | What happens if this store is lost? | A file store with one copy, whose files cannot all be made again. |
| Info | What happens if this store is lost? | A file store with one copy, whose files can all be made again. |
| Consider | What happens at ten times read traffic? | A database or a file store that a service reads with no cache beside that service. |
| Info | What happens at ten times read traffic? | Every service reading the store has a cache. Check which reads actually use it. |
| Info | Which service owns this database? | More than one service or job writes to the same database. |
| Info | What happens if the write and the event disagree? | A service both writes to a database and sends to a queue. Review the service once. |
| Consider | What happens when the data behind this cache changes? | A cache in use with no time to live. |
| Info | What happens when this cache is lost? | A cache in use with one instance. |
| Consider | How much data does this hold over time? | A block with a known request rate writes to a store with no size estimate. |

## Queues and jobs

Follow a failed message or interrupted job through to recovery.

| Strength | Question | When it appears |
| --- | --- | --- |
| Consider | What happens when this consumer stops? | A queue with one consumer, which a service or a job takes from. |
| Consider | What happens to a message that keeps failing? | A service or job consumes messages from a queue with no dead-letter queue. |
| Consider | What happens if this job stops halfway? | A job in use that cannot start again. |
| Consider | Who notices when this job does not run? | Nobody receives an alert if the job fails to run. |

## Access and tenant isolation

Check who can reach each store and where access controls run.

| Strength | Question | When it appears |
| --- | --- | --- |
| High | What checks what this connection reads and writes here? | A person accesses a database directly, a client writes to it or leaves the operation unspecified, or either writes directly to a cache. |
| Consider | What checks what this connection reads and writes here? | A person or client accesses a file store directly, or a client reads directly from a database. Check whether this is intentional. |
| Info | What checks what this connection reads and writes here? | A client reads directly from a database whose data can be recreated. Check read permissions. |
| Consider | Who is allowed to call this? | A person or client app reaches a block directly and its access policy is missing. |
| High | How do people outside the system reach this block? Only this system may call it. | A person or client app reaches a block marked for internal use only. |
| High | What stops anyone writing to this store? | A connected data store allows calls from anyone. |
| High | How does one tenant’s data stay apart from another’s? | Several services write to a store shared by multiple tenants. |
| Consider | Is this store for one tenant or many? | Several services write to a store with no tenancy setting. |

## Production readiness

These questions are off by default. Enable them individually in **Packs** or turn on **Production readiness**.

| Strength | Question | When it appears |
| --- | --- | --- |
| Consider | Who owns this service? | A service, job or store has no owner of its own and inherits none from its group or diagram. |
| Consider | Where is the runbook? | A service or job has no runbook under **About**, or the link cannot open. |
| Consider | Where can you check this service’s health? | A service has no dashboard under **About**, or the link cannot open. |

## Why a question might be missing

- The timeout check excludes requests from people, client apps, load balancers and external systems. The stream check needs a service or job at one end.
- A direct cache read can be intentional, such as fetching an image. Direct writes still deserve review.
- The cycle check follows calls that wait for a reply. It ignores asynchronous messages, queue takes and streams.
- The database access check needs a decision bound to a specific service and database. [See how the binding works](concepts.md#decisions-rules-and-results).
