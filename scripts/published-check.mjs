// A successful Check run can skip the conditional website publish.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function readPages(endpoint) {
  return JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp', endpoint], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  }))
}

export function requirePublishedCheck(runId, repository, pages = readPages) {
  if (!/^\d+$/.test(runId)) throw new Error('Expected a numeric Check run ID')
  if (!repository) throw new Error('Set GITHUB_REPOSITORY to the owner/repository')
  const run = `repos/${repository}/actions/runs/${runId}`
  const jobs = pages(`${run}/jobs`).flatMap(page => page.jobs)
  const publish = jobs.find(job => job.name === 'publish-sites')
  if (publish?.conclusion !== 'success') {
    throw new Error(`Check ${runId}: publish-sites was ${publish?.conclusion ?? 'missing or incomplete'}. Wait for a successful publish.`)
  }
  const artifacts = pages(`${run}/artifacts`).flatMap(page => page.artifacts)
  if (!artifacts.some(item => item.name === 'site' && item.expired === false)) {
    throw new Error(`Check ${runId}: site artifact missing or expired. A fresh published build is required.`)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    requirePublishedCheck(process.argv[2], process.env.GITHUB_REPOSITORY)
    console.log(`Check ${process.argv[2]} published both sites and has an unexpired site artifact.`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
