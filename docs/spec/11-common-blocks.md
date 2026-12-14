# 11. Common blocks in core

Proposed on 13 December 2026, and built on 14 December 2026. What was built, and what was decided
for the owner, are in [What was built](#what-was-built).

From plan 2, task 2.3: "API gateway, CDN, search index, event log (Kafka-style, with partitions and
retention), and secrets or identity provider. Each needs sensible defaults, suggestions under
'Likely next', and a check against the 20 examples for new noise."

## What there is now

In the twenty examples, by what a block is named:

| What it is | Drawn as | Where |
| --- | --- | --- |
| An API gateway | a service, ten blocks | nine drawings |
| A CDN | a cache, three blocks; an external system, one | four drawings |
| A search index | a database, ten blocks | ten drawings |
| An event log | a queue: 46 queue blocks in all, none says a log | nineteen drawings |
| An identity provider | a service, three blocks; an external system, two | four drawings |
| Secrets | a service, two blocks; an external system, one | three drawings |

So each is asked today what the block it is drawn as is asked. The names are the least there are,
since they were found by searching for the words.

## The design

Five new block types in core. Each is a kind of a block that exists, so the rules go on asking what
they ask today, with the differences below. None brings a question of its own.

| Block | Is a kind of | Starts with | Asked differently |
| --- | --- | --- | --- |
| API gateway | service | Instances 2 | Not "What happens when this instance dies?": there are two. |
| CDN | cache | Time to live empty | Not "What happens when this cache is lost?": a CDN is in many places by what it is. |
| Search index | database | Replicas 1, and it can be made again | Not "How is this database brought back after a mistake?". Asked gently if the primary fails. |
| Event log | queue | Partitions 3, kept for 7 days, read by 1 group | Not "What happens to a message that keeps failing?": a reader that fails stays where it is and reads again. |
| Identity provider | external system | Not ours | Nothing. |

The category is the one of the block it is a kind of, so the blocks panel keeps its categories where
they are. The API gateway goes under Traffic, beside the load balancer.

**Likely next.** After a client app: an API gateway, and an identity provider. After an API gateway:
a service, and an identity provider. After a service: a search index, by a line that reads, and an
event log, by a line that sends. After an event log: a service, by a line that takes.

**Icons.** An API gateway, a CDN and an event log need one each. A search index has the database's,
and an identity provider the external system's, unless an icon of their own is wanted.

**The file.** [The diagram file](../diagram-file.md) and `src/model/schema.json` list the five
types.

## The check for noise

1. The twenty examples and the trap drawing define none of the five, so they must be asked exactly
   what they are today. The listing of their questions is compared before and after.
2. Then, in each example, every block named for one of the five is swapped for the new block: ten
   gateways, four CDNs, ten indexes, five identity providers. The questions are compared again. The
   only differences may be those in the table. Anything else that appears is noise, and is taken
   out before the pull request is opened.

## What the owner decides

1. **The defaults in the table**, or others. A default is what a person who drags the block and says
   nothing is taken to mean.
2. **Identity provider, as proposed, or a secrets store, or both.** Identity provider is the more
   often drawn, five blocks to three.
3. **A question for an event log of its own**, such as "What happens when a reader falls behind?".
   Not in the plan. It would be the first question about keeping up, which none of the rules asks.

## Pull requests, one change each

One per block. Each holds the block, its icon, its suggestions, the rule or rules that leave it
alone with a test for each, the README's table of blocks, `npm run schema`, and the two listings
from the check above.

## Done when

- Each block can be dragged from the panel and starts with what the table says.
- "Likely next" offers each where the design says.
- The twenty examples and the trap drawing are asked what they were, and the swapped drawings only
  differently as the table says.
- Seen in a browser at 1440 by 900 and at 1920 by 1080, in the three themes, and in an exported
  picture.

## Left out

- A question of their own for the other four.
- More blocks. After these five, the most often named in the twenty are an email, SMS or push
  provider (23 blocks in 11 drawings) and a payment provider (16 in 6). Both are an external system
  today, and may stay one.

## What was built

Built on 14 December 2026, one change for the five blocks together:

- The owner's decisions were taken as proposed: the defaults of the table; an identity provider and
  not a secrets store; no question of the event log's own for now.
- The five kinds sit in the core pack, each a kind of the block the table names, so the rules read
  them as they read the block they extend. Two rules leave the new kinds alone where the table says
  the question is not asked: a CDN is not asked about one instance, and an event log is not asked
  about messages that keep failing. Everything else the table says "not asked" about follows from
  the starting defaults: an API gateway runs two instances, and a search index is made again from
  other data.
- "Likely next" offers each where the design says, by suggestions from the core pack.
- The icons: an API gateway, a CDN and an event log have one each; a search index and an identity
  provider carry the icons of the blocks they extend.
- The check for noise is a test: every example and the trap drawing, with the blocks named for the
  five swapped for them, are asked nothing new, and lose only what the table settles. The twenty
  pictures were not committed; the test carries the measure instead.
- Where the build went past the proposal: the palette entry now allows a block that carries neither
  defaults nor properties of its own, taking both from what it extends — which is what the identity
  provider is.
