import type { PackManifest } from '../types.ts'
import { awsExample } from './example.ts'
import { starters, suggestions } from './starters.ts'

/**
 * An ordinary system on Amazon Web Services, as building blocks: the services to draw one with,
 * each named as Amazon's own documentation names it on the day it was checked, with the page beside
 * it. A block is a kind of a core block, so the rules ask of it what they ask of that block; core
 * asks the questions, and this pack adds none of its own yet. The names belong to their owners:
 * nothing here is made or endorsed by them, and no logo is drawn.
 */

/** One colour for each family, so a block's colour says what it does. */
const COLOUR = {
  compute: '#C2703E',
  storage: '#8B5E34',
  databases: '#0E9F8A',
  messaging: '#7C4DD4',
  networking: '#0E8BD6',
  identity: '#D2557B',
} as const

export const manifest: PackManifest = {
  id: 'aws',
  name: 'AWS',
  version: '0.1.0',
  author: 'Sruja',
  description: 'Amazon Web Services for an ordinary system: compute, storage, databases, messaging, networking and identity.',
  licence: 'MIT',
  requires: ['core'],
  notice:
    'Design prompts only. Amazon, EC2, Fargate, Lambda, S3, EFS, RDS, Aurora, DynamoDB, ElastiCache, SQS, SNS, EventBridge, Elastic Load Balancing, API Gateway, CloudFront and IAM are trademarks of Amazon Web Services, and these service names are not made or endorsed by them. Names and behaviours were checked against Amazon\u2019s documentation on 14 December 2026; confirm them before you rely on them.',
  palette: [
    // ---------- Compute ----------
    {
      type: 'ec2',
      label: 'Amazon EC2',
      description: 'Virtual servers you launch and run, sized and counted by the one launching them.',
      icon: 'service',
      colour: COLOUR.compute,
      category: 'Compute',
      extends: 'service',
      docs: 'https://docs.aws.amazon.com/ec2/',
      // Nothing the documentation adds to what a service is: it starts as its core block does.
      defaults: {},
    },
    {
      type: 'fargate',
      label: 'AWS Fargate',
      description: 'Runs containers without servers or clusters of your own to look after.',
      icon: 'server',
      colour: COLOUR.compute,
      category: 'Compute',
      extends: 'service',
      docs: 'https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html',
    },
    {
      type: 'lambda',
      label: 'AWS Lambda',
      description: 'Runs a piece of code when something happens, and charges for the time it takes.',
      icon: 'job',
      colour: COLOUR.compute,
      category: 'Compute',
      extends: 'job',
      docs: 'https://docs.aws.amazon.com/lambda/latest/dg/welcome.html',
      // An asynchronous run that throws is retried twice before Lambda gives up on it.
      defaults: { restartable: true },
    },
    // ---------- Storage ----------
    {
      type: 's3',
      label: 'Amazon S3',
      description: 'Object storage for anything that is kept as a file: pictures, documents, the files a job hands over.',
      icon: 'fileStore',
      colour: COLOUR.storage,
      category: 'Storage',
      extends: 'fileStore',
      docs: 'https://docs.aws.amazon.com/s3/',
      // S3 Standard keeps each object in at least three Availability Zones at once.
      defaults: { copies: 3 },
    },
    {
      type: 'efs',
      label: 'Amazon EFS',
      description: 'A shared file system many servers mount at once, growing and shrinking as it is used.',
      icon: 'fileStore',
      colour: COLOUR.storage,
      category: 'Storage',
      extends: 'fileStore',
      docs: 'https://docs.aws.amazon.com/efs/',
    },
    // ---------- Databases ----------
    {
      type: 'rds',
      label: 'Amazon RDS',
      description: 'A managed relational database: MySQL, PostgreSQL and the others, patched and backed up for you.',
      icon: 'database',
      colour: COLOUR.databases,
      category: 'Databases',
      extends: 'database',
      docs: 'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Welcome.html',
      // Automated backups are on from the day the database is made, kept for a week unless said otherwise.
      defaults: { backups: true },
    },
    {
      type: 'aurora',
      label: 'Amazon Aurora',
      description: 'A relational database of Amazon\u2019s own making, MySQL or PostgreSQL compatible, built for speed and replicas.',
      icon: 'database',
      colour: COLOUR.databases,
      category: 'Databases',
      extends: 'rds',
      docs: 'https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/CHAP_AuroraOverview.html',
      // The cluster volume keeps six copies of the data across three Availability Zones.
      defaults: { replicas: 6 },
    },
    {
      type: 'dynamodb',
      label: 'Amazon DynamoDB',
      description: 'A store of items by key at any scale, answered in milliseconds, run and spread for you.',
      icon: 'bigtable',
      colour: COLOUR.databases,
      category: 'Databases',
      extends: 'database',
      docs: 'https://docs.aws.amazon.com/dynamodb/',
    },
    {
      type: 'elasticache',
      label: 'Amazon ElastiCache',
      description: 'A managed cache in memory, Valkey, Redis OSS or Memcached, for answers that are asked again and again.',
      icon: 'cache',
      colour: COLOUR.databases,
      category: 'Databases',
      extends: 'cache',
      docs: 'https://docs.aws.amazon.com/elasticache/',
    },
    // ---------- Messaging ----------
    {
      type: 'sqs',
      label: 'Amazon SQS',
      description: 'A queue of messages a worker takes when it is ready, holding them until then.',
      icon: 'queue',
      colour: COLOUR.messaging,
      category: 'Messaging',
      extends: 'queue',
      docs: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html',
    },
    {
      type: 'sns',
      label: 'Amazon SNS',
      description: 'A topic a publisher sends to once, and every one subscribed to it receives.',
      icon: 'pubsub',
      colour: COLOUR.messaging,
      category: 'Messaging',
      extends: 'queue',
      docs: 'https://docs.aws.amazon.com/sns/latest/dg/welcome.html',
    },
    {
      type: 'eventbridge',
      label: 'Amazon EventBridge',
      description: 'Events routed to where they are wanted by rules on what they carry.',
      icon: 'datastream',
      colour: COLOUR.messaging,
      category: 'Messaging',
      extends: 'queue',
      docs: 'https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-what-is.html',
    },
    // ---------- Networking ----------
    {
      type: 'elb',
      label: 'Elastic Load Balancing',
      description: 'Spreads what arrives over the servers behind it, in one of several ways.',
      icon: 'loadBalancer',
      colour: COLOUR.networking,
      category: 'Networking',
      extends: 'loadBalancer',
      docs: 'https://docs.aws.amazon.com/elasticloadbalancing/',
    },
    {
      type: 'apigw',
      label: 'Amazon API Gateway',
      description: 'A door for your API: it takes the calls, answers some itself, and sends the rest on to the service behind it.',
      icon: 'apiGateway',
      colour: COLOUR.networking,
      category: 'Networking',
      extends: 'loadBalancer',
      docs: 'https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html',
    },
    {
      type: 'cloudfront',
      label: 'Amazon CloudFront',
      description: 'Copies of the same pages and files, kept in places close to whoever asks for them.',
      icon: 'cdn',
      colour: COLOUR.networking,
      category: 'Networking',
      extends: 'cdn',
      docs: 'https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html',
      // Where the origin says nothing about how long to keep a copy, CloudFront keeps it for a day.
      defaults: { ttl: 86400 },
    },
    // ---------- Identity ----------
    {
      type: 'iam',
      label: 'AWS Identity and Access Management',
      description: 'Says who and what may call what, by permissions you write down.',
      icon: 'iam',
      colour: COLOUR.identity,
      category: 'Identity',
      extends: 'externalSystem',
      docs: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
      // It is part of the account, not someone else's system.
      defaults: { owned: true },
    },
  ],
  suggestions,
  starters,
  examples: [awsExample],
  rules: [],
}
