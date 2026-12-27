# Private Microsoft Teams Review Notifications (#1079)

> **Status:** Independent delivery adapter, validation rules, and mocked tests only.
> Issue [#1079](https://github.com/sruja-ai/sruja/issues/1079) is **not** complete or enabled: no shared records, routes, credentials, UI controls, Teams app package, or live provider calls exist in this change.

## Scope

This slice adds only Teams-specific modules under `server/src/`:

- [`server/src/teamsReviewCard.ts`](../server/src/teamsReviewCard.ts) — exact version link builder (`#s=<id>&v=<n>&m=<linkMadeAt>`), canonical `linkMadeAt` check, minimal Adaptive Card v1.5 builder, and diagnostic redaction.
- [`server/src/teamsReviewRules.ts`](../server/src/teamsReviewRules.ts) — pure validation, trusted Bot Connector host allowlist, installer-to-owner and ownership-epoch verification, and verified identity-binding and recipient checks.
- [`server/src/teamsReviewTransport.ts`](../server/src/teamsReviewTransport.ts) — injectable HTTP transport implementing the single-tenant Azure Bot Connector REST API v3 and Microsoft Graph user-verification call with `redirect: 'manual'`, timeouts, `Retry-After` parsing, safe error-code extraction, and strict uncertain-send classification.
- [`server/src/teamsReviewDelivery.ts`](../server/src/teamsReviewDelivery.ts) — fail-closed orchestrator enforcing post-lookup transactional claim/re-authorization, optional pre-send guard, single-shot card delivery, generation-scoped settlement, revocation callbacks, no channel fallback, and no automatic email.
- [`server/src/teamsReviewRules.test.ts`](../server/src/teamsReviewRules.test.ts), [`server/src/teamsReviewTransport.test.ts`](../server/src/teamsReviewTransport.test.ts), and [`server/src/teamsReviewDelivery.test.ts`](../server/src/teamsReviewDelivery.test.ts) — mocked unit tests using synthetic fixtures only.

## Verified Microsoft Platform Approach

Verified against official Microsoft Learn documentation on 2026-12-27:

1. **Selected approach: single-tenant Azure Bot Framework proactive 1:1 messaging (Bot Connector REST API v3).**
   - Token endpoint: `POST https://login.microsoftonline.com/{tenantId}/oauth2/v2.0/token` with `grant_type=client_credentials` and `scope=https://api.botframework.com/.default`.
   - Personal 1:1 thread: `POST {serviceUrl}/v3/conversations` with `isGroup: false` and `channelData.tenant.id = {tenantId}`.
   - Delivery: `POST {serviceUrl}/v3/conversations/{conversationId}/activities` with an Adaptive Card attachment (`application/vnd.microsoft.card.adaptive`, schema `1.5`, single `Action.OpenUrl`).
   - Prerequisite: the target user must have the Teams app installed in their personal scope (or in a team they belong to); otherwise Teams returns HTTP `403` / `BotNotInConversationRoster` or `404` / `ConversationNotFound`.
2. **Why multi-tenant Azure Bot creation is not used.**
   - Microsoft deprecated creating new multi-tenant Azure Bot registrations on **July 31, 2025**. New deployments must use **Single-Tenant** or **User-Assigned Managed Identity**. Cross-tenant distribution requires publishing via Microsoft AppSource or tenant-managed app packages (`.zip`).
3. **Why Microsoft Graph `ChatMessage.Send` is not used.**
   - In Microsoft Graph, `ChatMessage.Send` is a **delegated** permission requiring a signed-in user. Application-only messaging permissions (`Teamwork.Migrate.All`) are restricted to data migration import workflows, not proactive notifications.
4. **Alternative worth considering later: Graph RSC Activity Feed (`TeamsActivity.Send.User`).**
   - Resource-Specific Consent (RSC) permission `TeamsActivity.Send.User` sends an Activity Feed notification rather than a 1:1 chat message card, scoped to users who installed the app without tenant-wide Graph chat scopes. It is not implemented here because #1079 specifies a private 1:1 card notification; revisit only if product prefers Activity Feed pings over direct chat cards.
5. **Operational platform constraints encoded in this adapter.**
   - **Trusted `serviceUrl` allowlist:** Only HTTPS default-port URLs on `smba.trafficmanager.net`, `smba.infra.gcc.teams.microsoft.com`, or `smba.infra.dod.teams.microsoft.com` with no credentials, query, or fragment are accepted.
   - **Adaptive Card size cap:** Microsoft documents ~100 KB total message size (HTTP `413` `MessageSizeTooBig`) and recommends keeping payloads under **80 KB**. `buildTeamsReviewCard` enforces `80 * 1024` bytes.
   - **Throttling (`429`):** Honors `Retry-After` (delta-seconds or HTTP-date, clamped to 1 hour) and surfaces `retryable: true` without blind internal retry loops.
   - **Graph `$select` requirement:** `GET /v1.0/users/{id}` does not return `userType` or `accountEnabled` by default; `lookupUser` explicitly requests `$select=id,userType,userPrincipalName,mail,accountEnabled`.

## Installation, Consent, and Least Permissions

Nothing in this slice provisions an Azure Bot or requests credentials. When a maintainer authorizes live setup:

1. Create a **single-tenant** Microsoft Entra ID app registration (*Accounts in this organizational directory only*) and a matching Azure Bot resource (prefer **User-Assigned Managed Identity** when hosted on Azure; otherwise store client credentials in Secret Manager with rotation).
2. Package and deploy a Teams app manifest (`manifest.json` with `personal` bot scope only — no `team` or `groupChat` scope needed for private review notices).
3. **Least permissions:**
   - **Bot Framework:** Client credentials token scoped strictly to `https://api.botframework.com/.default`. No channel posting, no roster enumeration, no Mail permissions.
   - **Recipient verification:** Preferred path is capturing a verified **Entra OIDC / Teams SSO** binding during personal app installation so Sruja does not need tenant-wide directory reads. When live Graph re-verification is enabled, `User.Read.All` (application permission, admin-consented) is the least permission that returns both `userType` and `accountEnabled` on `GET /v1.0/users/{entraObjectId}`. Never grant `Chat.ReadWrite.All`, `ChatMessage.Send`, `Teamwork.Migrate.All`, or `Mail.Send`.
4. **No broad fallback:** Incoming webhooks, team channels, group chats, and automatic emails are explicitly forbidden for private review notifications.

## Identity Binding Contract

Private Teams notifications require a **trusted, verified binding** from the assigned Sruja account (`srujaUid`) to an Entra ID user in the installation's single tenant:

- Required provenance: `verified: true` and `verificationSource` in `{'oidc-signed-binding', 'teams-sso-verified'}`.
- Primary key: `(srujaUid, tenantId, entraObjectId)` where `entraObjectId` is the immutable Entra `oid` GUID.
- **Never email or display name alone:** `lookupUser` queries by `entraObjectId` only. Matching email or display name with a missing or mismatched `oid` is refused.
- Optional `expectedEmail` is a secondary defense-in-depth assertion only; if supplied and `directoryUser.mail` disagrees, delivery fails closed (`teams-email-mismatch`).
- Refused accounts:
  - Missing, unverified, or revoked binding (`teams-unmapped`, `teams-binding-unverified`, `teams-binding-revoked`).
  - Missing or mismatched tenant (`teams-tenant-mismatch`) — including when the Graph token's verified `tid` differs from the installation tenant.
  - Guests (`userType !== 'Member'`), missing `userType`, or `#EXT#` UPNs (`teams-guest`).
  - Disabled accounts (`accountEnabled !== true`) (`teams-disabled`).
  - Bots (`isBot === true`) (`teams-bot`).

## Security, Ownership, and Retry Invariants

1. **Trusted installer-to-owner binding:** Every installation must record `installedByUid === ownerUid`, an active `installerBinding` with `verified: true`, trusted provenance (`'owner-session-and-entra-oid'` or `'admin-verified-binding'`), matching `tenantId`, and a valid Entra `oid`. Missing or mismatched installer bindings fail closed.
2. **Invalidation on ownership transfer:** Every installation snapshots `ownershipEpoch` and `ownerUid`. If the link's current `ownerUid` or `ownershipEpoch` diverges, delivery fails closed (`ownership-changed`) with no claim and no send.
3. **Final authorization and claim AFTER lookup, BEFORE send:** Recipient lookup is an untrusted network round-trip. `deliverTeamsReviewNotice` calls `claimStore.claim(...)` **after** `lookupUser` and `verifyTeamsRecipient` succeed, and **before** token acquisition, conversation creation, or posting. The claim implementation must atomically re-verify sender authorization, `linkMadeAt`, ownership, active installation generation, live review, kept version, reviewer assignment generation, undecided status, link access, and deduplication state.
4. **Mandatory pre-send guard:** `preSendGuard.verifyStillAuthorized({ claimId, key, senderUid, recipientBinding, serviceUrl })` is **required** in `TeamsDeliveryDeps` and fails closed at runtime if missing, malformed, throwing, or returning anything other than `{ ok: true }`. It runs immediately before `sendPersonalCard` (after token fetch and conversation creation) to re-verify original sender eligibility (from `senderUid` / `key.senderUid`), active installation and generation, current owner and `ownershipEpoch`, recipient binding, exact `assignmentGeneration`, and access. When it refuses or throws before the POST, no message is sent and the pending claim is safely settled as `'failed'` (or `'revoked'` with generation-scoped `lifecycle.markRevoked` when `reason === 'installation-revoked'`). If `claimStore.settle` itself fails during cleanup, `settled: 'failed'` is returned explicitly.
5. **Generation-scoped settlement:** `claimStore.settle(...)` carries `claimId`, `installationId`, `installationGeneration`, `assignmentGeneration`, `linkMadeAt`, `version`, `tenantId`, `senderUid`, and `recipientUid`. Deduplication keys strictly on `(shareId, linkMadeAt, version, tenantId, installationId, installationGeneration, recipientUid, assignmentGeneration)` — never `senderUid`. If a newer installation or assignment superseded the claim in flight, the store returns `{ ok: false, reason: 'stale-claim' }` and the adapter surfaces it without overwriting the newer generation.
6. **No blind retry on uncertain sends:** Network failures, timeouts, HTTP `5xx`, unreadable `2xx` bodies, and `2xx` responses missing an activity `id` are classified as `'uncertain'` (`retryable: false`) and settled to block future retries.
7. **Minimal card content:** The card carries only the version number and the exact validated HTTPS `#s=<id>&v=<n>&m=<linkMadeAt>` link. No diagram data, title, review note, email address, display name, or verdict words (`compliant`, `passes`, `fails`) are included.
8. **Redaction:** Raw provider response bodies are discarded immediately after extracting a bounded safe error code. `redactTeamsDiagnostics` strips tokens, secrets, headers, emails, display names, notes, and `#s=` links from any diagnostic metadata.

## Disconnect and Revocation

- **User/owner disconnect:** Shared wiring must transition the installation record to `state: 'disconnected'` (with `disconnectedAt`), increment `installationGeneration` on any future reinstall, and revoke any cached `conversationId` or personal binding as appropriate.
- **Ownership transfer:** Shared wiring must atomically bump `ownershipEpoch` and mark any prior `TeamsInstallation` inactive/revoked so a former owner's tenant binding cannot keep receiving notifications.
- **Provider revocation (`401` / non-roster `403` / `invalid_client`):** The adapter invokes `lifecycle.markRevoked({ shareId, installationId, installationGeneration, errorCode, at })` tied strictly to the exact installation generation so a late error from an old generation never revokes a newer reinstall.
- **Tenant-side revocation:** Tenant admins can revoke the enterprise app, remove its Teams app installation, or rotate/delete its client secret in Microsoft Entra ID / Teams Admin Center.

## Exact Remaining Shared Wiring

The following shared work is intentionally **outside** this change and required before #1079 can ship:

1. **Prerequisites from other issues/branches:**
   - Merge #1077's exact version link contract (`linkMadeAt` pin on `GET /s/<name>/versions/<n>` and `src/io/shareAddress.ts`).
   - Complete independent review of #1078 and finalize shared review-notification status/claim conventions.
2. **Firestore records, transactions, and rules (`server/src/`):**
   - Persist `TeamsInstallation` (with `installationGeneration`, `installerBinding`, `ownershipEpoch`, and disconnect/revocation state).
   - Persist verified `TeamsAccountBinding` (bound via OIDC/Teams SSO callback; never populated from email strings).
   - Implement Firestore-backed `TeamsNoticeClaimStore` executing the atomic post-lookup transaction (verifying sender authorization, ownership, `linkMadeAt`, version history, review liveness, assignment generation, link access, and deduplication).
   - Implement `TeamsInstallationLifecycle.markRevoked` guarded by exact `installationGeneration`.
   - Implement mandatory `TeamsPreSendGuard` re-verifying original sender eligibility, current installation/owner/epoch, recipient binding, assignment generation, and access immediately before the outbound activity POST.
   - Update ownership-transfer logic to atomically bump `ownershipEpoch` and revoke the prior link's Teams installation.
   - Add Firestore emulator tests covering concurrent senders, ownership transfer during lookup/send, installation rotation, and stale settlement.
3. **Authentication, secrets, and HTTP routes:**
   - Feature flag `TEAMS_NOTIFY` (default `false`), returning 404/503 when disabled or partially configured.
   - Owner-bound OAuth/SSO installation flow with one-time state (matching Sruja's CSRF/state binding guarantees) and verified installer-to-owner Entra `oid` binding.
   - Secret Manager integration (or Azure Managed Identity federation) for bot credentials and Graph token provider.
   - Rate-limiting and origin checks on Teams connect/disconnect/notify endpoints.
4. **Teams app package and Azure provisioning (requires maintainer approval):**
   - Register single-tenant Entra app + Azure Bot + personal-scope `manifest.json` `.zip`.
   - Obtain maintainer approval before creating real credentials, deploying, or enabling `TEAMS_NOTIFY=true`.
5. **UI controls:**
   - Minimal connect/disconnect/bind/notify controls behind a client flag (e.g., `VITE_TEAMS_NOTIFY`), showing exact sent/uncertain/throttled/revoked/not-installed states without adding automatic email or channel fallback.
