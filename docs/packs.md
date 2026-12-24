# Writing a pack

Blocks, properties and rules all come from packs. The four that ship with the app are described in
the [README](../README.md#packs). This is how another is written, and what the guidance is for.

## The blocks of the core pack

| Block | Is a kind of | What it starts with | Where it sits |
| --- | --- | --- | --- |
| Service | — | One instance, stateless | Compute |
| Database | — | One replica, no backups, cannot be made again | Data |
| File store | — | Three copies, can be made again | Data |
| Cache | — | Three instances, TTL 300s | Data |
| Queue | — | Two consumers, no dead-letter queue | Messaging |
| Event log | Queue | Three partitions, kept seven days, one group of readers | Messaging |
| Load balancer | — | Two instances | Traffic |
| API gateway | Service | Two instances | Traffic |
| User | — | — | People |
| Client app | — | — | Clients |
| External system | — | Run by others | External |
| Identity provider | External system | Run by others | External |
| Job | — | Restarted when it stops | Compute |
| General | — | — | Base for custom types |
| Group, Note | — | — | Containers, Annotations |

## Add a pack

1. Create a folder under `src/packs/` with a `manifest.ts` that exports `manifest`. That is all: the
   folder is found when the app is built, and no other file needs editing.
2. Describe the blocks, the properties and the rules.
3. Add a test beside the manifest, with a firing and a non-firing case for each rule.

```ts
import type { PackManifest } from '../types.ts'

export const manifest: PackManifest = {
  id: 'payments',
  name: 'Payments',
  version: '1.0.0',
  description: 'Questions about moving money.',
  requires: ['core'],
  rules: [
    {
      id: 'pay-card-number-in-a-service',
      severity: 'high',
      appliesTo: ['service'],
      when: { prop: 'seesCardNumbers', eq: true },
      question: 'What keeps card numbers out of this service?',
      why: 'A service that sees whole card numbers is in the scope of every audit of card data, and so is everywhere it logs.',
      suggestion: 'Tokenise at the edge, so that no service of ours sees a whole card number.',
    },
  ],
  // `seesCardNumbers` is this pack's own: added to a service here, and offered in the inspector under the pack's name.
  propertyExtensions: [{ targets: ['service'], props: [{ key: 'seesCardNumbers', label: 'Sees card numbers', type: 'boolean', hint: 'Whole card numbers reach this service.' }] }],
}
```

A rule written as data asks its question about every block or connection that `appliesTo` names and
that matches `when`. `appliesTo` lists block types, `node`, `edge`, or a tag written `#stores-data`.
A condition compares properties (`eq`, `ne`, `in`, `gt`, `gte`, `lt`, `lte`, `isSet`, `isEmpty`,
`includesAny`), asks about connections (`hasIncoming`, `hasOutgoing`, `from`, `to`) and combines with
`all`, `any` and `not`. A rule that needs more than that is a TypeScript function with an
`evaluate(context)` in the pack's folder. The twenty-five in `src/packs/core/rules/` are the examples.

Inside `evaluate`, `raise(targets)` turns the blocks or connections a rule is worried about into its
questions. A rule can ask about some of them with another strength, or with other words to explain
and advise, than its own: `raise(targets, { severity: 'warn', why: '…', suggestion: '…' })`. The
question stays the rule's, so a question put aside stays put aside. `no-timeout` asks gently while no
timeout has been chosen, and firmly when there is none on purpose.

Inside `evaluate`, `isA(node, 'service')` says whether a block is of a type or a special kind of it, and
`isTagged(node, 'stores-data')` whether it does what a tag says.

Nothing is asked about the inside of one program unless a rule says it asks about it. A line that depends on
something or implements it, a line between two blocks tagged `in-process`, and a block that only stands in for one
drawn in full in another diagram are left out of every rule but one written with `inside: true`:
`{ id: '…', severity: 'warn', question: '…', why: '…', inside: true, evaluate(context) { … } }`. A rule that is
set off by a line and asks about a block needs none of this, since it goes by what its question is asked about.

A note is never asked about. `node` in `appliesTo` names every block that is neither a group nor a
note, and inside `evaluate` the `nodes` and `edges` of the context hold neither a note nor a
connection drawn to one.

Things to know when writing a pack:

- `extends` makes a block a special kind of another one. A patient record store extends `database`,
  so it has a database's properties, shape and rules.
- `docs` on a block is the address of the page of the provider's own documentation that names the
  service, beginning `https://`. It is checked when the pack loads, shown in the inspector as **On
  the provider's documentation**, and is how a pack keeps its service names honest: a test beside
  the manifest holds the day each name was last checked against its page.
- `tags` say what a block does, such as `stores-data` or `short-lived`, so one rule can apply to
  every block that does it.
- Core asks a question about each property of its blocks and connections that leaves something
  open, and says nothing about a property that only describes a design, such as autoscaling. [The
  README lists them](../README.md#what-the-core-pack-asks). A pack's rule should ask something core
  cannot: about a property the pack adds, or about a block of its own. A second question about the
  same fact is one more card at the review.
- A block that `extends` a core block gets that block's questions too. A pack's queue is asked about
  a dead letter as any queue is, so the pack need not ask again.
- A type that extends `general-concept` has no built-in questions about its type. Use it for a concept whose
  type is decided and which none of the other core kinds describe. Unclassified means that the
  type still needs to be decided. A policy can target the custom type, `general-concept` or `node`.
  Questions about its connections or unconfirmed evidence still apply.
- `suggestions` say what usually comes after a block, and `interaction` is what the new connection
  then does: a line to a queue `sends` from the first moment. A reason is shown in the two lines the
  blocks panel gives it, so it has to be short enough to be read whole there: 45 characters or fewer.
- A rule with `defaultOff: true` asks nothing until the diagram switches it on, under Packs. Core's
  three readiness questions (`core-no-owner`, `core-no-runbook`, `core-no-dashboard`) also stand
  together behind one switch, the Production readiness profile (`src/packs/core/readiness.ts`); each
  is still available on its own, and the profile touches only those three.
- Rule ids must be unique across the packs that are on. A pack that repeats one cannot be switched
  on while the other is, and a message says why.
- A manifest that does not hold together is listed in the Packs menu with what is wrong, and cannot
  be switched on. The rest of the app keeps working.
- A pack's code is fetched the first time it is needed: when the Packs menu is opened, or when a
  diagram that lists it is opened. Packs ship with the build and are never loaded from a file or a
  URL at runtime.

## Guidance only

The healthcare pack brings privacy and ethics questions into the design stage. It is not legal
advice. Its notice is shown with its questions: "Design prompts only. Not legal advice. Confirm
requirements with your legal and compliance team."

The brief also keeps three words out of the interface and the exports: `compliant`, `pass` and
`fail`. There is no score anywhere. `src/wording.test.ts` reads the sources and fails if one of the
words turns up.
