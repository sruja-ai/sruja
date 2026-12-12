# Palettes

> Sections referred to by name are listed per file in `README.md`.

## GCP data lake pack

This is the first domain pack, built for the data lake talk. It gives a palette of Google Cloud data services, the usual lake zones and stage layers, a few data properties, and a sample diagram with flows. It is also the first real test of the pack format.

**Scope note:** the talk needs this pack early, but the full pack system is Phase 2. For the talk, ship it as a bundled palette with default properties, the zones and layers, and the sample diagram. Do not wait for the registry, the packs menu or the rule evaluator. Structure the files in the pack format from the start so that migrating to the full pack system is only wiring.

**Verify before the talk:** the service names, icons and behaviours below were gathered from secondary sources and memory. Confirm each against Google Cloud's own documentation, and use official icons only as their terms allow. Where a block is not certain, keep the name generic.

### Pack manifest

- **Id:** gcp-data-lake. **Name:** GCP data lake. **Requires:** core. **Version:** 0.1.0.
- Contains a palette, default zones, default layers, a sample diagram and sample flows. Rules are optional and can be added later.

### Palette

Each block has a label, a category, a colour tied to its category, a short description, and the default properties shown.

| Category | Block | Notes and key properties |
| --- | --- | --- |
| Sources | Source system | Generic application or database. Properties: kind, owner. |
| Sources | SaaS application | External software as a service. Properties: vendor, thirdParty true. |
| Sources | On-premises system | Properties: network link, owner. |
| Sources | Event producer | Apps, devices or sensors emitting events. |
| Sources | File drop | Batch files from partners or internal teams. |
| Ingestion | Pub/Sub | Real-time messaging. Properties: topics, retention, ordering. |
| Ingestion | Datastream | Change data capture from databases. Properties: source type. |
| Ingestion | Storage Transfer Service | Bulk or scheduled file transfer into the lake. |
| Ingestion | Dataflow | Batch and streaming pipelines. Properties: mode batch or streaming, autoscaling. |
| Storage | Cloud Storage | The lake itself. Properties: location, storage class, encryption, retention, versioning, zone. |
| Storage | BigQuery | Warehouse and analytics. Properties: location, dataset, encryption, partitioning, access control. |
| Storage | Bigtable | Low-latency serving store, for designs that need it. |
| Storage | BigLake | Optional. Unified access over lake and warehouse. |
| Processing | Dataproc | Spark and Hadoop jobs. Properties: ephemeral true or false. |
| Processing | Dataflow pipeline | Transformation stage. Can share the Dataflow block with a mode property. |
| Processing | BigQuery SQL transform | In-warehouse transformation. |
| Orchestration | Cloud Composer | Workflow orchestration based on Airflow. |
| Orchestration | Scheduler | Time-based triggers. |
| Governance | Dataplex | Discovery, quality and lineage. Optional. |
| Governance | Data catalog | Metadata and search. Optional. |
| Governance | IAM | Access and roles. Properties: roles, service accounts. |
| Governance | Key management | Encryption keys. Properties: customer managed true or false. |
| Governance | Monitoring and logging | Operational visibility. |
| Consumption | Looker or BI tool | Dashboards and reports. |
| Consumption | Notebook | Data science workspace. |
| Consumption | Vertex AI | Machine learning. Properties: model, data class. |
| Consumption | API or application | Downstream consumers. |

Start with about fifteen blocks for the talk, choosing the ones the real architecture uses. Add the rest later. Each GCP block declares extends, naming the core type it behaves like, such as queue for Pub/Sub or database for BigQuery, as set out in Naming and model conventions. It uses the pack's category, icon and colour to look like the real service.

### Zones and layers

Zones are groups, from the Groups and layers section, and layers are the stage bands.

- **Default zones:** raw, curated and consumption, shown as three groups inside a data lake group. An optional sandbox zone sits beside them.
- **Default layers, left to right:** sources, ingestion, storage and processing, serving and consumption. Governance and security is a vertical band that spans all of them.
- **Zone properties:** description, owner, data classification, retention, and quality expectation.

### Suggestions for the palette

When a block is selected, the palette strip suggests likely next blocks, with a short reason:

- Source system leads to Datastream, Pub/Sub or Storage Transfer Service, to bring data in.
- Pub/Sub leads to Dataflow, to process the events.
- Dataflow leads to Cloud Storage or BigQuery, to land the results.
- Cloud Storage leads to Dataproc, Dataflow or BigQuery, to process or query it.
- BigQuery leads to Looker, a notebook or Vertex AI, to consume it.
- Cloud Composer leads to Dataflow, Dataproc or BigQuery, to orchestrate jobs.
- Any storage block leads to IAM and key management, to protect it.

### Optional starter rules

These are review questions, not requirements, and they can wait until the rule evaluator exists. They are intended for the talk's Q and A as well.

1. A storage block with no encryption or key management connected. How is this data protected at rest?
2. A pipeline with no orchestrator or scheduler. What triggers and monitors it?
3. A raw zone with no retention setting. How long is raw data kept?
4. Data flowing from raw to consumption with no curated step. Where is quality checked?
5. A source system feeding the lake with no ownership noted. Who owns this data?
6. No governance block anywhere. How are discovery, lineage and access managed?
7. A streaming path with no replay or dead-letter handling. What happens to failed events?

### Sample diagram

Build the actual data lake from the talk as the example, so it doubles as the first gallery entry. If the real architecture is not available yet, start from a generic one: sources on the left, Pub/Sub and Datastream for ingestion, Dataflow for processing, Cloud Storage zones for raw and curated, BigQuery for consumption, Looker and Vertex AI on the right, with IAM and monitoring as a spanning layer and Composer orchestrating.

### Sample flows

Each flow is a short story for a non-technical audience, three to eight steps with plain captions.

1. **A new event arrives:** an app emits an event, Pub/Sub receives it, Dataflow cleans it, it lands in the raw zone, then curated data appears in BigQuery.
2. **Nightly batch load:** Composer starts a job, data is pulled from a source, lands in raw, is transformed, and is published to the warehouse.
3. **An analyst asks a question:** a dashboard in Looker queries BigQuery, access is checked by IAM, and the answer returns.
4. **Something fails:** a pipeline step fails, the failed block shows in red, monitoring raises an alert, and failed data waits for a retry.
5. **Who can see what:** a request reaches a restricted dataset, access is checked, and it is allowed or denied.

### Files in the pack

Suggested structure, using the pack format. Whether each part is a file of its own or a section of the pack's manifest is a choice to record in the project README:

```
src/packs/gcp-data-lake/
  manifest.json      id, name, version, requires
  palette.json       blocks, categories, defaults, icons
  zones.json         default zones and layers
  suggestions.json   next-block suggestions
  rules.json         optional starter rules
  examples/
    data-lake.json   sample diagram with flows
```

### Build order

1. Create the palette file with about fifteen blocks, using category colours and generic icons first.
2. Add the default zones and layers, and a one-click starter that drops a data lake group with its three zones.
3. Add the suggestions file and connect it to the palette suggestions strip.
4. Build the sample diagram and check it reads well on a projector.
5. Add the sample flows and rehearse them in presentation mode.
6. Add the optional rules, once the rule evaluator exists.
7. Replace generic icons with official ones, if the terms allow.

### Acceptance criteria

- A user can build a recognisable GCP data lake using only palette blocks, and the blocks look like the real services.
- The starter drops a data lake group with raw, curated and consumption zones in one action.
- The sample diagram loads in one click and plays at least two flows in presentation mode.
- Selecting a block shows relevant next-block suggestions with reasons.
- Every service name and property has been checked against Google Cloud's documentation before the talk.

### Open questions

- Which services does the real architecture use, so that the first fifteen blocks match the talk?
- Is the data lake organised into raw, curated and consumption zones, or does it use other names such as bronze, silver and gold?
- May official Google Cloud icons be used in a talk and in an open source repository, or should the tool use its own neutral icons?

## Template for future palettes

A palette is a pack with block types and no rules required. Create `src/packs/<pack-id>/` with the following, each a file of its own or a section of the manifest:

- `manifest.json`: id, name, version, requires
- `palette.json`: blocks with label, icon, category, colour, description and default properties
- `zones.json`: default zones and layers, if any
- `suggestions.json`: next-block suggestions
- `rules.json`: optional rules
- `examples/`: at least one sample diagram
