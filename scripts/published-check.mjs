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

function entries(run, key, read) {
  const endpoint = `${run}/${key}`
  try {
    const pages = read(endpoint)
    if (!Array.isArray(pages) || !pages.length) throw new Error('expected a list of pages')
    return pages.flatMap(page => {
      const items = page?.[key]
      if (!Array.isArray(items) || items.some(item => typeof item?.name !== 'string')) {
        throw new Error(`expected a ${key} array with named entries`)
      }
      return items
    })
  } catch (error) {
    throw new Error(`Cannot read ${endpoint}: ${error.message}`)
  }
}

export function requirePublishedCheck(runId, repository, pages = readPages) {
  if (!/^\d+$/.test(runId)) throw new Error('Expected a numeric Check run ID')
  if (!repository) throw new Error('Set GITHUB_REPOSITORY to the owner/repository')
  const run = `repos/${repository}/actions/runs/${runId}`
  const jobs = entries(run, 'jobs', pages)
  const publish = jobs.find(job => job.name === 'publish-sites')
  if (publish?.conclusion !== 'success') {
    throw new Error(`Check ${runId} /jobs: publish-sites was ${publish?.conclusion ?? 'missing or incomplete'}. Wait for a successful publish.`)
  }
  // A stale retry can complete the job successfully while skipping publication.
  const stepName = 'Publish the app and the home page'
  const step = Array.isArray(publish.steps) && publish.steps.find(item => item?.name === stepName)
  if (step?.conclusion !== 'success') {
    throw new Error(`Check ${runId} /jobs: "${stepName}" was ${step?.conclusion ?? 'missing or incomplete'}.`)
  }
  const artifacts = entries(run, 'artifacts', pages)
  if (!artifacts.some(item => item.name === 'site' && item.expired === false)) {
    throw new Error(`Check ${runId} /artifacts: site artifact missing or expired. A fresh published build is required.`)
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
