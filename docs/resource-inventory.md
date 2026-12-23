# Compare a resource inventory with a diagram

`sruja resources` reads local files only. It writes nothing, needs no credentials, and never provisions resources.

A mapping describes how your company's resource types and attributes correspond to diagram blocks and properties. An inventory records what one source observed in one environment. Keep the same resource ID when a name changes.

## Compare in the browser

Open **More → Compare with what is deployed… → Resource inventory**. Choose a mapping JSON file and an inventory JSON file. The comparison shows the source, environment, observation time and coverage. It flags observations over 30 days old and observations older than a confirmed one. The files stay in the browser.

Use **Results** to see matched, proposed, ambiguous, absent and unknown results, resources outside the diagram, and comparison notes. In **Proposed**, confirm one match or use **Confirm all proposed** to save them in one undo step. In **Ambiguous**, choose a candidate block explicitly and confirm that choice. **Forget match** removes a saved binding. If the file you opened had conflicting matches for one resource, that resource is left out of **Proposed** and listed in **Comparison notes**. Choose **Forget conflicting matches** there to match it again by name. The conflict is remembered until you reload the page. Confirmations follow the resource ID within its source and environment, so they still apply after a rename or a repeated import.

In **Matched**, open **Properties** and choose **Use inventory value** for the property you want to update. Each property update is one undo step. A partial inventory leaves unobserved blocks unknown. A complete inventory can show an absence. Neither result removes blocks. **Comparison notes** names sensitive attributes and omits their values.

## Example

Save this as `mapping.json`. Acme's registry calls its ledger tier `serviceClass` and uses `premium` for the diagram's `gold` tier.

```json
{
  "schemaVersion": "sruja.resource-mapping/1",
  "id": "acme.platform",
  "name": "Acme platform",
  "version": "1.0.0",
  "resources": [
    {
      "resource": "acme/ledger",
      "block": "acmeLedger",
      "fields": [
        { "from": "serviceClass", "to": "tier", "values": { "premium": "gold" } },
        { "from": "copies", "to": "replicas" }
      ]
    }
  ]
}
```

Save this as `inventory.json`. The observation time includes a time zone. `source` and `environment` identify the scope of the snapshot.

```json
{
  "schemaVersion": "sruja.resource-inventory/1",
  "source": "acme-registry",
  "environment": "production",
  "observedAt": "2026-12-24T08:00:00Z",
  "revision": "export-42",
  "resources": [
    {
      "id": "ledger/007",
      "type": "acme/ledger",
      "name": "Orders Ledger",
      "attributes": { "serviceClass": "premium", "apiToken": "example-secret-keep-out-of-output" },
      "sensitive": ["apiToken"]
    }
  ]
}
```

Save this as `diagram.json`. The custom block extends `database`, so it also has the `replicas` property.
The diagram already has a confirmation for `ledger/007`. Acme has since renamed the resource
from “Orders Ledger v1” to “Orders Ledger”, and the diagram block is now called “Ledger Store”.

```json
{
  "version": 1,
  "blocks": [
    {
      "type": "acmeLedger",
      "label": "Acme ledger",
      "colour": "#018875",
      "category": "Acme",
      "extends": "database",
      "defaults": { "tier": "silver" },
      "props": [{ "key": "tier", "label": "Tier", "type": "text" }]
    }
  ],
  "nodes": [
    { "id": "orders", "type": "acmeLedger", "name": "Ledger Store", "props": {} },
    { "id": "billing", "type": "acmeLedger", "name": "Billing Ledger", "props": {} }
  ],
  "edges": [],
  "resourceMatches": [
    {
      "source": "acme-registry",
      "environment": "production",
      "resourceId": "ledger/007",
      "block": "orders",
      "name": "Orders Ledger v1",
      "observedAt": "2026-12-23T08:00:00Z",
      "revision": "export-41"
    }
  ]
}
```

```sh
sruja resources mapping.json
sruja resources mapping.json inventory.json diagram.json
```

The first command checks the mapping file on its own. The second checks block types and properties against the diagram and compares the files. With a recent observation, it prints the following.

```text
Inventory "acme-registry" / "production" observed at 2026-12-24T08:00:00Z (partial)
Matched "Orders Ledger" ("ledger/007") → "Ledger Store" ("orders")
  Resource name changed from "Orders Ledger v1" to "Orders Ledger"
  "replicas": attribute "copies" not stated
  "tier" differs: diagram "silver", inventory "gold"
Unknown from partial inventory "Billing Ledger" ("billing")
Resource "ledger/007" marks attribute "apiToken" as sensitive. Its value was skipped.
```

## Read the result

A confirmed match uses the saved resource and block IDs in the same source and environment,
even after either name changes. A comparison reports a missing block or conflicting confirmations.
If one resource is split into new IDs, the new resources need their own confirmations. An
observation older than a confirmation in its scope is marked as older than confirmed.

A proposed match pairs one resource and one block of the mapped type by name, ignoring case and punctuation. If more than one resource or block competes, the command lists the candidates. The CLI makes no confirmations. It counts unmapped types and skips people, client apps, external systems, groups, notes and stand-ins.

Use `"complete": true` only when the file contains the whole inventory for that scope. Without it the file is partial. A partial inventory cannot show that something is gone. An absence in a complete file describes that observation. Use `--max-age-days N` to change when the command calls an observation old. The default is 30 days.

Only mapped attributes are compared. `values` can translate strings, numbers, booleans or `null` using their text as keys. An unlisted translation uses the original value. Comparison uses the property as set on the block or its default. A missing attribute is reported as not stated. Sensitive attributes are named and their values are omitted.

A file can be up to 5 MiB. A mapping can hold up to 250 resource types with up to 64 fields each. An inventory can hold up to 5,000 resources with up to 128 attributes each. A result that repeats more than 20 million characters is refused with a message. Use `--json` for structured output. A completed comparison exits 0, including differences and open questions. Invalid input exits 2 with diagnostics on standard error. [CLI commands and exit codes](cli.md)
