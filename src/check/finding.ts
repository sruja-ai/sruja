import type { Model } from '../model/types.ts'

export function finding(labels: string[], names = Array.from({ length: labels.length + 1 }, (_, i) => 'Service ' + (i + 1))) {
  const i = labels.length - 1
  const client = names[i]
  const dependency = names[i + 1]
  const gate = labels[i]
  if (gate === 'depends_on') return {
    title: 'Startup readiness gap',
    why: `${client} waits for ${dependency} to start, but this dependency does not require it to be ready. The first connection could arrive too early.`,
    next: `Delay ${dependency} readiness in staging. Verify that ${client} retries or add a health check and require service_healthy.`,
  }
  if (gate?.startsWith('depends_on')) return {
    title: 'Rollout delay',
    why: `${client} waits for ${dependency} to ${gate.endsWith('healthy') ? 'pass its health check' : 'finish successfully'}. A slow check or job could delay the rollout.`,
    next: `Time a cold start of ${dependency} in staging. Compare the observed wait and timeout with the rollout window for ${client}.`,
  }
  return {
    title: 'Endpoint compatibility',
    why: `A name or port change to ${dependency} could leave ${client} pointing at the old address.`,
    next: `Compare the endpoint for ${dependency} with the address configured for ${client} and test a request in staging.`,
  }
}

export function summary(labels: string[]) {
  const path = ['Service 1', ...labels.map((label, i) => '— ' + label + ' → Service ' + (i + 2))].join(' ')
  const { why, next } = finding(labels)
  return ['Sruja Architecture Check', path, why, 'File evidence only. Runtime behavior is unknown.', next].join('\n')
}

export function architectureIssues(model: Model) {
  return model.nodes.flatMap(node => {
    const issues = []
    const incoming = model.edges.filter(edge => edge.to === node.id)
    if (node.props.instances === 1 || node.props.replicas === 1) {
      issues.push({ id: node.id, title: 'One declared instance', detail: `${node.name} has no second instance declared here. Check failover or replacement time in the deployed system.` })
    }
    if (incoming.length > 1) {
      const clients = incoming.map(edge => model.nodes.find(n => n.id === edge.from)!.name)
      issues.push({ id: node.id, title: 'Shared dependency', detail: `${clients.join(', ')} all reference ${node.name}. Test a rollout with each dependent before changing it.` })
    }
    return issues
  })
}
