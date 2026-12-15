import { describe, expect, it } from 'vitest'
import { manifest as aws } from '../../packs/aws/manifest.ts'
import { manifest as azure } from '../../packs/azure/manifest.ts'
import { core } from '../../packs/core/manifest.ts'
import { manifest as gcp } from '../../packs/gcpDataLake/manifest.ts'
import { readDeployedFile } from './readDeployed.ts'
import { readTerraform } from './terraform.ts'
// A real plan JSON, vendored from hashicorp/terraform-json (testdata/nested_config_keys/plan.json,
// commit 176c295), under MPL-2.0 — JSON carries no comments, so the citation sits in the
// `terraform-plan-nested-config-keys.json.license` file beside the sample.
import terraformSample from './samples/terraform-plan-nested-config-keys.json?raw'

const TF_PLAN_JSON = JSON.stringify({
  format_version: '1.2',
  terraform_version: '1.9.0',
  planned_values: {
    root_module: {
      resources: [
        { address: 'aws_lb.edge', type: 'aws_lb', name: 'edge', values: { name: 'orders-alb' } },
        { address: 'aws_ecs_service.api', type: 'aws_ecs_service', name: 'api', values: { name: 'orders-api' } },
        { address: 'aws_dynamodb_table.orders', type: 'aws_dynamodb_table', name: 'orders', values: { name: 'orders-table' } },
        { address: 'aws_sqs_queue.events', type: 'aws_sqs_queue', name: 'events', values: { name: 'order-events' } },
        { address: 'azurerm_cosmosdb_account.audit', type: 'azurerm_cosmosdb_account', name: 'audit', values: { name: 'audit-cosmos' } },
        { address: 'google_storage_bucket.lake', type: 'google_storage_bucket', name: 'lake', values: { name: 'orders-lake-raw' } },
      ],
    },
  },
  configuration: {
    root_module: {
      resources: [
        {
          address: 'aws_ecs_service.api',
          expressions: {
            load_balancer: [{ references: ['aws_lb.edge.arn'] }],
            environment: [{ references: ['aws_dynamodb_table.orders.name', 'aws_sqs_queue.events.url'] }],
          },
        },
      ],
    },
  },
})

describe('Terraform plan/state JSON reader (spec 19, N.6)', () => {
  it('maps AWS, Azure, and GCP resources to pack block types and reads references', () => {
    const res = readTerraform(TF_PLAN_JSON, [core, aws, azure, gcp])
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const byName = new Map(res.model.nodes.map((n) => [n.name, n]))
    expect(byName.get('orders-alb')?.type).toBe('elb')
    expect(byName.get('orders-api')?.type).toBe('fargate')
    expect(byName.get('orders-table')?.type).toBe('dynamodb')
    expect(byName.get('order-events')?.type).toBe('sqs')
    expect(byName.get('audit-cosmos')?.type).toBe('cosmos')
    expect(byName.get('orders-lake-raw')?.type).toBe('cloudStorage')
    expect(res.model.packs.map((p) => p.id)).toEqual(expect.arrayContaining(['core', 'aws', 'azure', 'gcp-data-lake']))

    const pairs = res.model.edges.map((e) => [
      res.model.nodes.find((n) => n.id === e.from)?.name,
      res.model.nodes.find((n) => n.id === e.to)?.name,
    ])
    expect(pairs).toContainEqual(['orders-api', 'orders-table'])
    expect(pairs).toContainEqual(['orders-api', 'order-events'])
  })

  it('reads the vendored real plan from hashicorp/terraform-json end to end', () => {
    const res = readDeployedFile(terraformSample, 'terraform-plan-nested-config-keys.json', [core, aws, azure, gcp])
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.source).toBe('terraform')
    expect(res.warnings).toEqual([])

    // The real plan (terraform 0.12, format_version 0.1) holds exactly one resource,
    // aws_instance.foo, whose values carry no display-name attribute — so the block is
    // named after the resource itself, and is an EC2 machine with the AWS pack loaded.
    expect(res.model.nodes).toHaveLength(1)
    const node = res.model.nodes[0]
    expect(node?.name).toBe('foo')
    expect(node?.type).toBe('ec2')
    expect(res.model.edges).toHaveLength(0)
  })

  it('reads 500 Terraform resources in under 2 seconds', () => {
    const resources = Array.from({ length: 500 }, (_, i) => ({
      address: `aws_sqs_queue.q_${i}`,
      type: 'aws_sqs_queue',
      name: `q_${i}`,
      values: { name: `queue-${i}` },
    }))
    const json = JSON.stringify({ format_version: '1.2', values: { root_module: { resources } } })
    const start = performance.now()
    const res = readDeployedFile(json, 'state.json', [core, aws])
    const elapsed = performance.now() - start

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.model.nodes).toHaveLength(500)
    expect(elapsed).toBeLessThan(2000)
  })

  it('leaves data sources out: read-only lookups are not deployed infrastructure', () => {
    const json = JSON.stringify({
      format_version: '1.2',
      planned_values: {
        root_module: {
          resources: [
            { address: 'aws_db_instance.orders', mode: 'managed', type: 'aws_db_instance', name: 'orders', values: { name: 'orders-db' } },
            { address: 'data.aws_iam_policy_document.orders', mode: 'data', type: 'aws_iam_policy_document', name: 'orders' },
          ],
        },
      },
    })
    const res = readTerraform(json, [core, aws])
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.model.nodes.map((n) => n.name)).toEqual(['orders-db'])
  })

  it('leaves data sources out of raw state too', () => {
    const json = JSON.stringify({
      version: 4,
      terraform_version: '1.9.0',
      resources: [
        {
          mode: 'managed',
          type: 'aws_db_instance',
          name: 'orders',
          instances: [{ index_key: 0, attributes: { name: 'orders-db' } }],
        },
        {
          mode: 'data',
          type: 'aws_region',
          name: 'here',
          instances: [{ attributes: { name: 'eu-west-1' } }],
        },
      ],
    })
    const res = readTerraform(json, [core, aws])
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.model.nodes.map((n) => n.name)).toEqual(['orders-db'])
  })

  it('connects counted resources through the base address a reference names', () => {
    const json = JSON.stringify({
      format_version: '1.2',
      planned_values: {
        root_module: {
          resources: [
            { address: 'aws_instance.web[0]', type: 'aws_instance', name: 'web', values: { name: 'web-a' } },
            { address: 'aws_instance.web[1]', type: 'aws_instance', name: 'web', values: { name: 'web-b' } },
            { address: 'aws_sqs_queue.jobs[0]', type: 'aws_sqs_queue', name: 'jobs', values: { name: 'jobs-0' } },
          ],
        },
      },
      configuration: {
        root_module: {
          resources: [
            {
              address: 'aws_instance.web',
              expressions: { user_data: [{ references: ['aws_sqs_queue.jobs'] }] },
            },
          ],
        },
      },
    })
    const res = readTerraform(json, [core, aws])
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const byName = new Map(res.model.nodes.map((n) => [n.name, n]))
    expect([...byName.keys()].toSorted()).toEqual(['jobs-0', 'web-a', 'web-b'])
    const nameOf = (id: string) => res.model.nodes.find((n) => n.id === id)?.name
    const pairs = res.model.edges.map((e) => [nameOf(e.from), nameOf(e.to)])
    expect(pairs).toContainEqual(['web-a', 'jobs-0'])
    expect(pairs).toContainEqual(['web-b', 'jobs-0'])
  })

  it('expands counted instances of raw state and reads their dependencies', () => {
    const json = JSON.stringify({
      version: 4,
      terraform_version: '1.9.0',
      resources: [
        {
          mode: 'managed',
          type: 'aws_instance',
          name: 'web',
          instances: [
            { index_key: 0, attributes: { name: 'web-a' }, dependencies: ['aws_sqs_queue.jobs'] },
            { index_key: 1, attributes: { name: 'web-b' }, dependencies: ['aws_sqs_queue.jobs'] },
          ],
        },
        {
          mode: 'managed',
          type: 'aws_sqs_queue',
          name: 'jobs',
          instances: [{ index_key: 0, attributes: { name: 'jobs-0' } }],
        },
      ],
    })
    const res = readTerraform(json, [core, aws])
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.model.nodes).toHaveLength(3)
    expect(res.model.edges).toHaveLength(2)
  })

  it('connects resources of a counted module, whose index stands inside the address', () => {
    const json = JSON.stringify({
      format_version: '1.2',
      planned_values: {
        root_module: {
          resources: [
            { address: 'module.m[0].aws_s3_bucket.b', type: 'aws_s3_bucket', name: 'b', values: { bucket: 'lake-raw' } },
            { address: 'module.m[0].aws_lambda_function.fn', type: 'aws_lambda_function', name: 'fn', values: { function_name: 'ingest' } },
          ],
        },
      },
      configuration: {
        root_module: {
          module_calls: {
            m: {
              module: {
                resources: [
                  {
                    address: 'aws_lambda_function.fn',
                    expressions: { filename: [{ references: ['aws_s3_bucket.b.bucket'] }] },
                  },
                ],
              },
            },
          },
        },
      },
    })
    const res = readTerraform(json, [core, aws])
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const nameOf = (id: string) => res.model.nodes.find((n) => n.id === id)?.name
    const pairs = res.model.edges.map((e) => [nameOf(e.from), nameOf(e.to)])
    expect(pairs).toContainEqual(['ingest', 'lake-raw'])
  })
})
