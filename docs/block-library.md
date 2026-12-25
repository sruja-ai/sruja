# Block libraries

A block library lets a team define its own services and resources once and use them in many diagrams.
It is a JSON file you keep wherever your team keeps shared files, such as a repository.

## Choose a kind and a shape

In **More → Custom blocks → Add a block type**, choose **Is a kind of** for the review rules
and **Shape** for the outline. This is the default for every block of this type.

To draw a single block differently, select it and choose **Properties → Shape of this block**.
The same control works for built-in types. **Card** keeps a rectangular outline even if the
type changes. **Default** restores the outline from the type. The legend shows each combination
you used. The drawing, SVG and PNG keep these choices. Mermaid uses its own shapes by kind.

Older editors reject files with individual outlines. Choose **Default** on each changed block
before exporting JSON for someone using an older version.

- On a system diagram, a team might draw its payment service as a cylinder. Choose **Service**
  if it runs the payment logic. Drawing a cylinder does not give it database checks.
- Inside that service, a team might draw an approval slip as a document. Choose **General**
  if none of the built-in kinds fits. Built-in questions do not cover General. Team policies can.

The shapes are visual conventions. They do not enforce UML rules.

## Make one

1. Open **More → Custom blocks** and define the block types.
2. Choose **Save these types as a library**.
3. Give it a name, an id such as `acme.platform` and a version, then download it.

Keep the same id in every version. Change the version whenever the types change.

## Add or update

In another diagram, open **More → Custom blocks** and choose the file under **Add from a library file**.
A preview lists each type before anything changes:

| Status | Meaning |
| --- | --- |
| New | The diagram does not have the type. It is added. |
| Unchanged | The diagram has the same type already. |
| Changed | The type came from this library and is different in this version. The preview names each field and how many blocks use the type, and a block whose value the new version does not take. |
| Conflict | The type was defined in the diagram, was changed there after it was added, or came from another library or pack, and is different. Nothing is added until you remove it from the diagram or give it another id in the library. |

Adding or updating is one undo step. Blocks already drawn keep the values they have. A type that the new
version no longer has stays in the diagram. To go back later, add the earlier version of the file.

A type you change in the diagram is the diagram's own from then on, so an update never overwrites your change.
To use the library's again, remove the type from the diagram and add the library.

Each diagram keeps its own copy of the types, so it opens and can be shared without the library file.

## The file

[`src/model/block-library.schema.json`](../src/model/block-library.schema.json) is the schema.

```json
{
  "schemaVersion": 1,
  "id": "acme.platform",
  "name": "Acme platform",
  "version": "1.0.0",
  "maintainer": "Platform team",
  "blocks": [
    {
      "type": "paymentLedger",
      "label": "Payment ledger",
      "colour": "#0E9F8A",
      "category": "Payments",
      "extends": "database",
      "shape": "cylinder",
      "defaults": { "replicas": 3, "tier": "gold" },
      "props": [
        { "key": "tier", "label": "Tier", "type": "enum", "options": [{ "value": "gold", "label": "Gold" }, { "value": "silver", "label": "Silver" }] }
      ]
    }
  ]
}
```

- A library has up to 20 types, and so does a diagram.
- Each type extends one core type, and the review rules read it as that type.
- Use `"extends": "core.general"` for a contract, a team, a site or another concept the built-in types
  do not describe. General is available in the type editor. The block picker offers the types you
  make from it. Your blocks still have a name, owner, notes and the properties you define.
  Built-in questions do not cover their type. Your policies can target the custom type, `core.general`
  or `node`. Connections still have their own questions.
- `shape` controls the outline. Use `cylinder`, `hexagon`, `pill` or `document`, or leave it out for a card.
  Earlier versions refuse a library file that contains `shape`.
- `defaults` can set the properties of the core type and the ones in `props`.
- A library is only data. Nothing in it is run, and no address in it is fetched. A file with an unknown
  field, a newer `schemaVersion` or any other problem is refused whole, with a line for each problem.

Versions before General refuse a library whose type extends `core.general`, because it is an unknown
core type. An existing diagram opens in those versions and keeps its custom type, properties and
shape (if supported). Without its base, the custom type loses the inherited icon. The import shows
no warning. A block whose own type is `core.general` opens as a plain block, with an unknown-type notice
in Properties.

Check a file or preview an update without a browser using [`sruja library`](cli.md).
