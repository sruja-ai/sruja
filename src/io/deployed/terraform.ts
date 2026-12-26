import type { PackManifest } from '../../packs/types.ts'
import { core } from '../../packs/core/manifest.ts'
import { buildDeployedModel } from './shared.ts'
import type { DeployedReadResult, DraftBlock, DraftLink } from './shared.ts'

type TfMapping = { type: string; pack: 'aws' | 'azure' | 'gcp-data-lake' | 'core' }

/** Cloud resources mapped to the AWS, Azure, and GCP pack blocks (and core fallbacks). */
const RESOURCE_MAP: Record<string, TfMapping> = {
  // AWS
  aws_instance: { type: 'ec2', pack: 'aws' },
  aws_launch_template: { type: 'ec2', pack: 'aws' },
  aws_autoscaling_group: { type: 'ec2', pack: 'aws' },
  aws_ecs_service: { type: 'fargate', pack: 'aws' },
  aws_eks_cluster: { type: 'fargate', pack: 'aws' },
  aws_lambda_function: { type: 'lambda', pack: 'aws' },
  aws_s3_bucket: { type: 's3', pack: 'aws' },
  aws_efs_file_system: { type: 'efs', pack: 'aws' },
  aws_db_instance: { type: 'rds', pack: 'aws' },
  aws_rds_cluster: { type: 'aurora', pack: 'aws' },
  aws_dynamodb_table: { type: 'dynamodb', pack: 'aws' },
  aws_elasticache_cluster: { type: 'elasticache', pack: 'aws' },
  aws_elasticache_replication_group: { type: 'elasticache', pack: 'aws' },
  aws_sqs_queue: { type: 'sqs', pack: 'aws' },
  aws_sns_topic: { type: 'sns', pack: 'aws' },
  aws_cloudwatch_event_bus: { type: 'eventbridge', pack: 'aws' },
  aws_lb: { type: 'elb', pack: 'aws' },
  aws_alb: { type: 'elb', pack: 'aws' },
  aws_api_gateway_rest_api: { type: 'apigw', pack: 'aws' },
  aws_apigatewayv2_api: { type: 'apigw', pack: 'aws' },
  aws_cloudfront_distribution: { type: 'cloudfront', pack: 'aws' },
  aws_iam_role: { type: 'iam', pack: 'aws' },

  // Azure
  azurerm_linux_virtual_machine: { type: 'vm', pack: 'azure' },
  azurerm_windows_virtual_machine: { type: 'vm', pack: 'azure' },
  azurerm_virtual_machine: { type: 'vm', pack: 'azure' },
  azurerm_container_app: { type: 'containerApps', pack: 'azure' },
  azurerm_kubernetes_cluster: { type: 'containerApps', pack: 'azure' },
  azurerm_linux_function_app: { type: 'functions', pack: 'azure' },
  azurerm_function_app: { type: 'functions', pack: 'azure' },
  azurerm_storage_account: { type: 'blob', pack: 'azure' },
  azurerm_storage_share: { type: 'files', pack: 'azure' },
  azurerm_mssql_database: { type: 'sqlDb', pack: 'azure' },
  azurerm_sql_database: { type: 'sqlDb', pack: 'azure' },
  azurerm_postgresql_flexible_server: { type: 'postgres', pack: 'azure' },
  azurerm_postgresql_server: { type: 'postgres', pack: 'azure' },
  azurerm_cosmosdb_account: { type: 'cosmos', pack: 'azure' },
  azurerm_redis_cache: { type: 'redis', pack: 'azure' },
  azurerm_servicebus_namespace: { type: 'serviceBus', pack: 'azure' },
  azurerm_servicebus_queue: { type: 'serviceBus', pack: 'azure' },
  azurerm_eventhub_namespace: { type: 'eventHubs', pack: 'azure' },
  azurerm_storage_queue: { type: 'storageQueues', pack: 'azure' },
  azurerm_lb: { type: 'lb', pack: 'azure' },
  azurerm_application_gateway: { type: 'lb', pack: 'azure' },
  azurerm_api_management: { type: 'apim', pack: 'azure' },
  azurerm_cdn_frontdoor_profile: { type: 'frontDoor', pack: 'azure' },

  // GCP
  google_pubsub_topic: { type: 'pubsub', pack: 'gcp-data-lake' },
  google_pubsub_subscription: { type: 'pubsub', pack: 'gcp-data-lake' },
  google_datastream_stream: { type: 'datastream', pack: 'gcp-data-lake' },
  google_storage_transfer_job: { type: 'storageTransferService', pack: 'gcp-data-lake' },
  google_dataflow_job: { type: 'dataflow', pack: 'gcp-data-lake' },
  google_storage_bucket: { type: 'cloudStorage', pack: 'gcp-data-lake' },
  google_bigquery_dataset: { type: 'bigquery', pack: 'gcp-data-lake' },
  google_bigquery_table: { type: 'bigquery', pack: 'gcp-data-lake' },
  google_bigtable_instance: { type: 'bigtable', pack: 'gcp-data-lake' },
  google_dataproc_cluster: { type: 'dataproc', pack: 'gcp-data-lake' },
  google_composer_environment: { type: 'cloudComposer', pack: 'gcp-data-lake' },
  google_cloud_scheduler_job: { type: 'cloudScheduler', pack: 'gcp-data-lake' },
  google_service_account: { type: 'iam', pack: 'gcp-data-lake' },
  google_kms_crypto_key: { type: 'keyManagement', pack: 'gcp-data-lake' },
  google_vertex_ai_endpoint: { type: 'vertexAi', pack: 'gcp-data-lake' },
  google_cloud_run_service: { type: 'service', pack: 'core' },
  google_cloud_run_v2_service: { type: 'service', pack: 'core' },
  google_cloudfunctions_function: { type: 'job', pack: 'core' },
  google_cloudfunctions2_function: { type: 'job', pack: 'core' },
  google_sql_database_instance: { type: 'database', pack: 'core' },
  google_redis_instance: { type: 'cache', pack: 'core' },
  google_compute_forwarding_rule: { type: 'loadBalancer', pack: 'core' },
  google_api_gateway_api: { type: 'apiGateway', pack: 'core' },
}

type TfResource = {
  address: string
  type: string
  name: string
  values?: Record<string, unknown>
  depends_on?: string[]
}

/**
 * Reads Terraform plan or state JSON (`terraform show -json`, or raw `.tfstate`) in the browser (spec 19, N.6).
 */
export function readTerraform(text: string, availablePacks: readonly PackManifest[] = [core]): DeployedReadResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { ok: false, error: `Could not read Terraform JSON: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'The file does not look like Terraform JSON.' }
  }

  const root = parsed as Record<string, unknown>
  const resources = collectResources(root)
  if (resources.length === 0) {
    return { ok: false, error: 'No Terraform resources found in the JSON file.' }
  }

  const warnings: string[] = []
  const blocks: DraftBlock[] = []
  const links: DraftLink[] = []
  const knownAddresses = new Set<string>()
  const baseToAddresses = new Map<string, string[]>()
  const usedPacks = new Set<string>(['core'])
  const packMap = new Map(availablePacks.map((pack) => [pack.id, pack]))

  for (const res of resources) {
    const mapped = RESOURCE_MAP[res.type]
    if (!mapped) continue
    // If the target cloud pack is loaded, use its specialized block type; otherwise fall back to a matching core kind.
    const packLoaded = mapped.pack === 'core' || packMap.has(mapped.pack)
    const blockType = packLoaded ? mapped.type : coreFallback(mapped.type)
    if (packLoaded) usedPacks.add(mapped.pack)
    const displayName = resourceDisplayName(res)
    blocks.push({ key: res.address, name: displayName, type: blockType })
    knownAddresses.add(res.address)
    const base = baseAddress(res.address)
    const list = baseToAddresses.get(base)
    if (list) list.push(res.address)
    else baseToAddresses.set(base, [res.address])
  }

  // Also collect references from configuration.root_module.resources expressions/depends_on if present.
  const deps = collectDependencies(root)
  for (const res of resources) {
    if (!knownAddresses.has(res.address)) continue
    const base = baseAddress(res.address)
    const rawDeps = [...(res.depends_on ?? []), ...(deps.get(res.address) ?? []), ...(base !== res.address ? (deps.get(base) ?? []) : [])]
    for (const dep of rawDeps) {
      const targets = knownAddresses.has(dep) ? [dep] : (baseToAddresses.get(baseAddress(dep)) ?? [])
      for (const target of targets) {
        if (target !== res.address) links.push({ from: res.address, to: target, interaction: 'unspecified' })
      }
    }
  }

  if (blocks.length === 0) {
    return { ok: false, error: 'None of the Terraform resources in this file map to known architecture blocks.' }
  }

  const packsToUse: PackManifest[] = [core]
  for (const packId of usedPacks) {
    if (packId === 'core') continue
    const pack = packMap.get(packId)
    if (pack) packsToUse.push(pack)
  }

  return { ok: true, source: 'terraform', model: buildDeployedModel(blocks, links, packsToUse), warnings }
}

function collectResources(root: Record<string, unknown>): TfResource[] {
  const out: TfResource[] = []
  const visitModule = (mod: unknown) => {
    if (!mod || typeof mod !== 'object') return
    const m = mod as Record<string, unknown>
    if (Array.isArray(m.resources)) {
      for (const r of m.resources) {
        if (!r || typeof r !== 'object') continue
        const rec = r as Record<string, unknown>
        if (rec.mode === 'data') continue
        if (typeof rec.type !== 'string') continue
        const address = typeof rec.address === 'string' ? rec.address : `${rec.type}.${String(rec.name ?? '')}`
        out.push({
          address,
          type: rec.type,
          name: typeof rec.name === 'string' ? rec.name : address,
          values: rec.values && typeof rec.values === 'object' ? (rec.values as Record<string, unknown>) : undefined,
          depends_on: Array.isArray(rec.depends_on) ? rec.depends_on.filter((d): d is string => typeof d === 'string') : undefined,
        })
      }
    }
    if (Array.isArray(m.child_modules)) {
      for (const child of m.child_modules) visitModule(child)
    }
  }

  const planned = root.planned_values
  if (planned && typeof planned === 'object') visitModule((planned as Record<string, unknown>).root_module)
  const values = root.values
  if (out.length === 0 && values && typeof values === 'object') visitModule((values as Record<string, unknown>).root_module)

  if (out.length === 0 && Array.isArray(root.resource_changes)) {
    for (const rc of root.resource_changes) {
      if (!rc || typeof rc !== 'object') continue
      const rec = rc as Record<string, unknown>
      if (rec.mode === 'data') continue
      const change = rec.change && typeof rec.change === 'object' ? (rec.change as Record<string, unknown>) : undefined
      const actions = Array.isArray(change?.actions) ? change.actions : []
      if (actions.length === 1 && actions[0] === 'delete') continue
      if (typeof rec.type !== 'string') continue
      const address = typeof rec.address === 'string' ? rec.address : `${rec.type}.${String(rec.name ?? '')}`
      out.push({
        address,
        type: rec.type,
        name: typeof rec.name === 'string' ? rec.name : address,
        values: change?.after && typeof change.after === 'object' ? (change.after as Record<string, unknown>) : undefined,
      })
    }
  }

  // Raw terraform.tfstate format
  if (out.length === 0 && Array.isArray(root.resources)) {
    for (const r of root.resources) {
      if (!r || typeof r !== 'object') continue
      const rec = r as Record<string, unknown>
      if (rec.mode === 'data') continue
      if (typeof rec.type !== 'string' || typeof rec.name !== 'string') continue
      const instances = Array.isArray(rec.instances) ? rec.instances : []
      for (const inst of instances.length > 0 ? instances : [undefined]) {
        const entry = inst && typeof inst === 'object' ? (inst as Record<string, unknown>) : undefined
        const indexSuffix = entry?.index_key !== undefined ? `[${typeof entry.index_key === 'string' ? JSON.stringify(entry.index_key) : String(entry.index_key)}]` : ''
        out.push({
          address: `${rec.type}.${rec.name}${indexSuffix}`,
          type: rec.type,
          name: `${rec.name}${indexSuffix}`,
          values: entry?.attributes && typeof entry.attributes === 'object' ? (entry.attributes as Record<string, unknown>) : undefined,
          depends_on: Array.isArray(entry?.dependencies) ? entry.dependencies.filter((d): d is string => typeof d === 'string') : undefined,
        })
      }
    }
  }

  return out
}

function collectDependencies(root: Record<string, unknown>): Map<string, string[]> {
  const deps = new Map<string, string[]>()
  const config = root.configuration
  if (!config || typeof config !== 'object') return deps
  const visitConfigModule = (mod: unknown, prefix = '') => {
    if (!mod || typeof mod !== 'object') return
    const m = mod as Record<string, unknown>
    if (Array.isArray(m.resources)) {
      for (const r of m.resources) {
        if (!r || typeof r !== 'object') continue
        const rec = r as Record<string, unknown>
        const addr = typeof rec.address === 'string' ? rec.address : ''
        if (!addr) continue
        const fullAddr = prefix ? `${prefix}.${addr}` : addr
        const refs = new Set<string>()
        if (Array.isArray(rec.depends_on)) {
          for (const d of rec.depends_on) if (typeof d === 'string') refs.add(prefix ? `${prefix}.${d}` : d)
        }
        if (rec.expressions && typeof rec.expressions === 'object') {
          collectRefs(rec.expressions, refs, prefix)
        }
        if (refs.size > 0) deps.set(fullAddr, [...refs])
      }
    }
    if (m.module_calls && typeof m.module_calls === 'object') {
      for (const [name, call] of Object.entries(m.module_calls as Record<string, unknown>)) {
        if (call && typeof call === 'object') {
          const nextPrefix = prefix ? `${prefix}.module.${name}` : `module.${name}`
          visitConfigModule((call as Record<string, unknown>).module, nextPrefix)
        }
      }
    }
  }
  visitConfigModule((config as Record<string, unknown>).root_module)
  return deps
}

function collectRefs(node: unknown, out: Set<string>, prefix: string): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out, prefix)
    return
  }
  const rec = node as Record<string, unknown>
  if (Array.isArray(rec.references)) {
    for (const ref of rec.references) {
      if (typeof ref === 'string') {
        const parts = ref.split('.')
        if (parts.length >= 2) {
          const base = `${parts[0]}.${parts[1]}`
          out.add(prefix ? `${prefix}.${base}` : base)
        }
      }
    }
  }
  for (const val of Object.values(rec)) collectRefs(val, out, prefix)
}

function baseAddress(address: string): string {
  // Every index goes, wherever it stands: a resource in a counted module carries its index in the
  // middle (`module.m[0].aws_s3_bucket.b`), while a configuration reference never carries one.
  return address.replace(/\[[^\]]+\]/g, '')
}

function resourceDisplayName(res: TfResource): string {
  const v = res.values ?? {}
  for (const key of ['name', 'function_name', 'bucket', 'identifier', 'cluster_identifier', 'dataset_id', 'stream_id', 'domain_name']) {
    const val = v[key]
    if (typeof val === 'string' && val.trim() !== '') return val.trim()
  }
  const suffix = res.address.match(/(\[[^\]]+\])$/)?.[1] ?? ''
  return suffix && !res.name.endsWith(suffix) ? `${res.name}${suffix}` : res.name
}

function coreFallback(type: string): string {
  switch (type) {
    case 's3':
    case 'efs':
    case 'blob':
    case 'files':
    case 'cloudStorage':
      return 'fileStore'
    case 'rds':
    case 'aurora':
    case 'dynamodb':
    case 'sqlDb':
    case 'postgres':
    case 'cosmos':
    case 'bigquery':
    case 'bigtable':
      return 'database'
    case 'elasticache':
    case 'redis':
      return 'cache'
    case 'sqs':
    case 'sns':
    case 'eventbridge':
    case 'serviceBus':
    case 'eventHubs':
    case 'storageQueues':
    case 'pubsub':
      return 'queue'
    case 'elb':
    case 'lb':
    case 'cloudfront':
    case 'frontDoor':
      return 'loadBalancer'
    case 'apigw':
    case 'apim':
      return 'apiGateway'
    case 'lambda':
    case 'functions':
    case 'cloudScheduler':
    case 'storageTransferService':
      return 'job'
    case 'iam':
    case 'entra':
      return 'identityProvider'
    default:
      return 'service'
  }
}
