# 13. Cloud packs

Proposed on 13 December 2026, and built on 14 December 2026 — both packs, since neither outside
tester was known to be waiting. What was built, and what the build went past the proposal with, are
in [What was built](#what-was-built).

From plan 2, task 2.5: "AWS and Azure packs, following `docs/packs.md` and the GCP data lake pack as
the model. Verify each service name against official documentation and cite the source in the pack.
Keep it small: compute, storage, databases, messaging, networking."

## What there is now

- Three packs: core, the GCP data lake (24 blocks, a starter with three zones, six layers,
  suggestions, six questions and a sample diagram) and healthcare in India.
- A pack is a folder with one file. It is found when the app is built and fetched the first time it
  is needed, so a pack costs nothing until the Packs menu is opened or a diagram that lists it.
- A block that is a kind of a core block gets that block's fields and every question asked about it.
- A block entry has nowhere to say where its name comes from.

## The design

**Two packs, AWS and Azure.** About sixteen blocks each, in the five families:

| Family | Blocks | Each is a kind of |
| --- | --- | --- |
| Compute | 3 | service, or job |
| Storage | 2 | file store |
| Databases | 4 | database, or cache |
| Messaging | 3 | queue |
| Networking | 3 | load balancer, or external system |
| Identity | 1 | external system |

**The name is the provider's.** Each block is named as the provider's own documentation names the
service on the day it is built, not as it is usually called. A block gets one new key, `docs`, with
the address of that page. A test beside the manifest holds, for each block, the day its name was
checked, so the next check knows how old the last one is. The inspector shows the address under the
block as **On the provider's documentation**.

**The defaults are the provider's.** What a block starts with is what the service does when nothing
is chosen, taken from the same page. A managed relational database starts with backups on, where the
provider turns them on. A block whose service is in several places by what it is, as a CDN is,
starts with more than one instance. Nothing is guessed: where the page does not say, the block
starts as the core block it is a kind of.

**No question of their own at first.** Core already asks of each block what it asks of the block it
is a kind of. A question about a service's own setting can come when outside testing says which
one is wanted.

**Suggestions**, between the pack's blocks and with core's: a client app is offered the provider's
CDN, a service its database, a job its queue.

**A starter and a sample diagram** for each, as the GCP data lake pack has: a request coming in
through the provider's load balancer to its compute, a database behind it, a cache beside it and a
queue to one side.

**Names.** The service names belong to their owners. The pack's notice says that nothing here is
made or endorsed by them, and no logo is drawn: the icons are from the set the canvas has.

## What the owner decides

1. **Both packs, or one first.** One first is recommended: whichever outside testers use. The
   second then takes a day, having the first as its model.
2. **Defaults from the documentation**, as proposed, or blocks that start as the core block they are
   a kind of, with nothing of the provider's.
3. **A question of their own now**, about a setting each service has. Recommended against until the
   testers say which ones they miss.

## Pull requests, one change each

1. The `docs` key on a block, shown in the inspector, checked when a pack loads, and written in
   [the pack guide](../packs.md).
2. The blocks of the first pack, with the day each name was checked.
3. Its suggestions, its starter and its sample diagram.
4. The second pack, in the same three.

## Done when

- Each block's name is the one on the page it names, and the day of the check is in the pack.
- A sample diagram for each pack opens in one click, is drawn with nothing on top of anything, and
  is seen in a browser at 1440 by 900 and at 1920 by 1080, in the three themes.
- "Likely next" offers a pack's block where it offers the core block it is a kind of.
- The twenty examples and the trap drawing are asked what they were: they list neither pack.
- The README says what each pack holds.

## Left out

- A third provider. Google Cloud has the data lake pack, not a general one.
- Prices, regions and sizes. The pack says what a service is, not what it costs.
- A pack that can be loaded from a file or an address. [The pack guide](../packs.md) keeps packs
  with the build.

## What was built

Built on 14 December 2026, both packs in the order the pull requests name:

- **The `docs` key.** A block may carry the address of the page of the provider's documentation
  that names it, beginning `https://`, checked when the pack loads and shown in the inspector as
  **On the provider's documentation**. Written in [the pack guide](../packs.md).
- **The AWS pack.** Sixteen blocks: EC2, Fargate and Lambda (compute); S3 and EFS (storage); RDS,
  Aurora, DynamoDB and ElastiCache (databases); SQS, SNS and EventBridge (messaging); Elastic Load
  Balancing, API Gateway and CloudFront (networking); IAM (identity). The names were checked
  against Amazon's documentation on 14 December 2026; the test beside the manifest holds the day
  and the page for each, so the next check knows how old the last one is. Where the documentation
  says what a service starts with, the block starts there: Lambda retries an asynchronous run,
  S3 Standard keeps a file in at least three places, RDS takes automated backups from the day it
  is made, Aurora keeps six copies of the data, CloudFront keeps a copy for a day where the origin
  says nothing, IAM is part of the account. Where it says nothing, the block starts as the core
  block it is a kind of.
- **Its suggestions, starter and sample.** A client app is offered CloudFront, a service RDS, a
  job SQS; the starter is a request through the load balancer with the database behind it, the
  cache beside it and the queue to one side; the sample, **Orders on AWS**, opens in one click with
  a scenario to play.
- **The Azure pack**, in the same three: Virtual Machines, Container Apps and Functions; Blob
  Storage and Azure Files; SQL Database, PostgreSQL, Cosmos DB and Cache for Redis; Service Bus,
  Event Hubs and Queue Storage; Load Balancer, API Management and Front Door; Entra ID — checked
  against Microsoft's documentation the same day, with the same test beside it, its starter and
  its sample, **Orders on Azure**.
- What the build went past the proposal with: CloudFront and Front Door are drawn as kinds of the
  CDN the core pack has, rather than as load balancers, since that is what they are and the core
  block already carries the cache questions; and both packs were built rather than one, since
  neither outside tester was known to be waiting.
