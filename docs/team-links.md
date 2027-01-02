# Who can open a team link

In **Share**, choose **My team**, then choose who can open the link.

- **Everyone in my Workspace** is the default. Anyone signed in to your Workspace can open the link.
- **Only people I name** starts with you alone. Enter Workspace emails under **Add members by email**, choose **Make the link**, then confirm the readers in **Share**. No email is sent — copy and send the link yourself. You can also search current named readers and publishers (pending vs accepted) and add readers directly in **Share**, or manage removal and roles in **Link settings**. Accepted publishers can also open the link. Review assignment is separate from publishing rights. Forwarding it gives nobody new access.

The owner can change this choice under **Link access** in **Link settings**. Both choices keep the reader list. Opening the link to everyone asks for confirmation because they’ll see earlier versions too. Listing a link in the Workspace directory never changes who can open it.

Only the owner sees the reader list. You can name up to 100 readers. Opening the link is optional. For example, a team can give 100 people access and request approval from just two reviewers. Choose **Add multiple viewers**, paste addresses separated by commas or new lines, then check the preview. Existing readers and duplicates are skipped. Invalid addresses or a stale list cancel the update. Send the link to your teammates yourself.

The first time someone uses their verified address to read the link, access stays with that account. A directory or watching result can also link the account. **Account linked** does not tell you whether the person viewed the diagram or approved a version. If the address goes to someone else, remove it before adding it again. After a handover, two accounts may have the same address. Removing that address removes both as readers.

## Review a teammate’s access

Open **Library → My links → Review teammate access** with a Workspace account. Enter the exact email and choose **Check access**. Each scan reads the live team links you own, including unlisted ones. It excludes links other people own and anyone-with-the-link shares. Matching ignores case and surrounding spaces. The search runs in this browser.

Select **Include pending version reviews** to check outstanding decisions on retained versions, even if the teammate has already lost access. This adds one request per team link you can manage. The browser keeps matching version numbers and discards the addresses returned by the service. A pending decision gives no access by itself. Use **Version review** to replace the reviewer before removing access. If assignments are unavailable, recheck them separately before signing off.

Check named readers, accepted publishers, pending invitations and ownership offers separately. A reader linked to an account may still refer to an earlier holder of a reused address. A Workspace-wide link can remain readable even after an individual role is removed. An unavailable link needs another check.

Choose **Review** beside a system to open its link settings. Change access there, then scan again to confirm. Closing the review, switching accounts or editing the address clears results. Cancelling stops new reads and ignores late responses.

## Publishing and ownership

**Publish** shows who can open the link before you send an update. The owner sets the title and lifetime, manages access, listing and channels, and can stop the link. Channels stay saved but paused while the link is for named people. They resume on the next publish after you open the link to the Workspace.

In **Link settings → Add people**, enter an email and choose a role.

- **Viewer** is the default for new people, including bulk additions. Viewers can read the diagram, previous versions and discussion.
- **Commenter** can also ask questions and reply when Team discussion is enabled. Existing readers keep this ability. Use the dropdown beside a name to switch between Viewer and Commenter.
- **Publisher** can publish updates and request reviews after accepting an invitation. Choose **Invite to publish…** beside an existing reader to prepare an invitation. You can have up to 100 publishers, including pending invitations.
- **Owner** controls access. Use **Ownership** to offer a transfer. If the recipient of an invitation or offer cannot open the restricted link yet, they get Viewer access in the same operation.

On Workspace-wide links, teammates without an individual role can still comment. Removing a Viewer restores that default. Restrict the link to limit who can open it. Accepted publishing rights are separate. Removing a reader entry alone does not revoke publishing rights.

Under **Recent access changes**, owners can see who changed a role, the old and new role, the affected address and the UTC timestamp. The link keeps up to 150 access changes. Earlier records may only say that a reader was added.

Send your teammate the link. They can accept or decline in **Share** or **Link settings**. Invitations and offers expire after 30 days. An accepted publisher can publish from their copy. If another version is already out, they can open it beside their copy and choose what to bring over.

You can withdraw an ownership offer until your teammate answers. Once they accept, they manage the same link, versions, watchers and channels. You become a Viewer. The transfer and your new role appear in access history. If the owner has left your Workspace, see how the service operator can [move a team link](sharing-deploy.md#when-the-owner-of-a-team-link-has-left).

## Version review

When [version review is enabled](../server/README.md#turning-reviews-on), a team can agree on one exact version of a link. You can [check approval across published systems](portfolio.md#check-published-versions) in the portfolio.

1. **Ask.** The owner or a publisher chooses **Version review** from **Share**, **Publish** or **More** and names 1 to 10 people. The person who asks and the person who published the version cannot review it.
2. **Decide.** Each reviewer finds it in the **Library**, under **Waiting for your review**. They open that version, see what changed since the last approved one, and approve it or ask for changes with a reason. Sruja sends no email.
3. **See.** Everyone who can open the link sees which version is approved, by whom and when, and whether the latest one is newer. They also see each decision and its reason.

For an external reviewer, use **Only people I name**. As owner, enter their Gmail or Google Workspace address in the review form. Check the addresses shown and choose **Grant access and request review**. If saving fails, nobody gains access.

**This shares the link’s history and future versions**, including review notes and decisions. For a single snapshot, publish a separate link. Replacing a reviewer keeps their reader access. Remove them in **Link settings** to end access. Remove all external readers before opening the link to your Workspace.

Open **Review audit trail** on a version to check the original reviewers, replacements, Slack and Google Chat comments, decisions and reasons in time order. Only assigned reviewers can decide. A Viewer assigned to review a version can approve it or request changes without gaining discussion rights. A later decision supersedes the previous one for that reviewer on that version only.

**Download review history** fetches the latest decisions and saves a JSON snapshot for all reviewed versions, including email addresses and notes. Keep the file in an approved location before the link expires or is stopped. It is an unsigned snapshot. The service keeps review records for the lifetime of the link, even when the diagram version leaves history.

When team discussion is enabled for teammates with commenting rights, choose **Discuss version** in a review to open that version and ask a question. A question leaves the decision unchanged.

To discuss a journey, open its diagram and choose **Team discussion** → **Ask a question** → **A scenario or step**. Choose a published scenario and either **Whole scenario** or the step you tested. For example, QA can ask whether retrying a payment creates a second receipt. A designer or engineer can choose **Show in version** to see that same step in Flows, even after a later version changes the journey. Once the version leaves history, the thread retains the scenario name and step number.

Use **Add follow-up** in an open thread to agree on an owner, a deadline and a way to verify the change. Everyone with access to the link can see the task and its history. The owner label sends no notification. After checking a fix, the thread starter, owner or publisher can use **Verify follow-up** to record the tested version and result in **Task history**. Other commenters can reply with what they tested. Verification leaves version approval unchanged. See [Track work from a discussion](portfolio.md#track-work-from-a-discussion) to review assignments across systems.

A version is approved once every reviewer has approved it. A new version needs its own review. Reviewers can change their mind. Earlier decisions stay on show.

If you named the wrong person, choose **Ask someone else** beside them. This works until they have decided, and everyone who can open the link sees the change. The owner and the person who asked can do this, unless they are a reviewer of that version. If neither can, publish again and ask for a review of the new version.

### Tell a reviewer in Slack

If you do not see **Connect Slack**, choose **Copy review message** and paste it into a private Slack conversation or Google Chat. This works without a chat app. The recipient still needs access to the link.

When [Slack notifications are enabled](../server/README.md#private-slack-notification-of-a-review), a review card offers a private Slack message beside each reviewer still to decide, under **Share version N for review**. Sruja sends no email.

1. **Connect.** The owner chooses **Connect Slack** in the request form or on a review card. Sign in to the invited Slack workspace with your Sruja work email. If approval is required, request it in Slack and start again after approval. If a colleague has installed Sruja, choose **Use workspace** to verify your membership and connect this link. Return to the review card and verify the workspace name. If it has not appeared, choose **Check again**. Only that workspace is connected to the link, and the owner can disconnect it at any time. No teammate list is read, and nothing is posted to a channel. Slack's install screen names three permissions: sending a message as the app, finding a person by their address, and viewing people in the workspace. The last is there only because Slack grants the address lookup with it and never without it; Sruja does not list the workspace's people.
2. **Notify.** The owner or a publisher chooses **Notify in Slack** beside a reviewer. Sruja asks Slack for the account with that reviewer's address in the connected workspace and sends it one private message: the version number and a link that opens exactly that version. The message carries no diagram data, note or address, and Slack's preview of the link is turned off.
3. **Decide in Sruja.** The reviewer opens the link, chooses **More → Version review** and approves that version or asks for changes. A later publication needs a separate decision.
4. **Optional Slack actions.** If the private card has buttons and you received it yourself, open the version and choose **Enable Slack actions** in Version review. For up to 24 hours, return to the same DM and choose **Comment**, **Request changes** or **Approve**. Check the version number before submitting. Slack processes what you type. Everyone with access to the link can read it in Sruja. A comment leaves your decision open. After a decision, use Sruja for any correction. Choose **Disable Slack actions** at any time before deciding.

External reviewers need a full member account with the same email in the connected Slack workspace to receive a DM. Slack finds the person by address alone. A display name is never matched, and nobody is given access by being told: if the reviewer cannot open the link, Sruja says so and sends nothing. The same is true for a guest or a bot in Slack, an address Slack does not hold, or a reviewer who has been replaced or has already decided. Each request checks all of this again before sending.

A notice is sent once for each assignment. If Slack confirms the message, the card says **Told in Slack** and offers no second button. If Slack did not confirm, the card says the message may have been sent, and a retry sends nothing again: check Slack first, or copy the link. If Slack refused outright or asked Sruja to wait, nothing was sent and the button stays for another try. **Copy review message** and **Copy link** stay beside all of this as the fallback.

Disconnecting one link leaves other links connected. Removing the app from Slack stops notifications for the workspace. Each link needs fresh approval from its owner after reinstallation. The encrypted token stays on the share service for up to 30 days of use. It is never sent to a browser or written to a log.

## Removing access

A publisher can leave, or the owner can remove them. On a restricted link, remove both publishing and reading rights if someone has both. Check **Recent access changes** to see who changed what and when. Earlier downloads, copies and messages can’t be taken back.

Once the owner stops a link, nobody can open it or publish to it again. Every copy stays, and can be shared under a new link.

If you can no longer open a link, ask its owner to add you. You can keep working on your own copy.

## Find an affected team before asking for review

When your installation enables directory dependencies, open the published system and go to **Overview → Who depends on this system**. Each row names the team and version that declared a dependency. Open a row to inspect the consumer, then go back. The list covers only direct dependencies from visible directory entries. Older systems appear after republishing. An empty list cannot rule out other consumers.

With version review enabled, choose **Review this system with affected teams** to check the current system’s published version. A publisher can then choose **Ask for a review**, confirm the version and enter eligible people. Opening the form sends nothing. A team name is a clue about whom to ask and grants no access.

In the other direction, select a dependency block and look under **Another team’s system**. Its version is the one seen in the directory lookup. **Open system** prefers a previously saved local copy, which may be older and remains on the device after access ends. Fetching a new copy requires current access. If a link stops working, the block remains usable. Confirm the replacement with the owner before changing the link.

To point directly at a service, choose **Link to a published system** or **Change** under **Another team’s system**. Search for the block name, then choose the matching block under the correct team. Check the diagram and block IDs if names repeat. Choose **Link to this system** to return to the whole system. If a target disappears, the overview opens with a warning.
