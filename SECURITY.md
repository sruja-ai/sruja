# Security policy

## Reporting a vulnerability

[Report a vulnerability privately on GitHub](https://github.com/sruja-ai/sruja/security/advisories/new).
Keep the details out of public issues and pull requests.

Include the affected version or commit, steps to reproduce, what you expected and what happened.
Use a minimal example with invented data. Remove credentials, private diagrams and live share links.

Report files or links that cause the app to lose work, expose data or stop responding. Please also report unauthorized access to stored diagrams or data retained beyond its expiry.

### What happens next

1. **Acknowledge:** Maintainers acknowledge the report in the private GitHub advisory thread and confirm whether they can reproduce it. Follow up there if you have not heard back within a week.
2. **Assess:** We determine impact across the affected components (editor, CLI, local/remote MCP, or share service) and ask for any missing details.
3. **Fix and verify:** Fixes are developed with regression tests covering the failure mode. If the issue affects a hosted service or published CLI release, we verify the fix in CI before release or redeployment.
4. **Disclose:** Fix timing depends on severity and verification effort. We coordinate a disclosure date with the reporter before publishing details so users have time to update. Once fixed, we publish a GitHub Security Advisory and include the fix in the release notes.

### Credit

We publicly credit reporters in the published GitHub Security Advisory and release notes unless the reporter asks to remain anonymous.

## Security architecture

See the [security assurance case](docs/security/assurance-case.md) for the trust boundaries, threat model, and mitigations across the browser app, CLI, MCP server, and share service.

## Who can read a diagram

You can work locally in the browser or open a file. Optional features contact other services, including Google Drive for files and Firebase and Google for sign-in.

- **Anyone with the link** shares a snapshot encrypted in the browser. The key stays in the URL fragment (after `#`), which browsers omit from HTTP requests. The [share service](server/README.md) stores encrypted bytes. Anyone with the complete link can decrypt the snapshot.
- **My team** requires Google Workspace sign-in. The service can read the diagram and keeps version history in Firestore. People in the publisher’s Workspace who have the link can open it.

The [local MCP server](docs/security/mcp.md) reads files the operator grants. It does not write files or access the network.

## Supported versions

Security fixes go to `main`. Older releases do not receive backports. If you run your own copy,
update to a commit or release that includes the fix and redeploy the affected components.
