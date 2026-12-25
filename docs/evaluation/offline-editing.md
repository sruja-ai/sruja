# Can a diagram survive a disconnected workday?

**Keep the browser as the first choice.** A cached standalone editor handled
local work in this trial. The main remaining risk is losing the latest edit
when the browser stops abruptly. A desktop wrapper around the same editor
would inherit that risk. Keep a JSON copy before closing the browser or
changing devices.

The experiment ran on localhost. Sruja does **not** currently install this
cache. The [standalone bundle](../standalone-deploy.md) still needs a
reachable static server to start. If using a local server, keep its host and
port stable so the browser can find the same storage.

## What worked

I used the standalone artifact from `57ef7489` on macOS in headless Chromium,
with separate persistent profiles at 390 × 844 and 1440 × 844. Both widths
passed the following walk.

1. Load the editor once online. Register the trial worker described below,
   wait for it to control the page, disconnect and reload.
2. Press Enter on **Add a block**, search for Service and press Enter.
   Select the block. On a narrow screen open **Review panel** → **Properties**.
   Type a new name and leave the cursor in the field.
3. Reconnect briefly and install a second worker with a new cache name.
   Verify it waits and the draft stays in the field. Disconnect, press Enter
   and reload immediately. Repeat with a normal tab close instead.
4. Restart Chromium offline with the same profile and open the saved system
   address. The named block returned. Navigation to the visible block took
   70–99 ms in these runs, excluding browser launch. Neither layout scrolled
   horizontally.
5. Make every storage write throw `QuotaExceededError`, then rename the block
   again. The save warning appeared. Press Enter on **Download it** and
   inspect the JSON for the latest name. Reload to see the earlier saved
   name. The download holds the only copy of the new name.

Forcing the entire browser context to close immediately after Enter lost the
latest change in one trial. The editor normally waits 400 ms and also saves
on page hide. A forced shutdown can interrupt this. An update must never
force a reload while work is pending.

## Scope and maintenance

The disposable test origin used a web manifest with start URL `/` and
standalone display. Its worker cached 81 fixed paths, including all build
assets (about 4 MiB on disk), icons, the manifest and the root page.
Installation fetched them with credentials omitted. Only same-origin GETs
for those exact resources qualified. Root navigation always looked up the
fixed shell key `/`. No runtime response was added. Both cache generations
had zero keys with query strings. Diagram data stayed in browser storage
and downloads. Use a separate origin for this experiment, away from signed-in
pages, shared links and private data.

This build omits team sharing and Drive. Live review, publishing and fetching
a remote policy need connectivity and a configured service where applicable.
Use a policy file and exchange JSON while disconnected.

Shipping this would require regenerating the asset list on every build,
keeping the last working generation through an interrupted update, removing
obsolete caches after old tabs close, and testing storage eviction and
recovery. The trial retained both generations and changed the worker only.
It did not exercise OS installation, a real phone, a schema migration,
assistive technology or enterprise browser policies.

## Desktop decision

| Task | Browser path | What a native shell would add |
| --- | --- | --- |
| Start and install | Open a link or serve the standalone files. A cached start needs one online visit. | Per-platform packages, signing and a first launch test. No native startup time measured. |
| Upgrade | Keep the old tab working until the user closes it. | An updater, rollback and tests with pending edits on each OS. |
| Access and review | Keep keyboard controls, phone layout and review links in the browser. | Test OS focus, shortcuts, screen readers and link routing across two windows. |
| Work in Git | Use [local revision comparison](../cli.md) and open a project folder. | File associations and watching a checkout would need permissions and conflict handling. |

For [#248](https://github.com/sruja-ai/sruja/issues/248), defer a native
prototype. No task in the trial required one. Reconsider if a team can
reproduce a blocked workflow, such as managed devices preventing local file
access or missed external edits that require a repository watcher. Measure
that same task on both paths before taking on another distribution channel.
