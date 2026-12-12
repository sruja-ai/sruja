# Writing a pack

Blocks, properties and rules all come from packs. The three that ship with the app are described in
the [README](../README.md#packs). This is how another is written, and what the guidance is for.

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
      id: 'pay-queue-without-dead-letter',
      severity: 'warn',
      appliesTo: ['queue'],
      when: { prop: 'deadLetter', eq: false },
      question: 'Where does a payment message go when it keeps failing?',
      why: 'Without a dead-letter queue, a message that keeps failing is retried forever and can block the ones behind it.',
      suggestion: 'Switch on a dead-letter queue, and decide who handles what lands in it.',
    },
  ],
}
```

A rule written as data asks its question about every block or connection that `appliesTo` names and
that matches `when`. `appliesTo` lists block types, `node`, `edge`, or a tag written `#stores-data`.
A condition compares properties (`eq`, `ne`, `in`, `gt`, `gte`, `lt`, `lte`, `isSet`, `isEmpty`,
`includesAny`), asks about connections (`hasIncoming`, `hasOutgoing`, `from`, `to`) and combines with
`all`, `any` and `not`. A rule that needs more than that is a TypeScript function with an
`evaluate(context)` in the pack's folder. The five in `src/packs/core/rules/` are the examples.

Inside `evaluate`, `raise(targets)` turns the blocks or connections a rule is worried about into its
questions. A rule can ask about some of them with another strength, or with other words to explain
and advise, than its own: `raise(targets, { severity: 'warn', why: '…', suggestion: '…' })`. The
question stays the rule's, so a question put aside stays put aside. `no-timeout` asks gently while no
timeout has been chosen, and firmly when there is none on purpose.

A note is never asked about. `node` in `appliesTo` names every block that is neither a group nor a
note, and inside `evaluate` the `nodes` and `edges` of the context hold neither a note nor a
connection drawn to one.

Things to know when writing a pack:

- `extends` makes a block a special kind of another one. A patient record store extends `database`,
  so it has a database's properties, shape and rules.
- `tags` say what a block does, such as `stores-data` or `short-lived`, so one rule can apply to
  every block that does it.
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
