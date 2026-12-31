# What the core pack asks

Forty-eight questions, from thirty-nine rules, and nine of them are new on 14 December. Three of the questions are off by default and stand together behind the Production readiness switch in Packs (roadmap #165), with thirty-nine rules in all. Seven of the rules are each asked at two strengths, and one at three. Each is
asked only where its condition holds, and each stops when the design says otherwise.
A cache, a queue or a job that nothing is joined to is asked nothing.

| Strength | Question | Asked of |
| --- | --- | --- |
| High | What happens when the downstream hangs? | A call, a read, a write or a use whose timeout is 0, on a line that does not start at a job. |
| Consider | What happens when the downstream hangs? | The same, while no timeout has been chosen; and any such line of a job. |
| High | What happens when this stream stalls? | A stream with a service or a job at one end, whose timeout is 0. |
| Consider | What happens when this stream stalls? | The same, while no timeout has been chosen. |
| High | What happens when this instance dies? | A service with one instance that something calls. |
| Consider | What happens when this instance dies? | A service with one instance that nothing calls, though a queue hands to it or something waits on it. |
| High | What happens when this load balancer goes down? | A load balancer with one instance that something is joined to. Two is what it starts with. |
| Consider | What happens to its state when an instance dies? | A service that keeps state, in more than one instance. |
| Consider | What moves traffic to the standby when this region fails? | A block drawn under one name in two regions, asked of each copy. |
| Consider | How much data is lost when one region takes over from the other? | A line between two stores that sit in two regions, whatever the line says. |
| High | What happens if the primary fails? | A database with one replica, whose data cannot be made again. |
| Consider | What happens if the primary fails? | A database with one replica, whose data can be made again. |
| Consider | How is this database brought back after a mistake? | A database that is not said to have backups, and whose data cannot be made again. |
| High | What happens if this store is lost? | A file store with one copy, whose files cannot all be made again. |
| Info | What happens if this store is lost? | A file store with one copy, whose files can all be made again. |
| Consider | What happens at ten times read traffic? | A database or a file store that a service reads with no cache beside that service. |
| Info | What happens at ten times read traffic? | The same, where every service that reads it has a cache beside it: nothing in the diagram says which of its reads that cache takes. |
| Info | Which service owns this database? | A database that more than one service or job writes to. One writer with any number of readers is not. |
| Info | What happens if the write and the event disagree? | A service that writes to a database and also sends to a queue. Asked once of the service, however many it writes to or sends to. |
| Consider | What happens when the data behind this cache changes? | A cache in use with no time to live. |
| Info | What happens when this cache is lost? | A cache in use with one instance. |
| Consider | What happens when this consumer stops? | A queue with one consumer, which a service or a job takes from. |
| Consider | What happens to a message that keeps failing? | A queue with no dead-letter, which a service or a job takes from. |
| Consider | What happens if this job stops halfway? | A job in use that cannot start again. |
| Consider | Who notices when this job does not run? | A job in use that nobody is told about. |
| Consider | What happens when retries pile onto a struggling dependency? | A connection that retries with no circuit breaker. |
| Consider | What happens if this goes through twice? | A connection that retries, is not said to be safe to repeat, and is not a read or a take. |
| High | What checks what this connection reads and writes here? | A line from a client app or a person straight to a database: one that writes, that does not say what it does, or that starts at a person. Also one to a cache that the line writes to. |
| Consider | What checks what this connection reads and writes here? | The same, to a store of files, where a direct upload or download may be what is meant; and from a client app that only reads a database, where a dashboard or a report may be what is meant. |
| Info | What checks what this connection reads and writes here? | The same, from a client app that only reads a database that can be made again, where the question is only about who may read. |
| High | Who may reach straight into this database? | A connection that reads or writes a database a bound decision guards, from any service but the one it permits (an invariant the drawing proves). Also one into that database whose direction or kind the check cannot read, which stays unverified until the connection says what it does. The decision is bound in the Decisions section; a drawing without a binding is asked nothing. |
| High | What happens when these calls go round in a circle? | A group of blocks that call each other, each waiting for the next to answer. Asked once for each, of the first call in it. |
| Consider | What happens if this call takes longer than its caller waits? | A call from a service or a job whose timeout, times its retries plus one, is more than the longest timeout any caller gives that block. Not asked where either time is empty or 0. |
| Info | What happens if this call takes longer than its caller waits? | The same, where the call outlasts only the least patient of several callers: nothing in the drawing says whose requests reach it. |
| Consider | What happens when retries stack on retries? | A line that retries where, along a path of calls that wait, the tries of each line multiplied together come to more than four. Asked even with a circuit breaker set and the line safe to repeat. |
| High | What happens when the peak arrives and it has one instance? | A block that says how many requests a second it takes, and runs one copy. Asked gently where autoscaling is on, since what it holds itself to is then the question. |
| Consider | What happens if every call behind this takes as long as it promises? | A connection with a latency target, where a path of calls behind it, each waiting for the next, already promises more in sum than it does. Only calls that wait are followed, and only the targets that are given are added. Asked once, naming the path that is longest. |
| Consider | Has a person checked this value? | A block or connection with a property that was inferred or generated and not confirmed. Confirming it keeps its origin and ends the question; changing the value drops the confirmation, and so does moving either end of a confirmed connection. |
| High | How does it meet its availability target with one copy? | A block that says how much of the year it is up, and keeps data in one replica or runs in one instance. |
| Consider | Who is allowed to call this? | A block that a person or a client app reaches directly, where nothing says who it lets in. |
| High | How do people outside the system reach this block? Only this system may call it. | A block that says only the system may call it, reached directly by a person or a client app. |
| High | What stops anyone writing to this store? | A store that says anyone may call it, and that something is joined to. |
| High | How does one tenant’s data stay apart from another’s? | A store drawn for many tenants, written by more than one service. |
| Consider | Is this store for one tenant or many? | A store that more than one service writes to, where the tenancy is not said. |
| Consider | How much data does this hold over time? | A store that a block with a decided rate writes to, where the size is not said. |
| Consider | Who owns this service? | Off by default (switch on in Packs, alone or with the Production readiness profile). A service, job or data store with no owner under About — its own, its group's, or the diagram's default. |
| Consider | Where is the runbook? | Off by default (the same). A service or job whose runbook under About is missing, or a link that would not open. |
| Consider | Where can you check this service’s health? | Off by default (the same). A service whose dashboard under About is missing, or a link that would not open. |

The question about hanging is not asked of a line that starts at a person, a client app, a load
balancer or a system run by someone else: nothing of the system waits behind them. The one about a
stalled stream is asked only where a service or a job is at one end of the stream, for the same reason.
The one about a client reaching a store is not asked of a line that only reads a cache: fetching
pictures, tiles or packages from one is how content reaches an app, and nothing in a drawing says
when that is not so.
The one about calls going round in a circle counts only lines that wait, so a message sent, a
take and a stream cannot be in one. It is asked once for each group of blocks that call each other,
however many circles run through it.
