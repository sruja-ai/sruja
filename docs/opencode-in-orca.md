# OpenCode in native Orca Chat

Use this workflow when the user authorizes delegation to OpenCode. First [check assignments and capacity](../AGENTS.md#coordinate-before-launching). A native chat can be active even when the orchestration worker list is empty. Check `orca agent list --json`, the issue, open PRs and worktrees. Continue an existing assignment in its original chat.

## Assign an open issue

From the coordinating Sruja worktree, check `command -v assign` and `assign --help`. The local `assign` and `sruja-preflight` helpers are optional and installed separately from this repository. If either is missing, use the [manual workflow](#launch-without-the-helpers).

Replace `ISSUE` with an open issue number. Preview first, then run **one** assignment after checking ownership.

```sh
sruja-preflight
assign ISSUE flash --dry-run
assign ISSUE flash
```

| Command | OpenCode model | Task |
| --- | --- | --- |
| `assign ISSUE flash` | `zai-coding-plan/glm-5.3-flash` | Focused fix and tests |
| `assign ISSUE 5.3 --review` | `zai-coding-plan/glm-5.3` | Read-only investigation |
| `assign ISSUE 5.4 --review` | `zai-coding-plan/glm-5.4` | Independent review |
| `assign ISSUE` | OpenCode's configured default | Fix with no model preference |

`--review` requests read-only work with any model. Without it, the brief permits local edits and a commit. Review mode relies on the agent following the brief. Use the manual workflow for a custom scope.

The helper links a new child worktree to the issue. For a named model it sends a short check to native Chat, verifies the provider and model, removes the temporary configuration and sends the task in the same chat. A dry run checks eligibility without opening a chat or contacting the model. Model availability does not establish remaining quota.

## Launch without the helpers

Use the Orca CLI selected by the Orca skill. These examples use `orca`. Check `opencode models` for the exact ID. Orca's OpenCode 2 launcher does not accept `--model`. Keep global settings unchanged.

1. From the coordinator, replace `ISSUE` and create one child. Confirm its path, parent, clean status and HEAD against the latest `origin/main`. Use the returned child ID for `CHILD_ID`.

   ```sh
   git fetch origin main
   orca worktree create --parent-worktree active --name issue-ISSUE --reference https://github.com/sruja-ai/sruja/issues/ISSUE --json
   ```

2. For a named model, create a temporary `opencode.jsonc` in the **child root**. If the child already has OpenCode configuration, stop and inspect it before proceeding. Never overwrite it. For Flash use the following content. For another model, replace the model name with the part after the slash in the table.

   ```json
   {"model":{"providerID":"zai-coding-plan","model":"glm-5.3-flash"}}
   ```

3. Launch a native chat. Replace `CHECK_TOKEN` with a unique label so you can identify the turn. Confirm `outcome.kind` is `structured` and save `outcome.sessionId` as `CHAT_ID`. If the user left the model unspecified, skip the temporary file and send the brief directly in place of the check. Once delivery is confirmed, skip steps 4 and 5.

   ```sh
   orca agent launch --agent opencode2 --surface chat --worktree 'id:CHILD_ID' --prompt 'CHECK_TOKEN Respond only READY. No tools or edits.' --json
   ```

4. In the child, find the OpenCode session matching the directory and check token. Replace `SESSION_ID` with its OpenCode ID. Inspect the assistant reply locally. A READY reply alone does not identify the model.

   ```sh
   opencode session list --format json
   opencode session export SESSION_ID | jq '.messages[] | select(.type == "assistant") | .model'
   ```

5. After the check finishes, remove only the unchanged temporary file you created, even if verification failed. Require a successful turn and matching `providerID` and `id`. On failure or mismatch, report the error and withhold the task. Otherwise send the brief once to the verified chat. Include the issue, permitted files, expected outcome, checks and reporting instructions.

   ```sh
   orca agent send 'orca_session_id:CHAT_ID' 'TASK' --json
   ```

## Continue the same conversation

Use the native chat tab or `orca agent send` with its Orca chat ID. The OpenCode session ID is for inspecting the underlying conversation. Neither ID is an orchestration dispatch ID. If delivery is uncertain, check the chat before taking further action. Never start a second owner to recover a missing receipt.

For an existing OpenCode terminal session, open its interactive tab in the original worktree and choose **Resume in New Chat**. Confirm the original prompt and latest reply appear in Chat. If only the shell remains, reopen the saved thread with `opencode --session SESSION_ID` in that worktree first. Keep session exports private.
