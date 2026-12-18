import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { REPORT_PATH, invariantReport } from './invariantReport.ts'

await writeFile(REPORT_PATH, await invariantReport())
process.stdout.write(`Wrote ${fileURLToPath(REPORT_PATH)}\n`)
