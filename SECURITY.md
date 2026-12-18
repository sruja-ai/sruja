# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. From the repository's **Security** tab, choose **Report a vulnerability**. Only the maintainers can read what is written there.

A diagram is kept in the browser or read from a file, and the app makes no network calls of its own except when a person asks for a link to share. Then the diagram is sealed in the browser first, with a key that stays in the link, and what is sent goes to the share service in [`server/`](server/README.md): one Cloud Run service that keeps sealed bytes and cannot read them. The local MCP server reads files an operator grants and never writes or reaches the network; its trust boundary is in [`docs/security/mcp.md`](docs/security/mcp.md). A file and a followed link are both input, so one that makes the app misbehave, lose saved work or stop is worth reporting. So is a way to make the share service keep more than it should, or to read what it keeps.

## Supported versions

Only the default branch receives fixes.
