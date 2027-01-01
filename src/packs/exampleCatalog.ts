// Keep the labels separate from the diagrams. The Library checks the counts against the pack models in tests.
export const awsSummary = {
  id: 'aws-orders',
  name: 'Orders on AWS',
  description: 'Elastic Load Balancing in front of Fargate, DynamoDB behind it, ElastiCache beside it, and an SQS queue to one side.',
}

export const azureSummary = {
  id: 'azure-orders',
  name: 'Orders on Azure',
  description: 'Azure Load Balancer in front of Container Apps, Cosmos DB behind it, Azure Cache for Redis beside it, and a Service Bus queue to one side.',
}

export const componentDesignSummary = {
  id: 'component-booking',
  name: 'Booking service, inside',
  description: 'The inside of one service in four layers, with a circle of dependencies and a layer reaching below it, each asked about.',
}

export const gcpDataLakeSummary = {
  id: 'gcp-data-lake',
  name: 'GCP data lake',
  description: 'Sources on the left, three zones in the middle, serving on the right, and governance across the top.',
}

export const packExamples = [
  { ...awsSummary, packId: 'aws', packName: 'AWS', blocks: 9, notes: 0, scenarios: 1 },
  { ...azureSummary, packId: 'azure', packName: 'Azure', blocks: 9, notes: 0, scenarios: 1 },
  { ...componentDesignSummary, packId: 'component-design', packName: 'Component design', blocks: 10, notes: 0, scenarios: 0 },
  { ...gcpDataLakeSummary, packId: 'gcp-data-lake', packName: 'GCP data lake', blocks: 27, notes: 0, scenarios: 5 },
]
