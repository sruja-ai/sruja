import type { PaletteEntry, PropertyExtension } from '../types.ts'

/*
 * The blocks of the pack: Google Cloud data services, each drawn as the core block it behaves like.
 * A block says so with `extends`, so it gets that block's properties and is asked that block's
 * questions. Its icon is a neutral one of ours, not an official service icon.
 *
 * The service names were checked against Google Cloud's documentation on 5 December 2026. The ones
 * that changed lately say so in their description.
 */

/** One colour for each category, so a block's colour says what it does in the lake. */
const COLOUR = {
  sources: '#C2703E',
  ingestion: '#0E8FA8',
  storage: '#2F9E6E',
  processing: '#4F6BED',
  orchestration: '#7C4DD4',
  governance: '#A67C00',
  consumption: '#C2379B',
} as const

/** Whether the keys that unlock the data are held by the platform, by us, or supplied on each write. */
const KEYS_ALL = [
  { value: 'googleManaged', label: 'Google-managed keys' },
  { value: 'customerManaged', label: 'Customer-managed keys (Cloud KMS)' },
  { value: 'customerSupplied', label: 'Customer-supplied keys' },
]
const KEYS_TWO = [KEYS_ALL[0]!, KEYS_ALL[1]!]

const retention = { key: 'retentionDays', label: 'Retention (days)', type: 'number', min: 1, step: 1, nullable: true, default: null, hint: 'How long data is kept before it is deleted. Empty means no period is set.' } as const
const owner = (hint: string) => ({ key: 'owner', label: 'Owner', type: 'text', hint }) as const

export const palette: readonly PaletteEntry[] = [
  // ---------- Sources: where the data comes from ----------
  {
    type: 'sourceSystem',
    label: 'Source system',
    description: 'An application or database the lake reads from.',
    icon: 'sourceSystem',
    colour: COLOUR.sources,
    category: 'Sources',
    extends: 'externalSystem',
    tags: ['source'],
    defaults: { owned: true, kind: 'database' },
    summary: '{kind} · {owner}',
    props: [
      {
        key: 'kind',
        label: 'Kind',
        type: 'enum',
        options: [
          { value: 'database', label: 'Database' },
          { value: 'application', label: 'Application' },
          { value: 'fileShare', label: 'File share' },
          { value: 'stream', label: 'Event stream' },
        ],
        hint: 'What the data comes out of.',
      },
      owner('The team or person answerable for this data.'),
    ],
  },
  {
    type: 'saasApplication',
    label: 'SaaS application',
    description: 'Software as a service run by another company, such as a CRM.',
    icon: 'saasApplication',
    colour: COLOUR.sources,
    category: 'Sources',
    extends: 'externalSystem',
    tags: ['source'],
    defaults: { owned: false },
    summary: '{vendor}',
    props: [
      { key: 'vendor', label: 'Vendor', type: 'text', hint: 'The company behind the service.' },
      { key: 'thirdParty', label: 'Run by a third party', type: 'boolean', default: true, hint: 'An outside vendor runs it.' },
    ],
  },
  {
    type: 'onPremisesSystem',
    label: 'On-premises system',
    description: 'A system in your own data centre, reached over a private link.',
    icon: 'onPremisesSystem',
    colour: COLOUR.sources,
    category: 'Sources',
    extends: 'externalSystem',
    tags: ['source'],
    defaults: { owned: true },
    summary: '{owner} · {networkLink}',
    props: [
      owner('The team or person answerable for this data.'),
      { key: 'networkLink', label: 'Network link', type: 'text', hint: 'How it is reached, such as Interconnect or a VPN.' },
    ],
  },
  {
    type: 'eventProducer',
    label: 'Event producer',
    description: 'Apps, devices or sensors that emit events as things happen.',
    icon: 'eventProducer',
    colour: COLOUR.sources,
    category: 'Sources',
    extends: 'externalSystem',
    tags: ['source'],
    defaults: { owned: true, kind: 'application' },
    summary: '{kind} · {owner}',
    props: [
      {
        key: 'kind',
        label: 'Kind',
        type: 'enum',
        options: [
          { value: 'application', label: 'Application' },
          { value: 'device', label: 'Device' },
          { value: 'sensor', label: 'Sensor' },
        ],
      },
      owner('The team or person answerable for these events.'),
    ],
  },
  {
    type: 'fileDrop',
    label: 'File drop',
    description: 'Batch files from partners or other teams, dropped on a schedule.',
    icon: 'fileDrop',
    colour: COLOUR.sources,
    category: 'Sources',
    extends: 'externalSystem',
    tags: ['source'],
    defaults: { owned: true },
    summary: '{format} · {frequency}',
    props: [
      { key: 'format', label: 'Format', type: 'text', hint: 'Such as CSV, Parquet or JSON.' },
      {
        key: 'frequency',
        label: 'Arrives',
        type: 'enum',
        options: [
          { value: 'adHoc', label: 'Ad hoc' },
          { value: 'hourly', label: 'Hourly' },
          { value: 'daily', label: 'Daily' },
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
        ],
      },
    ],
  },

  // ---------- Ingestion: how it gets in ----------
  {
    type: 'pubsub',
    label: 'Pub/Sub',
    description: 'Real-time messaging: events are published to a topic and taken by subscribers.',
    icon: 'pubsub',
    colour: COLOUR.ingestion,
    category: 'Ingestion',
    extends: 'queue',
    tags: ['ingestion'],
    defaults: { consumers: 2, deadLetter: false, topics: 1, retentionDays: 7, ordering: false },
    summary: 'topics: {topics} · kept {retentionDays} days · dead-letter: {deadLetter}',
    props: [
      { key: 'topics', label: 'Topics', type: 'number', min: 1, step: 1, hint: 'How many topics this block stands for.' },
      { key: 'retentionDays', label: 'Kept (days)', type: 'number', min: 1, max: 31, step: 1, hint: 'How long an unacknowledged message stays before it is dropped.' },
      { key: 'ordering', label: 'Ordering keys', type: 'boolean', hint: 'Events that share a key are delivered in order.' },
    ],
  },
  {
    type: 'datastream',
    label: 'Datastream',
    description: 'Change data capture: reads the changes made to a database and streams them.',
    icon: 'datastream',
    colour: COLOUR.ingestion,
    category: 'Ingestion',
    tags: ['ingestion'],
    defaults: {},
    summary: 'CDC from {sourceType}',
    props: [
      {
        key: 'sourceType',
        label: 'Source type',
        type: 'enum',
        options: [
          { value: 'MySQL', label: 'MySQL' },
          { value: 'PostgreSQL', label: 'PostgreSQL' },
          { value: 'Oracle', label: 'Oracle' },
          { value: 'SQL Server', label: 'SQL Server' },
        ],
        hint: 'The database it reads changes from.',
      },
    ],
  },
  {
    type: 'storageTransferService',
    label: 'Storage Transfer Service',
    description: 'Moves or schedules bulk transfers of files into Cloud Storage.',
    icon: 'storageTransferService',
    colour: COLOUR.ingestion,
    category: 'Ingestion',
    tags: ['ingestion'],
    defaults: {},
    summary: '{schedule}',
    props: [
      { key: 'schedule', label: 'Schedule', type: 'text', hint: 'When it runs, such as "nightly at 2am".' },
      { key: 'source', label: 'From', type: 'text', hint: 'Another bucket, an S3 bucket or an HTTP address.' },
      // Sources outside the system hand files to this door, so it says what it asks of them.
      {
        key: 'access',
        label: 'Who may call it',
        type: 'enum',
        options: [
          { value: '', label: 'Not said' },
          { value: 'open', label: 'Anyone' },
          { value: 'account', label: 'A signed-in account' },
          { value: 'internal', label: 'The system only' },
        ],
        hint: 'What this block asks of whoever reaches it: anyone, a signed-in account, or only parts of this system. Empty until you have decided.',
      },
    ],
  },
  {
    type: 'dataflow',
    label: 'Dataflow',
    description: 'Batch and streaming pipelines that read, transform and write data.',
    icon: 'dataflow',
    colour: COLOUR.ingestion,
    category: 'Ingestion',
    extends: 'service',
    tags: ['ingestion', 'pipeline'],
    defaults: { instances: 2, stateless: true, autoscaling: true, mode: 'batch' },
    summary: '{mode} · {instances} workers · autoscaling: {autoscaling}',
    props: [
      {
        key: 'mode',
        label: 'Mode',
        type: 'enum',
        options: [
          { value: 'batch', label: 'Batch' },
          { value: 'streaming', label: 'Streaming' },
        ],
        hint: 'Batch runs on a schedule; streaming runs as data arrives.',
      },
    ],
  },

  // ---------- Storage: where it is kept, in zones ----------
  {
    type: 'cloudStorage',
    label: 'Cloud Storage',
    description: 'Object storage: the lake itself, in buckets.',
    icon: 'cloudStorage',
    colour: COLOUR.storage,
    category: 'Storage',
    extends: 'database',
    tags: ['stores-files'],
    defaults: { replicas: 3, backups: true, stateful: true, storageClass: 'Standard', encryption: 'googleManaged', versioning: false },
    summary: '{location} · {storageClass} · versioning: {versioning}',
    props: [
      { key: 'location', label: 'Location', type: 'text', hint: 'The region or dual-region, such as "us-central1".' },
      {
        key: 'storageClass',
        label: 'Storage class',
        type: 'enum',
        options: [
          { value: 'Standard', label: 'Standard' },
          { value: 'Nearline', label: 'Nearline' },
          { value: 'Coldline', label: 'Coldline' },
          { value: 'Archive', label: 'Archive' },
        ],
        hint: 'Colder classes cost less to keep and more to read.',
      },
      { key: 'encryption', label: 'Encryption keys', type: 'enum', options: KEYS_ALL, hint: 'Who holds the keys that unlock the data.' },
      { ...retention, hint: 'How long objects stay before a lifecycle rule deletes them. Empty means no period is set.' },
      { key: 'versioning', label: 'Versioning', type: 'boolean', hint: 'Overwritten and deleted objects are kept as earlier versions.' },
    ],
  },
  {
    type: 'bigquery',
    label: 'BigQuery',
    description: 'The warehouse: tables queried with SQL, partitioned and shared.',
    icon: 'bigquery',
    colour: COLOUR.storage,
    category: 'Storage',
    extends: 'database',
    tags: [],
    defaults: { replicas: 2, backups: true, stateful: true, partitioning: false, encryption: 'googleManaged', accessControlled: true },
    summary: '{location} · partitioning: {partitioning} · {encryption}',
    props: [
      { key: 'location', label: 'Location', type: 'text', hint: 'The region or multi-region, such as "EU".' },
      { key: 'dataset', label: 'Dataset', type: 'text', hint: 'The dataset or project this block stands for.' },
      { key: 'partitioning', label: 'Partitioned', type: 'boolean', hint: 'Tables are partitioned or clustered, so a query reads less.' },
      { key: 'encryption', label: 'Encryption keys', type: 'enum', options: KEYS_TWO, hint: 'Who holds the keys that unlock the data.' },
      { key: 'accessControlled', label: 'Access controlled', type: 'boolean', hint: 'Authorised views, row-level access or dataset-level IAM limit who reads what.' },
    ],
  },
  {
    type: 'bigtable',
    label: 'Bigtable',
    description: 'A low-latency key-value store for serving, when a design needs one.',
    icon: 'bigtable',
    colour: COLOUR.storage,
    category: 'Storage',
    extends: 'database',
    tags: [],
    defaults: { backups: true, stateful: true, encryption: 'googleManaged' },
    summary: '{instance} · clusters: {replicas}',
    props: [
      { key: 'instance', label: 'Instance', type: 'text', hint: 'The instance this block stands for.' },
      { key: 'encryption', label: 'Encryption keys', type: 'enum', options: KEYS_TWO, hint: 'Who holds the keys that unlock the data.' },
    ],
  },

  // ---------- Processing: what is done to it ----------
  {
    type: 'dataproc',
    label: 'Dataproc',
    description: 'Spark and Hadoop jobs on clusters that come and go.',
    icon: 'dataproc',
    colour: COLOUR.processing,
    category: 'Processing',
    extends: 'service',
    tags: ['pipeline', 'processing'],
    defaults: { instances: 2, stateless: true, autoscaling: false, ephemeral: true },
    summary: 'ephemeral: {ephemeral} · {instances} workers',
    props: [{ key: 'ephemeral', label: 'Ephemeral', type: 'boolean', hint: 'The cluster is created for a job and goes when it ends.' }],
  },
  {
    type: 'bigquerySqlTransform',
    label: 'BigQuery SQL transform',
    description: 'A scheduled query, or a run of models, that reshapes data inside the warehouse.',
    icon: 'bigquerySqlTransform',
    colour: COLOUR.processing,
    category: 'Processing',
    tags: ['pipeline', 'processing'],
    defaults: {},
    summary: '{schedule}',
    props: [{ key: 'schedule', label: 'Schedule', type: 'text', hint: 'When it runs, such as "daily at 6am".' }],
  },

  // ---------- Orchestration: what starts it and watches it ----------
  {
    type: 'cloudComposer',
    label: 'Cloud Composer',
    description: 'Managed Apache Airflow. Google\u2019s documentation also calls it Managed Service for Apache Airflow.',
    icon: 'cloudComposer',
    colour: COLOUR.orchestration,
    category: 'Orchestration',
    extends: 'service',
    tags: ['orchestration'],
    defaults: { instances: 1, stateless: false, autoscaling: false },
    summary: 'Apache Airflow',
    props: [],
  },
  {
    type: 'cloudScheduler',
    label: 'Cloud Scheduler',
    description: 'Time-based triggers: runs something at a cron time.',
    icon: 'cloudScheduler',
    colour: COLOUR.orchestration,
    category: 'Orchestration',
    tags: ['orchestration'],
    defaults: {},
    summary: '{schedule}',
    props: [
      { key: 'schedule', label: 'Schedule', type: 'text', hint: 'When it fires, such as "0 2 * * *".' },
      { key: 'target', label: 'Starts', type: 'text', hint: 'What it starts.' },
    ],
  },

  // ---------- Governance: across everything ----------
  {
    type: 'knowledgeCatalog',
    label: 'Knowledge Catalog',
    description: 'Discovery, data quality and lineage. Formerly Dataplex Universal Catalog.',
    icon: 'knowledgeCatalog',
    colour: COLOUR.governance,
    category: 'Governance',
    tags: ['governance'],
    defaults: {},
    summary: 'lineage and quality',
    props: [],
  },
  {
    type: 'iam',
    label: 'IAM',
    description: 'Access and roles: who and what may use each service.',
    icon: 'iam',
    colour: COLOUR.governance,
    category: 'Governance',
    tags: ['governance'],
    defaults: {},
    summary: 'roles: {roles}',
    props: [
      { key: 'roles', label: 'Roles', type: 'text', hint: 'The roles given out, such as "bigquery.dataViewer".' },
      { key: 'serviceAccounts', label: 'Service accounts', type: 'text', hint: 'The service accounts pipelines run as.' },
    ],
  },
  {
    type: 'keyManagement',
    label: 'Cloud KMS',
    description: 'Encryption keys that we hold, used by the stores and the pipelines.',
    icon: 'keyManagement',
    colour: COLOUR.governance,
    category: 'Governance',
    tags: ['governance'],
    defaults: { customerManaged: true },
    summary: 'customer-managed keys: {customerManaged}',
    props: [{ key: 'customerManaged', label: 'Customer-managed keys', type: 'boolean', hint: 'Keys are created and rotated by us, not by the platform.' }],
  },
  {
    type: 'monitoringLogging',
    label: 'Monitoring and Logging',
    description: 'Operational visibility: dashboards, alerts and audit logs.',
    icon: 'monitoringLogging',
    colour: COLOUR.governance,
    category: 'Governance',
    tags: ['governance'],
    defaults: { alerting: false, auditLogs: false },
    summary: 'alerting: {alerting} · audit logs: {auditLogs}',
    props: [
      { key: 'alerting', label: 'Alerting', type: 'boolean', hint: 'Someone is told when a pipeline stops or lags.' },
      { key: 'auditLogs', label: 'Audit logs', type: 'boolean', hint: 'Data access is logged with who made it.' },
    ],
  },

  // ---------- Consumption: who uses it ----------
  {
    type: 'looker',
    label: 'Looker or BI tool',
    description: 'Dashboards and reports over the warehouse.',
    icon: 'looker',
    colour: COLOUR.consumption,
    category: 'Consumption',
    tags: ['consumption'],
    defaults: {},
    summary: 'dashboards',
    props: [],
  },
  {
    type: 'notebook',
    label: 'Notebook (Vertex AI Workbench)',
    description: 'A data science workspace: managed Jupyter notebooks.',
    icon: 'notebook',
    colour: COLOUR.consumption,
    category: 'Consumption',
    tags: ['consumption'],
    defaults: {},
    summary: 'Vertex AI Workbench',
    props: [],
  },
  {
    type: 'vertexAi',
    label: 'Vertex AI',
    description: 'Machine learning: training, tuning and serving models.',
    icon: 'vertexAi',
    colour: COLOUR.consumption,
    category: 'Consumption',
    tags: ['consumption', 'uses-model'],
    defaults: {},
    summary: '{model}',
    props: [{ key: 'model', label: 'Model', type: 'text', hint: 'The model trained or served here.' }],
  },
  {
    type: 'apiApplication',
    label: 'API or application',
    description: 'An API or application of ours that serves data from the lake downstream.',
    icon: 'apiApplication',
    colour: COLOUR.consumption,
    category: 'Consumption',
    extends: 'service',
    tags: ['consumption'],
    defaults: {},
    props: [],
  },
]

/** What a zone is answerable for, on top of the name and kind every group has. */
export const propertyExtensions: readonly PropertyExtension[] = [
  {
    targets: ['group'],
    props: [
      owner('The team answerable for what sits in this group.'),
      {
        key: 'classification',
        label: 'Data classification',
        type: 'enum',
        options: [
          { value: 'public', label: 'Public' },
          { value: 'internal', label: 'Internal' },
          { value: 'confidential', label: 'Confidential' },
          { value: 'restricted', label: 'Restricted' },
        ],
        hint: 'The most sensitive class of data allowed in this group.',
      },
      { ...retention, hint: 'How long data is kept here before it is deleted. Empty means no period is set.' },
      { key: 'qualityExpectation', label: 'Quality expectation', type: 'text', hint: 'What good data means here, in a line.' },
    ],
  },
  {
    targets: ['edge'],
    props: [
      {
        key: 'pattern',
        label: 'Pattern',
        type: 'enum',
        options: [
          { value: 'batch', label: 'Batch' },
          { value: 'streaming', label: 'Streaming' },
        ],
        hint: 'Whether data moves in batches on a schedule, or as it arrives.',
      },
    ],
  },
]
