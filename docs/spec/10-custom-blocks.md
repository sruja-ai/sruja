# 10. Custom blocks

Proposed on 13 December 2026, and built on 14 December 2026. What was built, and one place where
the build went past the proposal, are in [What was built](#what-was-built).

From plan 2, task 2.2: "Let a user define a block type in the app: name, icon from the existing set,
colour token, category, and simple properties (number, yes/no, choice). It maps to a core type
(`service`, `database`, and so on) so the rules still apply. Saved in the diagram file, so a file
opens with its custom blocks anywhere. Update `docs/diagram-file.md` and `src/model/schema.json`
(`npm run schema`). Old files must still open."

## What there is now

- A block type comes from a pack. Core has ten: service, job, database, file store, cache, queue,
  load balancer, user, client app and external system, with group and note beside them.
- A block of a pack's own type says which core type it is a kind of, and gets that type's fields,
  its suggestions and every rule that asks about it. A patient record store is a kind of database,
  and is asked what a database is asked.
- The canvas can draw 38 icons.
- A block type that no pack on this browser defines opens as a plain block, with a warning, so a
  file never stops loading.

So a custom block needs nothing new in the rules or in the file: it is one more block type, and the
diagram is its pack.

## The design

**Defining one.** A sheet, **Custom blocks**, reached from the Packs button and from the right-click
menu of a block. It lists the custom blocks of the diagram and offers **New block**. A block has:

- **Name**, up to 40 characters. The app gives it an id made from the name, such as
  `paymentService`, changed if two would be the same.
- **Is a kind of**: one of the ten core types. This is what the rules go by.
- **Icon**: one of the 38, shown as they look.
- **Colour**: one of the twelve the blocks already use.
- **Category**: where it sits in the blocks panel. A new name makes a category, after the core's.
- **Properties**, up to eight. Each has a label, a kind (a number, yes or no, or a choice of up to
  eight), and for a number whether it may be empty. The key is made from the label.

**Drawing with one.** It sits in the blocks panel under its category, and is searched by its name.
It gets its core type's fields under its own. "Likely next" offers what the core type offers, and
offers the custom block wherever the core type is offered.

**Changing or deleting one.** One undo step each. Deleting a type with blocks on the canvas asks
whether they go too, or stay as plain blocks of the core type, keeping their names, connections and
that type's fields. A property taken away leaves its values in the file, where this version cannot
see them.

**In the file.** A new key, `blocks`, after `packs`:

```json
"blocks": [
  {
    "type": "paymentService",
    "label": "Payment service",
    "icon": "keyManagement",
    "colour": "#4F6BED",
    "category": "Payments",
    "extends": "service",
    "defaults": {},
    "props": [
      { "key": "fallsBack", "label": "Falls back to another provider", "type": "boolean" },
      {
        "key": "settlesIn",
        "label": "Settles in",
        "type": "enum",
        "options": [{ "value": "days", "label": "Days" }, { "value": "weeks", "label": "Weeks" }]
      }
    ]
  }
]
```

- `src/model/schema.json` describes the key, so an assistant can define a block in a file.
- A file without `blocks` opens as it does now.
- A file with `blocks`, opened in a version from before, opens: its custom blocks are plain blocks
  with the warning there already is for a type nothing defines.
- A block is checked as a pack's is when the file opens. One that is not well formed is left out
  and the message says which.
- At most 20 custom blocks in a diagram. A file with more is refused before anything changes, so none is lost
  without a word.

**Between diagrams.** A block copied to a diagram that lacks its type brings the type along. A share
link carries the file, so it carries them. An exported picture shows the icon and the colour.
Mermaid has shapes of its own, so it writes the name and stops.

## What the owner decides

1. **The colour**: one of the twelve, as proposed, so a diagram stays in the design system's look.
   Or any colour, for a pack a team wants to tell apart.
2. **A set kept in the browser**, offered to every new diagram. Left out here. Without it, a team
   that wants the same custom blocks in every drawing copies one block over, or writes the file.

## Pull requests, one change each

1. The file: the key, the checks, `npm run schema`, and [the diagram file](../diagram-file.md).
2. The sheet to define, change and delete, with the question before blocks go.
3. The blocks panel, the inspector, search and "Likely next" for a custom block. The twenty examples
   are asked the same as before: they define none.
4. Copying a block to another diagram.

## Done when

- A block defined in the app can be drawn at once, and is asked everything its core type is asked.
- Saved and reloaded, downloaded and opened in another browser, it is the same block.
- A file from before opens unchanged, and a file with a custom block opens in a version from before.
- The twenty examples and the trap drawing are asked what they were.

## Left out

- A block that is a kind of another custom block.
- A rule of one's own, written in the app. The rules stay in packs.

## What was built

Built on 14 December 2026:

- The file carries `blocks` after `packs` (spec 10), described in `src/model/schema.json` so an
  assistant can define a block in a file. The schema asks only for the id of the type: a block that
  is not well formed is left out when the file opens, with a word about which, and the drawing goes
  on loading. Twenty are kept, and a word says the rest were not.
- The drawing's own types are read as a pack made up for it, so the blocks panel, the search, the
  inspector, the suggestions and every rule read them as they read any pack — and the file's own
  list of packs is not touched.
- "Likely next" offers the block wherever the kind it extends is offered.
- The sheet under More lists the types, and defines one: a name (the id is made from it), the core
  kind it extends, an icon, one of the twelve colours, a category, and properties of its own, up to
  eight, each with a label and a kind. One undo step for defining, changing or taking away. Taking
  one away that blocks on the canvas use asks: they go with it, or stay as plain blocks of the kind
  they extended.
- Where the build went past the proposal: a block type may carry neither defaults nor properties of
  its own, taking both from what it extends.
- The two choices left for later: the icons shown as they look in the picker, and the properties
  editor's kinds beyond number, yes-or-no, a choice and words.

Changed on 23 December 2026, after #571:

- **Changing a defined type saves.** Until then **Change** answered that the type was "already
  defined", because saving went by way of defining: nothing could be changed, and a new name made a
  second type while the blocks already drawn stayed on the old one. A change now replaces the type
  where it stood, in one undo step. Its id stays, so the blocks drawn with it keep their type and
  their values and take the new name, icon, colour and fields.
- **A property can be a number, yes or no, a choice or text.** Up to eight options for a choice, and
  for a number whether it may be left empty. What the file fixes once a property is saved stays
  while the words change: the key of the property and the value of each option. A new key is told
  apart from the key of another property and from every field of the kind the type extends.
- **A name, a key or a value that would be shared is numbered or refused.** A new type gets an id
  made from its name, numbered where a type, a pack or a block on the canvas already has it. A name
  another type has, a name over 40 characters, a choice with fewer than two options or an option
  without a label is refused with a message at its field, and the focus goes there.
- **Two changes are held back while a block on the canvas holds the value.** The kind of a saved
  property cannot change, and an option that a block has chosen cannot be removed. Either would
  leave the block with a value its field does not take. The control is disabled and says why. Any
  other change with that effect, such as one to the kind the type extends, is refused at its field
  with the name of the block. A new property never takes over a value left by one since removed.
- **Colours are named tiles and icons are drawn.** The colours are the ones the core blocks are
  drawn in, each with its name; the icons are every picture the canvas can draw, with the icon of
  the kind it extends among them. Both are radio groups, so the arrow keys move and choose.
- **A half-written type is not lost to a stray press.** A press beside the sheet leaves it open. Escape in the editor returns to the list.
  Close or Cancel, with changes not saved, asks whether to keep editing or discard.
  After saving, cancelling or removing, the focus goes to the control that comes next.
- **Block library**, under the list, adds types from a file and saves them as one:
  see [block libraries](../block-library.md).
