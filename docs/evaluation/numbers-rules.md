# The rules of 14 December: numbers, access and tenancy

On 14 December the app was given the optional numbers of [spec 14](../spec/14-numbers.md) —
requests per second, data size, latency target, availability target — and, with them, fields for
who a block lets in and whether a store holds one tenant or many, and nine rules that ask about
what is given. This page records how the twenty drawings of [the evaluation](SUMMARY.md) and the
trap drawing fared under the new rules, beside the reports of the passes before.

## How it was run

- The same way the passes before were run: each drawing in `examples/` was read, checked the way
  the app checks it when it is opened, and asked its rules, from the command line and through the
  app's own code. Nothing was drawn again; the drawings say nothing of the new fields, so the
  number rules had nothing to read.
- Every question the nine rules asked was read, against the same standard as the passes before: a
  question is noise where a person at the review would not want it asked, about that thing.

## What was found and fixed

- **The door question was asked of the person's own app.** The rule about a block whose access is
  unsaid asked "Who is allowed to call this?" of the client apps themselves — of a browser, of a
  phone, of a CLI — wherever a person was drawn using one. A person's own app is not a door of the
  system, and nothing is decided about who may use it. The rule now asks only of the blocks inside
  the system, and a system run by someone else is left out with them. Found across many drawings;
  fixed once, and all twenty re-run.
- Nothing else was found wrong. What remains, below, is what the rules ask on purpose.

## What the rules ask on the twenty, and on the trap

The number rules — the rate on one instance, the chain of latency targets, the availability target
on one copy — ask nothing anywhere: no drawing gives a number, exactly as spec 14 expects. The
questions that follow a decision — the size of a store behind a decided rate, the tenancy of a
store several services write — and the questions about the door ask as follows. Each line is one
drawing: the count of all its questions, then the new ones with the block each is asked of.

| assistant-over-documents: 23 questions, new: access-unsaid on publicLb, access-unsaid on api, tenancy-unsaid on historyDb, tenancy-unsaid on usageDb
| bank-nightly-batch: 15 questions, new: access-unsaid on mft, access-unsaid on reconConsole, tenancy-unsaid on landingStore, tenancy-unsaid on ledgerDb
| code-hosting-ci: 27 questions, new: access-unsaid on cdnCache, access-unsaid on webLb, access-unsaid on api, access-unsaid on gitLb, tenancy-unsaid on repoDb, tenancy-unsaid on gitCache, tenancy-unsaid on gitStore
| coding-agent: 17 questions, new: access-unsaid on cli, tenancy-unsaid on codeTree, tenancy-unsaid on kvCache
| collaborative-editor: 22 questions, new: access-unsaid on searchsvc, access-unsaid on exportsvc, access-unsaid on perm, access-unsaid on authsvc, access-unsaid on blobSvc, access-unsaid on edgeLb, tenancy-unsaid on docmeta
| fleet-telemetry: 23 questions, new: access-unsaid on ota, access-unsaid on delivery, access-unsaid on dashWeb, access-unsaid on lb1, access-unsaid on lb2, tenancy-unsaid on lake
| hospital-appointments: 70 questions, new: access-unsaid on lb, access-unsaid on integrationSvc, access-unsaid on biDash, tenancy-unsaid on emr
| maps: 26 questions, new: access-unsaid on cdnCache, access-unsaid on edgeLb, access-unsaid on pingsQueue, access-unsaid on imageryPipeline, tenancy-unsaid on baseMapDb, tenancy-unsaid on trafficDb
| messaging: 27 questions, new: access-unsaid on groupsvc, access-unsaid on mediasvc, access-unsaid on callsvc, access-unsaid on turn, access-unsaid on authsvc, access-unsaid on contactsvc, access-unsaid on edgeLb, tenancy-unsaid on profileDb, tenancy-unsaid on mediastore, tenancy-unsaid on msgstore
| ml-platform: 13 questions, new: access-unsaid on notebooks, tenancy-unsaid on models
| multi-tenant-saas: 26 questions, new: access-unsaid on lb, access-unsaid on tenantMover, tenancy-unsaid on sharedDb, tenancy-unsaid on shardDb, tenancy-unsaid on configDb, tenancy-unsaid on billingDb, tenancy-unsaid on redisCache
| notification-fanout: 15 questions, new: access-unsaid on templateAdmin, access-unsaid on webhookReceiver, tenancy-unsaid on deliveryDb
| online-store: 28 questions, new: access-unsaid on mediaRenditions, access-unsaid on apiLb, access-unsaid on delivery, tenancy-unsaid on searchIndex, tenancy-unsaid on inventoryDb
| order-saga: 34 questions, new: access-unsaid on warehouseConsole, access-unsaid on lb, access-unsaid on paymentSvc, access-unsaid on stockSvc, access-unsaid on shippingSvc, tenancy-unsaid on stockDb, tenancy-unsaid on dedupCache
| payments-api: 38 questions, new: access-unsaid on dashboard, access-unsaid on settlementFiles, access-unsaid on publicLb, tenancy-unsaid on settlementFiles, tenancy-unsaid on payDb, tenancy-unsaid on ledgerDb
| ride-hailing: 27 questions, new: access-unsaid on apiLb, access-unsaid on wsGw, access-unsaid on posIngest, tenancy-unsaid on ledgerDb, tenancy-unsaid on driverDb
| social-feed: 25 questions, new: access-unsaid on dmGateway, access-unsaid on gLb, access-unsaid on cdn, access-unsaid on reviewConsole, tenancy-unsaid on postsDb
| video-meeting: 22 questions, new: access-unsaid on mmr, access-unsaid on auth, access-unsaid on sched, access-unsaid on billing, access-unsaid on sigLb, access-unsaid on turn, access-unsaid on tunnel, tenancy-unsaid on presenceCache, tenancy-unsaid on acctDb
| video-platform: 24 questions, new: access-unsaid on gLb, access-unsaid on cdn, access-unsaid on liveIngest, access-unsaid on chatGateway, tenancy-unsaid on videoDb
| web-search: 16 questions, new: access-unsaid on adsConsole, access-unsaid on console, access-unsaid on edgeLb
| trap: 11 questions, new: access-unsaid, access-unsaid, tenancy-unsaid

Of the twenty drawings, none lost a question and none was asked something about a number it had not given. The questions asked are about the door of the system and about the stores several services write — the follow-ups the rules mean to ask while a decision is open.
