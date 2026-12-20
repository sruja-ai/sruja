# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. From the repository's **Security** tab, choose **Report a vulnerability**. Only the maintainers can read what is written there.

Report files or links that cause the app to lose work, expose data or stop responding. Please also report unauthorized access to stored diagrams or data retained beyond its expiry.

## Who can read a diagram

You can work locally in the browser or open a file. Optional features contact other services, including Google Drive for files and Firebase and Google for sign-in.

- **Anyone with the link** shares a snapshot encrypted in the browser. The key stays in the URL fragment (after `#`), which browsers omit from HTTP requests. The [share service](server/README.md) stores encrypted bytes. Anyone with the complete link can decrypt the snapshot.
- **My team** requires Google Workspace sign-in. The service can read the diagram and keeps version history in Firestore. People in the publisher’s Workspace who have the link can open it.

The [local MCP server](docs/security/mcp.md) reads files the operator grants. It does not write files or access the network.

## Supported versions

Only the default branch receives fixes.
