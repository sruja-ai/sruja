# Who takes the next step?

On 25 December 2026, two local examples produced the same next action in the editor, CLI and MCP. Adding a proposed evidence record through MCP left both actions unchanged. The fixtures simulate evidence and reviewers. They measure consistency, not the speed or accuracy of real teams.

| Open a drawing | Evidence on revision r2 | Next action with or without a proposal |
| --- | --- | --- |
| [API change](../examples/workflow-api.json) | Contract test result expired on 1 December | API team runs the contract suite again on r2. |
| [Database migration](../examples/workflow-migration.json) | Rollback plan is current. Rehearsal is missing. The data owner approved r1. | Operations rehearses the rollback on a disposable copy. Then request the owner’s decision on r2. |

## Try the examples

Open either file in the editor and expand **Why** on its review question. On a phone, open the review panel first. The files are ordinary diagrams with a custom change block and an advisory policy. Each is a snapshot. Changing a checkbox cannot establish that someone ran a test or approved a release.

From a checkout with dependencies installed, run the following offline.

```sh
npm run -s cli -- questions docs/examples/workflow-api.json
npm run -s cli -- questions docs/examples/workflow-migration.json
npm run test -- cli/src/workflowTrial.test.ts
```

The [test](../../cli/src/workflowTrial.test.ts) compares the browser review engine’s questions with both commands and with MCP `review_open` on temporary copies. Its agent path sends a synthetic claim via `review_preview` using the exact revision. The returned proposal names the agent and base revision. Neither file changes. The unassisted path reads the same input without proposing anything. The browser walkthrough checked the visible question and responsible team at 390 and 1440 pixels with touch and keyboard in Chromium, WebKit and Firefox.

## What the experiment adds

The [test-only template](../../cli/src/testing/workflowTrial.ts) selects steps by change type, checks prerequisites and retains each supplied record with its author and revision. For this trial the clock is fixed at 25 December. A missing, expired, conflicting, rejected, incomplete or superseded record keeps its step open. A proposed record cannot count as verification. Only an explicit approval fixture can settle the owner step. There is no identity verification in this local example.

The expander rejects duplicate steps, cycles, missing dependencies and plans over 32 steps. The test switches explicitly from 1.0.0 to 1.1.0, introduces a compatibility check, then returns to 1.0.0 with the same facts. A quiet review only means the fixture has no remaining step.

Policies already explain a risk and show an action on all three surfaces. They do not order prerequisites, bind an owner decision to a release revision or establish whether an external test actually ran. Keep those checks in the existing delivery process. Neither example needs a macro language. No template loader, script runner, credential, network integration or new editor control was added.
