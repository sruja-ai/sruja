# Local Ask client verification

On 28 December 2026, Codex CLI 0.180.0 answered a question about connection
`e4` from `phone` to `edgeLb` in the [public messaging example](../examples/messaging.json).
This check used the local link session and Ask turn handler directly. It did
not exercise a browser or request a proposed change.

## What ran

1. Create a temporary empty working directory. Use the existing Codex sign-in
   and add `--ignore-user-config` to the client invocation for this check.
   The client uses `codex exec --json --ephemeral --sandbox read-only` with a
   structured output schema and the prompt on standard input.
2. Share the example in memory. Capture its revision and select only `e4`.
3. Start a turn and immediately cancel it. The turn handler accepted the
   cancellation. Start a separate turn with a fresh request ID and the same
   selection and revision.
4. Ask “Without tools, answer in one sentence. What should a designer check
   before retrying message submission?”

The second turn reached `answered`. It recommended checking acknowledgements
and using a stable message ID to deduplicate retries. The client required no
interactive permission prompt in this run. No file was edited or published.

## Disclosure shown before Send

Before **Send**, the Ask dialog names what the client receives, including any violated decision
binding on a picked connection:

> Your question, the selected blocks and connections with their names, types, properties and notes,
> the connections of a selected block, the names of the blocks they join, uncertainty labels,
> applicable decisions, and, for a picked connection that contradicts a decision, the decision,
> database, service, caller and connection ids. Investigation notes and sources are omitted from
> the prompt.

When a picked connection contradicts a bound decision, the dialog also shows a **Violates a
decision** row naming the decision id, the one permitted caller and the picked connection before
anything is sent.

## Limits

The provider receives the question and the context in the prompt. A read-only
sandbox still allows reads. The empty working directory kept the test separate
from private project files. The local sign-in can incur usage charges. Cancelling
a process cannot recall data already sent or guarantee that the provider stops
billing. A new turn was explicitly started after cancellation.
