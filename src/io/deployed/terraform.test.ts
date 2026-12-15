import { describe, expect, it } from 'vitest'
import { manifest as aws } from '../../packs/aws/manifest.ts'
import { manifest as azure } from '../../packs/azure/manifest.ts'
import { core } from '../../packs/core/manifest.ts'
import { manifest as gcp } from '../../packs/gcpDataLake/manifest.ts'
import { readDeployedFile } from './readDeployed.ts'
import { readTerraform } from './terraform.ts'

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
})
