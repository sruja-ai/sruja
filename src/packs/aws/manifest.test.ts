import { describe, expect, it } from 'vitest'
import { icons } from '../../canvas/iconSet.ts'
import { isKindOf } from '../resolve.ts'
import { suggestionsFor } from '../resolve.ts'
import { validateManifest } from '../validate.ts'
import { core } from '../core/manifest.ts'
import { manifest } from './manifest.ts'

/** The blocks of the pack, known to be there: the manifest is checked by the first test below. */
const palette = manifest.palette ?? []

/**
 * The AWS pack: the services to draw an ordinary system on AWS with, each named as Amazon's own
 * documentation names it, with the page and the day of the check beside it (spec 13). The names
 * belong to their owners; the pack says so, and draws no logo.
 */

const packs = [core, manifest]

/** The day every name below was checked against the page beside it. The next check starts here. */
const CHECKED = '2026-12-14'

/** What each service is called on the page cited, and where that page is. */
const NAMES: readonly { type: string; label: string; docs: string }[] = [
  { type: 'ec2', label: 'Amazon EC2', docs: 'https://docs.aws.amazon.com/ec2/' },
  { type: 'fargate', label: 'AWS Fargate', docs: 'https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html' },
  { type: 'lambda', label: 'AWS Lambda', docs: 'https://docs.aws.amazon.com/lambda/latest/dg/welcome.html' },
  { type: 's3', label: 'Amazon S3', docs: 'https://docs.aws.amazon.com/s3/' },
  { type: 'efs', label: 'Amazon EFS', docs: 'https://docs.aws.amazon.com/efs/' },
  { type: 'rds', label: 'Amazon RDS', docs: 'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Welcome.html' },
  { type: 'aurora', label: 'Amazon Aurora', docs: 'https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/CHAP_AuroraOverview.html' },
  { type: 'dynamodb', label: 'Amazon DynamoDB', docs: 'https://docs.aws.amazon.com/dynamodb/' },
  { type: 'elasticache', label: 'Amazon ElastiCache', docs: 'https://docs.aws.amazon.com/elasticache/' },
  { type: 'sqs', label: 'Amazon SQS', docs: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html' },
  { type: 'sns', label: 'Amazon SNS', docs: 'https://docs.aws.amazon.com/sns/latest/dg/welcome.html' },
  { type: 'eventbridge', label: 'Amazon EventBridge', docs: 'https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-what-is.html' },
  { type: 'elb', label: 'Elastic Load Balancing', docs: 'https://docs.aws.amazon.com/elasticloadbalancing/' },
  { type: 'apigw', label: 'Amazon API Gateway', docs: 'https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html' },
  { type: 'cloudfront', label: 'Amazon CloudFront', docs: 'https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html' },
  { type: 'iam', label: 'AWS Identity and Access Management', docs: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html' },
]

describe('the AWS pack', () => {
  it('is a well-formed pack', () => {
    expect(validateManifest(manifest)).toEqual({ ok: true, pack: manifest })
  })

  it('has a block for every service in the table, named as its documentation names it', () => {
    for (const { type, label } of NAMES) {
      const entry = palette.find((own) => own.type === type)
      expect(entry, type).toBeDefined()
      expect(entry?.label, type).toBe(label)
    }
    // And nothing in the pack that the table does not know: a name without a check is not offered.
    expect(palette.map((entry) => entry.type)).toEqual(NAMES.map((named) => named.type))
  })

  it('cites the page of its provider for every block', () => {
    for (const entry of palette) {
      const said = NAMES.find((named) => named.type === entry.type)
      expect(entry.docs, entry.type).toBe(said?.docs)
      expect(entry.docs?.startsWith('https://'), entry.type).toBe(true)
    }
  })

  it('says the day the names were checked, so the next check knows how old this one is', () => {
    expect(CHECKED).toBe('2026-12-14')
    // Every block is covered by the table, so the day applies to all of them.
    expect(new Set(palette.map((entry) => entry.type))).toEqual(new Set(NAMES.map((named) => named.type)))
  })

  it('draws every block with an icon the canvas can draw', () => {
    for (const entry of palette) expect(icons[entry.icon ?? ''], entry.type).toBeDefined()
  })

  it('behaves like the core block each service is', () => {
    expect(isKindOf(packs, 'ec2', 'service')).toBe(true)
    expect(isKindOf(packs, 'lambda', 'job')).toBe(true)
    expect(isKindOf(packs, 's3', 'fileStore')).toBe(true)
    expect(isKindOf(packs, 'aurora', 'database')).toBe(true)
    expect(isKindOf(packs, 'elasticache', 'cache')).toBe(true)
    expect(isKindOf(packs, 'sqs', 'queue')).toBe(true)
    expect(isKindOf(packs, 'elb', 'loadBalancer')).toBe(true)
    expect(isKindOf(packs, 'cloudfront', 'cdn')).toBe(true)
    expect(isKindOf(packs, 'iam', 'externalSystem')).toBe(true)
  })

  it('starts as the documentation of the provider says the service does, and as its core block does where it does not say', () => {
    // Lambda retries an asynchronous run twice before leaving it.
    expect(palette.find((entry) => entry.type === 'lambda')?.defaults).toMatchObject({ restartable: true })
    // S3 Standard keeps files across at least three places.
    expect(palette.find((entry) => entry.type === 's3')?.defaults).toMatchObject({ copies: 3 })
    // RDS takes automated backups from the day the database is made.
    expect(palette.find((entry) => entry.type === 'rds')?.defaults).toMatchObject({ backups: true })
    // Aurora keeps six copies of the data across three places.
    expect(palette.find((entry) => entry.type === 'aurora')?.defaults).toMatchObject({ replicas: 6 })
    // CloudFront keeps a copy for a day where the origin says nothing about how long.
    expect(palette.find((entry) => entry.type === 'cloudfront')?.defaults).toMatchObject({ ttl: 86400 })
    // IAM is kept by us: it is part of the account.
    expect(palette.find((entry) => entry.type === 'iam')?.defaults).toMatchObject({ owned: true })
    // EC2 says nothing that its core block does not already start with.
    expect(palette.find((entry) => entry.type === 'ec2')?.defaults).toEqual({})
  })

  it('asks nothing of its own yet: core already asks what it asks of the block each service is', () => {
    expect(manifest.rules).toEqual([])
  })

  it('offers a pack block where it offers the core block it is a kind of', () => {
    const next = (type: string) => suggestionsFor(packs, type).map((suggested) => suggested.type)
    expect(next('client')).toContain('cloudfront')
    expect(next('service')).toContain('rds')
    expect(next('job')).toContain('sqs')
  })

  it('says the names belong to their owners, and that no logo is drawn', () => {
    const said = manifest.notice ?? ''
    expect(said).toContain('Amazon')
    expect(said.toLowerCase()).toContain('not made or endorsed')
  })
})
