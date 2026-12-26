# System portfolio

Choose **All systems** in the top bar or **System portfolio** in the Library. Use the search box for a system, diagram, system owner, control owner or check ID. The six counts reflect the rows matching the filters. Expand a row to see the diagrams behind those counts.

Under **Maintenance**, use the reason buttons to open the relevant diagram in Questions, Changes or About. Toggle reasons to narrow the queue. The system total counts each question once across diagrams, with its places shown separately. Each diagram has its own counts. A missing deployment comparison means the state is unknown. A partial inventory cannot establish that a resource was deleted.

## Choose the scope

- **On this device** groups nonempty diagrams by their system tree and includes the open drawing’s current edits. Choose **Review** on a diagram to work through its findings.
- **Workspace directory** appears when signed in to a configured team service with a Workspace account. Choose **Scan listed systems** to read the latest version of each listed link visible to your account. The scan counts as opening those links and can bind a named reader address to the account. It reads at most three designs at once and adds nothing to the local Library. **Open copy of vN** opens the scanned publication in a separate local copy, even if the team has published again. Use the directory to return to an existing local copy.
- Use **Cancel** to stop starting reads. Requests already sent may finish. Changing accounts, switching sources or closing the sheet discards the Workspace report.

A Workspace row represents one listed link. Two links to the same system count twice. Unlisted systems and links you cannot discover are outside this scope. The directory can hold up to 200 links. Each scan is a point-in-time reading of individual versions. An incomplete scan warns about unavailable designs, changes detected during pagination or loading, missing packs and import warnings. Rescan after a publish or access change.

A question is one review card. A card may cover several places, such as three services without owners. The system total includes each diagram once, including named views. Map totals beneath a block include only diagrams inside it. CI blockers count invariant cards separately, including answered and set-aside cards. Proven violations and unverified checks both block CI. Earlier reports that counted individual places can still be compared by affected system.

## Run a review meeting

1. **Executive or engineering lead** — Select **No owner** or **Review due or changed**. A review needs attention after 90 days, when a baseline changes, or when the review date or comparison is missing or unusable. The system owner comes from About on the root diagram.
2. **Security and policy owners** — Select **Multiple policy versions** or **Policy definition conflict**. A conflict means the same ID and version describe different definitions. Select the intended policy version and check **Show systems with a diagram missing this version** to find rollout gaps. The denominator covers all nonempty diagrams in the scan. Session previews do not count.
3. **Risk owners** — Look for missing control owners, review dates and evidence requests. Overdue dates use the browser’s calendar. These checks include policy rules that currently raise no findings. Check active and expired exceptions, decisions that need review, stale or conflicting evidence and detached records. These counts use the policy records included in the drawing. The report omits private reasons and evidence text. An evidence request describes what to ask for. It does not establish that evidence was collected or verified.
4. **SREs and developers** — Check deployment differences and missing or partial snapshots separately. Blocking counts include unverified invariants and those answered or put aside. Open policy findings exclude questions already answered or put aside.
5. **Architects, UX and QA** — Review the affected flow, discuss the published version with its [team](team-links.md) and record a decision on the design. Recheck the findings and compare the next version.

## Prepare a leadership brief

Choose the systems to discuss and set the expected peak traffic. For trends, open **Compare earlier report** and load a JSON report from the same source. Expand **Leadership brief**, review the preview and choose **Download brief** for a plain text copy. The download reflects the current filters and assumptions. It stays on your device until you share it.

The brief includes counts of affected systems, coverage of approval and task data, a capacity estimate and suggested next steps. Counts can overlap. A system with two overdue controls contributes one system to the overdue count. The task section counts individual tasks. Capacity counts each service occurrence. Use the detailed rows in the portfolio to assign work.

Trends require an exact, unique system name and matching inventories of diagram names, policy IDs, versions and checks. Each trend includes only systems with data in both reports. For example, **With overdue tasks · 3 → 1 of 8 compared** means three of those eight systems had overdue work earlier and one does now. It cannot establish which tasks were resolved.

The text excludes names, links, search terms, messages and decision details. Dates and aggregate counts can still identify a small group. Check the selection and audience before sharing. Keep the JSON separately if you plan to compare again.

### Track changes across review cycles

Under **Compare earlier report**, select two to twelve earlier JSON reports in one file selection. Each file can be up to 5 MiB, with a combined limit of 20 MiB. Use reports from the same workspace or device. Sruja checks the source type but cannot verify the workspace identity. Scan times must be distinct and earlier than the current scan.

**Review history** orders the scans by time, with the current selection last. Choose blockers, overdue controls, expired exceptions or overdue tasks. Each bar shows the number of affected systems out of the same group on every date. A system needs a unique matching name and the same inventory of diagrams and policy checks throughout. Empty systems and diagrams marked incomplete are excluded. If a task list was unavailable in March, that system is excluded from the overdue task history for every month. Its control deadlines can still count.

**Compare current scan with** selects the earlier date for detailed changes. It defaults to the most recent earlier scan. This two-date comparison may include systems missing from other dates. The leadership brief includes both the selected comparison and the full history of aggregate counts. **Clear comparison** removes all loaded reports.

## Review policy deadlines

Expand **Policy deadlines** for the systems shown. Choose 7, 30 or 90 days ahead. The list includes past deadlines, today and the last day of the selected window. Dates use the local calendar at scan time. Refresh after midnight.

A control review is due on its recorded date. An exception still applies on its last day. Exceptions with the same check and date in one diagram share a row, with each affected target counted once. The owner is the control owner. Open the system and review the named check before renewing an exception. Reopened or unclear decisions appear under **Decision needs review**. Use **Control review date missing** to find unscheduled checks.

### Review controls by owner

In **Maintenance**, expand **Policy controls by owner**. Choose a control owner or **Unassigned**, then narrow the list to overdue reviews, missing review dates or missing evidence requests. These filters apply only to this list. It includes checks that raise no question and counts each check separately in each diagram. Overdue reviews come first, followed by checks without a review date.

**Review control** opens the check applied to the diagram. Opening a policy deadline takes you to the same place. A Workspace visit opens a local copy of the scanned publication. Look at the owner, review date and evidence request. Where available, expand **Evidence and decisions** to see records for affected targets. A missing question alone does not establish compliance.

To change the owner or date, select **Change a copy of this control**. The editor opens the whole policy at the check. For an update, keep the IDs, change the policy version and preview the result. **Use in this session** lets you inspect the proposed policy. Choose **Update this diagram** to apply it. Built-in policies receive a new ID when copied. Other diagrams and published versions do not change automatically. Scan again to check the rollout.

## Check published versions

In **Workspace directory**, select **Include version approvals** and scan. This adds one request per link. The counts follow your filters. Expand a system to see the number of reviewers who approved or requested changes, and the last approved version if it was earlier.

Owners and publishers can filter by **Reviewer access missing** to find links where an assigned reviewer still owes a decision and cannot open the link. Restore the person's access or replace them in **Version review**, then scan again. Earlier votes still count. The report includes the number awaiting access when the service provides it. Regular readers and older services omit that count, so an absent warning alone cannot confirm access.

Use **Version newer than approval** to find publications that followed an approved version. For example, if v1 was approved and v2 has no review request, v2 appears as **No review requested**. A diagram’s check date and passing policy checks cannot approve a published version. With [Version review](team-links.md#version-review) enabled, choose **Review published v…** to open a local copy of the scanned version and see the review sheet. Check the version number before deciding, especially if someone has since published an update.

If a link changed during the scan, was recreated, or the service cannot supply matching review data, its approval may be unavailable. Rescan before relying on the counts. Reports include totals, outcome and the last approved version. Reviewer names, comments and decision text stay out of the report. Compare two reports to see approval changes over time.

## Estimate peak traffic

Switch to **Plan peak traffic** to use the same scan and search filters. Returning to **Maintenance** keeps your planning inputs until you refresh or close the page. The **No recorded services** filter distinguishes an empty inventory from meeting a target. To estimate capacity, choose a multiplier and replace the example target of 100 requests per second per instance with a measured value. Filter to services for which the same assumption makes sense. For each service, multiply the recorded peak, divide by the target and round up. Subtract the recorded instance count, keeping a minimum of zero additional instances.

For example, 160 requests per second at 3× gives 480. A target of 100 calls for five instances. A service with two would need three more under these assumptions. Missing instance counts, missing peaks and unconfirmed estimates stay unknown. **No recorded services** means there was nothing to size. Demand exactly at the target needs no extra instance, including when the inputs are decimals. The calculation assumes even distribution and linear scaling. Check dependencies, latency and actual failover behavior before changing production.

Use **Individual service targets** to set a different measured limit for a service in one drawing. Choose the service, enter a positive target and select **Apply target**. For example, a service measured at 240 requests per second per instance can handle 480 with two instances. **Remove** returns that service to the shared target. These settings stay in the current scan. Rescanning or leaving the portfolio clears them.

### Allow for headroom and unavailable instances

Choose **Headroom per instance** to leave part of each target unused, including individual service targets. Set **Unavailable instances per service** to model a fixed number of instances being offline in each service with positive demand. Both settings start at zero. Leave them at zero if the measured target already covers those conditions.

For example, at 480 requests per second and a target of 240 per instance, two instances cover the peak. With 20% headroom the usable target falls to 192, so three instances must be available. Allowing one offline means four in total, two more than the current two. The planner shows the subtotal with and without reserves for the same selected systems. A recorded zero load adds no reserve. An unknown load remains unknown.

This estimates throughput under a fixed loss per service. It cannot predict a zone failure, autoscaling delay, minimum replica policy or recovery time. Use a load test and a failover exercise to validate the plan. The leadership brief and JSON include active reserve settings. Comparisons treat older reports as zero reserve and flag different settings.

### Compare traffic scenarios

The table compares 1×, 2×, 3×, 5× and 10× peaks across the systems shown. Choose a row to update the detailed plan. If you filter by **More instances needed**, changing the peak can change the set of systems. Clear that filter to compare a fixed group. The estimate counts each appearance of a service in a drawing. Check for duplicates across diagrams before budgeting. Extra instances are a subtotal for known services. If every load is unknown, there is no subtotal.

The JSON report includes the five scenarios and any individual target in each service plan. When comparing reports, the capacity difference uses the selected peak. If the peak, effective targets or service inventory differ, the comparison flags the mismatch. It reports gaps in coverage separately.

**Download shown rows** writes a local JSON report with the scan time, scope, assumptions, completion status and matching systems. A matching system includes all its nonempty diagrams. Review system, owner, control and service names before sharing it. The report omits team link IDs, raw diagram bodies, comments, evidence instructions and decision text.

## Track work from a discussion

In an open thread, choose **Add follow-up**. Record a person or team, a due date and the next concrete action. For example, QA could check whether retrying a timed-out checkout creates a second order. The thread starter, link owner or accepted publisher can edit or clear the task. Everyone with link access can read it. Owner labels grant no access and send no notifications.

A new publication keeps the task on the original thread and version. To check the fix on a later release, open the latest publication and repeat the steps in the task. Choose **Verify follow-up**, check the displayed version number, describe the observed result and choose **Verify v… and resolve**. If someone publishes or changes the task, review the new state before trying again. A failed check belongs in a reply so that the task stays open. Plain **Resolve** closes a thread without a verification note. Neither action grants version approval.

Resolving closes its task and reopening restores it. Open **Task history** to see who changed the task, its owner and its deadline, including when the thread was resolved or reopened. Each thread keeps its 25 latest task events. Older events drop off, with a count of omitted changes. Clearing a task keeps its previous text in history while retained. A concurrent edit requires refreshing and reviewing the saved version before retrying. Tasks share the thread's retention limits.

In **System portfolio** → **Workspace directory**, select **Include open tasks from discussions** before scanning. This adds one request per listed design read successfully. Filter for open, overdue or unavailable follow-ups, or search for a task owner. Dates use the viewer’s calendar at scan time. Expand a system to see the owner, due date and original version. Use **View discussion** when available to open the original thread. Scan again after making changes to update the counts. If the service cannot return task summaries, the scan is incomplete. The report includes counts only for these tasks. A missing count means tasks were not requested, and a null count means the summary was unavailable.

### Review workload by owner

After scanning with tasks enabled, expand **Workload by owner**. Owners with the most overdue tasks appear first. Check the earliest deadline, work due today and the number of systems involved. The summary follows the system filters. Selecting **Overdue follow-ups** limits it to past deadlines. Unavailable or unscanned task lists are counted separately.

Choose **Show tasks** for one owner, then expand a matching system. Owner labels match exactly after trimming. A person and a team with the same label share one row. **Clear task owner** restores the other tasks. The download and comparison always count all open tasks in each matching system, including work assigned to other owners.

### Review upcoming deadlines

Expand **Follow-ups by due date** to see tasks across the filtered systems, earliest first. The list follows the selected owner. Choose overdue tasks, tasks due today or the next seven days starting tomorrow. These dates use your local calendar when you scanned. The date selector changes only this list. If you selected **Overdue follow-ups** above, clear that filter to see other dates.

Choose **View discussion** to read the task in its original thread. Closing the discussion returns you to the same scan and filters. Scan again to see changes made since the scan. Switching accounts clears the scan.

## Compare two portfolio reports

1. At the start of a review cycle, choose a source and use **Download shown rows**. Keep the JSON file with the date and workspace name. It can contain system and owner names.
2. At the next review, scan the same source again. Use the same filters and include task summaries on both scans if you want to compare open work.
3. Expand **Compare earlier report** and select the earlier JSON file, up to 5 MiB. The browser reads it locally. **Clear comparison** removes the earlier report from the view.
4. Review owner changes, blockers, unverified checks, open policy findings, controls and follow-ups. For example, if overdue controls fell from one to zero but a review date went missing, check the underlying policy before closing the review.

The comparison requires an earlier timestamp and the same source type. Reports omit workspace and link identifiers, so select the correct workspace yourself. Only exact, unique system names match. Renamed systems can appear in both unmatched lists. Different systems can share a name across reports. Confirm identity before drawing conclusions.

Filtered and incomplete scans show warnings. Changes to diagram names, policy versions or control lists can change the counts. A smaller count alone cannot establish that someone fixed a problem. Unknown task counts stay unknown. The comparison tracks active and expired exceptions, decisions to revisit, requested policy changes, stale or conflicting evidence, detached records and unreadable records. If a diagram lacks these counts, the comparison marks them unavailable for the system. Exception dates and individual decisions stay out of the report.
