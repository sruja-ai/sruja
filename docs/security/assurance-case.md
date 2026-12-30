# Security assurance case

This document summarizes Sruja's security requirements, trust boundaries, threats, and implemented controls. Detailed reviews live alongside it in [share-links.md](share-links.md) and [mcp.md](mcp.md).

## Components and trust boundaries

The system model is checked in at [architecture/system.json](../../architecture/system.json) and deployed across four boundaries:

1. **Browser editor (`src/`, `app.sruja.ai`)** — Runs locally in the user's browser without requiring sign-in. Diagrams stay local unless the user explicitly exports, saves to Google Drive, or shares them.
2. **CLI and local MCP server (`cli/src/`)** — Runs as a local process on the operator's machine over stdio (`sruja mcp --allow <dir>` or `--project <dir>`).
3. **Share service (`server/src/`)** — Runs on Cloud Run and handles `/s/<name>` encrypted snapshots, Workspace team links (version history in Firestore), and the optional hosted assistant.
4. **CI and release pipeline (`.github/workflows/`)** — Runs linting, type-checking, unit/property-based tests, Firestore emulator integration tests, Playwright browser checks, CodeQL, OpenSSF Scorecard, and SLSA release provenance signing.

## Core threats and mitigations

| Threat | Mitigation and evidence |
| --- | --- |
| **Unauthorized reading of anonymous share links** | Snapshots are encrypted in the browser with WebCrypto `AES-GCM` (256-bit key, fresh 12-byte IV per seal) in [`src/io/shareCrypto.ts`](../../src/io/shareCrypto.ts). The decryption key stays in the URL `#` fragment, which browsers omit from HTTP requests. The share service stores only ciphertext. See [share-links.md](share-links.md#how-a-link-works). |
| **Unauthorized access to Workspace team links** | Team links require verified Google Workspace sign-in via Firebase auth, enforce explicit publisher/reader access checks on the server, and keep versions in Firestore. See [share-links.md](share-links.md#team-links) and [`server/README.md`](../../server/README.md). |
| **Resource exhaustion / abuse of hosted endpoints** | Upload and assistant routes enforce atomic Firestore rate limits (failing closed when the limiter cannot count), keyed address hashes, strict payload size caps, and optional Turnstile checks for temporary public assistant requests. See [`server/README.md`](../../server/README.md). |
| **Malicious or oversized local inputs (MCP / diagrams)** | The local MCP server enforces allowlisted directories (`--allow` / `--project`), skips hidden entries and symlinks, bounds file size (5 MiB), JSON-RPC message size (8 MiB), and directory enumeration (1,000 entries / 100 JSON files / 25 MiB), treats drawing URLs as untrusted data without fetching them, and exposes no file-apply operation by default. See [mcp.md](mcp.md). |
| **Clickjacking, MIME sniffing, referrer leaks, and XSS** | Security headers are configured in [`firebase.json`](../../firebase.json) (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`) and `server/src/` (`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`). |
| **Supply-chain compromise and unverified releases** | GitHub Actions and container images are pinned; workflows use least-privilege tokens; Dependabot checks dependencies weekly; CodeQL runs on `main` and PRs; GitHub Releases include SLSA provenance attestations (`*.intoto.jsonl`); the `sruja-ai` GitHub organization requires secure (non-SMS) 2FA. |
| **Silent regressions in security or data integrity** | CI enforces `oxlint --deny-warnings`, TypeScript checks, 80% branch coverage thresholds in both [`vite.config.ts`](../../vite.config.ts) and [`server/vite.config.ts`](../../server/vite.config.ts), Firestore emulator tests, and property-based round-trip tests. |

## Secure design principles applied

- **Fail-safe defaults:** Optional paid assistant features are disabled by default; rate limiters fail closed when counting fails; local MCP read access requires an explicit directory grant and does not write files or access the network.
- **Least privilege:** Workflow tokens default to read-only or `none` with job-level write grants only where required; MCP grants are scoped to `--allow` or `<project>/architecture`.
- **Minimize attack surface:** Core diagramming works offline in the browser with no account, backend, or server secrets.
- **Input validation and bounds:** Inputs from untrusted files, drawings, and HTTP requests are validated against schemas, allowlists, and explicit byte/count limits before use.

## Known limitations and residual risks

- **Anonymous share links:** Anyone holding the complete link (including its `#` fragment) can decrypt the snapshot.
- **Single active maintainer:** Code review currently relies on one active maintainer (`@koladilip`) plus automated CI/SAST checks. See [GOVERNANCE.md](../../GOVERNANCE.md).
- **External audit:** Share links received an internal two-agent security review documented in [share-links.md](share-links.md); the project has not yet completed an independent third-party security audit.
- **TLS:** Hosted services rely on Firebase Hosting and Cloud Run TLS defaults (TLS 1.2+); the codebase does not disable certificate verification.
