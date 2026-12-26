import { describe, expect, it } from 'vitest'
import { readDeployedFile } from './readDeployed.ts'
import { readTerraform } from './terraform.ts'

describe('Terraform import without optional cloud packs', () => {
  it('imports change-only plans using the replacement values and ignoring deleted resources and lookups', () => {
    const plan = {
      format_version: '1.2',
      resource_changes: [
        { type: 'aws_instance', name: 'retired', change: { actions: ['delete'], after: null } },
        { type: 'aws_s3_bucket', name: 'existing', mode: 'data', change: { actions: ['read'] } },
        { type: 'aws_lambda_function', name: 'worker', change: {
          actions: ['delete', 'create'], before: { function_name: 'old' }, after: { function_name: 'process-orders' },
        } },
        { address: 'aws_db_instance.primary', type: 'aws_db_instance', name: 'primary', change: {
          actions: ['update'], after: { identifier: 'orders', password: 'omitted-value' },
        } },
      ],
    }
    const result = readDeployedFile(JSON.stringify(plan), 'changes.json')
    if (!result.ok) throw new Error(result.error)
    expect(result.source).toBe('terraform')
    expect(result.model.nodes.map(({ name, type }) => ({ name, type }))).toEqual([
      { name: 'process-orders', type: 'job' }, { name: 'orders', type: 'database' },
    ])
    expect(JSON.stringify(result.model)).not.toContain('omitted-value')
  })

  it('imports a state snapshot with core equivalents for infrastructure from multiple providers', () => {
    const expected = {
      aws_instance: 'service', aws_iam_role: 'identityProvider', aws_api_gateway_rest_api: 'apiGateway',
      azurerm_redis_cache: 'cache', azurerm_application_gateway: 'loadBalancer', azurerm_servicebus_queue: 'queue',
      google_storage_bucket: 'fileStore', google_bigquery_dataset: 'database', google_cloud_scheduler_job: 'job',
    }
    const resources = Object.keys(expected).map(type => ({ type, name: type, address: type + '.' + type, values: {} }))
    const result = readDeployedFile(JSON.stringify({ format_version: '1.0', values: { root_module: { resources } } }))
    if (!result.ok) throw new Error(result.error)
    expect(Object.fromEntries(result.model.nodes.map(n => [n.name, n.type]))).toEqual(expected)
    expect(result.model.packs.map(p => p.id)).toEqual(['core'])
  })

  it('resolves dependencies inside nested modules without linking to a similarly named root resource', () => {
    const prefix = 'module.shop.module.orders'
    const queue = { type: 'aws_sqs_queue', name: 'events' }
    const child = {
      address: prefix,
      resources: [
        { ...queue, address: prefix + '.aws_sqs_queue.events', values: { name: 'order-events' } },
        { type: 'aws_iam_role', name: 'app', address: prefix + '.aws_iam_role.app' },
        { type: 'aws_instance', name: 'api', address: prefix + '.aws_instance.api', depends_on: [prefix + '.aws_iam_role.app'] },
      ],
    }
    const moduleConfig = {
      resources: [{
        address: 'aws_instance.api', depends_on: ['aws_iam_role.missing'],
        expressions: { user_data: { references: ['aws_sqs_queue.events.arn', 'var.region'] } },
      }],
    }
    const plan = {
      planned_values: { root_module: {
        resources: [{ ...queue, address: 'aws_sqs_queue.events', values: { name: 'root-events' } }],
        child_modules: [{ address: 'module.shop', child_modules: [child] }],
      } },
      configuration: { root_module: { module_calls: { shop: { module: { module_calls: { orders: { module: moduleConfig } } } } } } },
    }
    const result = readTerraform(JSON.stringify(plan))
    if (!result.ok) throw new Error(result.error)
    const ids = new Map(result.model.nodes.map(n => [n.name, n.id]))
    expect(ids.size).toBe(4)
    expect(result.model.edges).toHaveLength(2)
    expect(result.model.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: ids.get('api'), to: ids.get('app') }),
      expect.objectContaining({ from: ids.get('api'), to: ids.get('order-events'), props: expect.objectContaining({ interaction: 'unspecified' }) }),
    ]))
  })

  it('keeps string instance keys and selects an exact target in raw state', () => {
    const resources = [
      { type: 'aws_instance', name: 'worker', instances: [{ index_key: 'east', dependencies: ['aws_s3_bucket.raw["east"]'] }] },
      { type: 'aws_s3_bucket', name: 'raw', instances: [{ index_key: 'west' }, { index_key: 'east' }] },
    ]
    const result = readDeployedFile(JSON.stringify({ version: 4, resources }), 'terraform.tfstate')
    if (!result.ok) throw new Error(result.error)
    const names = new Map(result.model.nodes.map(n => [n.id, n.name]))
    expect([...names.values()]).toContain('raw["west"]')
    expect(result.model.edges.map(e => [names.get(e.from), names.get(e.to)])).toEqual([['worker["east"]', 'raw["east"]']])
  })

  it.each([
    ['{"planned_values":', /could not read terraform json/i],
    ['null', /does not look like terraform/i],
    ['[]', /does not look like terraform/i],
    [JSON.stringify({ planned_values: {}, resource_changes: [null, { change: {} }], resources: [null, {}] }), /no terraform resources/i],
    [JSON.stringify({ resources: [{ type: 'random_pet', name: 'suffix', instances: [{ attributes: {} }] }] }), /known architecture blocks/i],
  ] as const)('explains why %s has no usable infrastructure', (text, reason) => {
    const result = readTerraform(text)
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(reason) })
  })
})
