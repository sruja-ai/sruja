import { runCli } from './run.ts'

// The command itself: its exit code is the answer a script reads.
process.exitCode = await runCli(process.argv.slice(2))
