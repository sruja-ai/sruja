# Private Microsoft Teams Review Notifications (#1079)

> **Status:** Local implementation complete behind default-off feature flags (`TEAMS_NOTIFY=false`, `VITE_TEAMS_NOTIFY` unset).
> No tenant provisioning, live Azure Bot, real credentials, external messages, or deployment exist in this change. `server/src/main.ts` leaves `TEAMS: undefined` until a maintainer provisions credentials and completes independent review.

## Architecture & Module Map

- **Server rules, card, transport, and orchestrator:**
  - [`server/src/teamsReviewCard.ts`](../server/src/teamsReviewCard.ts) — canonical `linkMadeAt` check, exact HTTPS `#s=<id>&v=<n>&m=<linkMadeAt>` link builder, minimal Adaptive Card v1.5 builder (`80 KB` ceiling, neutral copy, no verdict words), diagnostic redaction.
  - [`server/src/teamsReviewRules.ts`](../server/src/teamsReviewRules.ts) — trusted Bot Connector host allowlist, single-tenant installation verification, installer-to-owner and `ownershipEpoch` checks, verified `(srujaUid, tenantId, entraObjectId)` binding, fail-closed recipient checks (refuses email/display-name-only, guests, `#EXT#`, missing `userType`, disabled, bots, tenant mismatch, and optional `expectedEmail` mismatch).
  - [`server/src/teamsReviewTransport.ts`](../server/src/teamsReviewTransport.ts) — injectable `TeamsFetch` transport for single-tenant Entra OAuth2 token acquisition (`https://api.botframework.com/.default`), Graph `$select=id,userType,userPrincipalName,mail,accountEnabled` lookup by immutable `entraObjectId`, Bot Connector v3 `isGroup: false` personal conversations and card delivery, `redirect: 'manual'`, timeouts, `Retry-After` parsing, safe error-code extraction, and uncertain-send classification.
  - [`server/src/teamsReviewDelivery.ts`](../server/src/teamsReviewDelivery.ts) — fail-closed orchestrator with mandatory `preSendGuard` checked before lookup/claim and immediately before `sendPersonalCard`, generation-scoped settlement (`stale-claim` surfaced), generation-scoped revocation, no blind retry on uncertain sends, no channel fallback, and no automatic email.
- **Shared persistence, routes, and flags:**
  - [`server/src/teamsReviewAuth.ts`](../server/src/teamsReviewAuth.ts) — PKCE/nonce state codecs (`connect` and `bind`), request parsers, `StoredTeamsBinding`, `TeamsNoticeRecord`, `teamsNoticeHistoryKey` (omits `senderUid`), `TeamsServiceProvider` contract.
  - [`server/src/teamsReviewClaims.ts`](../server/src/teamsReviewClaims.ts) — Firestore-transactional `claimStore`, mandatory `preSendGuard` (re-verifies original `senderUid`, owner/`ownershipEpoch`, active installation generation, recipient binding, exact `assignmentGeneration`, access, and matching `serviceUrl`), and generation-scoped `lifecycle.markRevoked`.
  - [`server/src/teamsReviewRecords.ts`](../server/src/teamsReviewRecords.ts) — Firestore persistence for `teams`, `teamsPending`, `teamsInstallSeq`, `shares/{id}/teamsBindings/{uid}`, `shares/{id}/teamsBindPending/{uid}`, and disconnect cleanup.
  - [`server/src/routes/teams.ts`](../server/src/routes/teams.ts) — `GET /teams/callback` (unauthenticated fragment handoff, rate-limited, never exchanges codes on GET) and `GET`/`POST`/`DELETE /s/{id}/teams` (`connect`, `finish`, `bind-start`, `bind-finish`, `unbind`, `notify`, disconnect).
  - Shared wiring in `server/src/records.ts`, `server/src/shareDocs.ts`, `server/src/shareRecords.ts` (preserves Teams fields across publish), `server/src/changeShareAccess.ts` (atomically deletes `teams`/`teamsPending` and increments `ownershipEpoch` on ownership transfer; clears binding subcollections on delete/transfer), `server/src/reviewDocs.ts` (exposes separate `teamsNotified` to publishers), `server/src/service.ts`, and `server/src/main.ts`.
  - Slack (`slack`, `slackPending`, `notified`, `notifiedByWorkspace`, `VITE_SLACK_NOTIFY`) and manual copy/share handoff remain completely independent.
- **Client UI (default-off behind `VITE_TEAMS_NOTIFY=1`, lazy-loaded to preserve startup bundle budget):**
  - [`src/io/teamsFinishAddress.ts`](../src/io/teamsFinishAddress.ts) and [`src/io/linkTeams.ts`](../src/io/linkTeams.ts) — fragment parser and typed API client restricting authorize URLs to `https://login.microsoftonline.com`.
  - [`src/panels/versionReviewTeams.ts`](../src/panels/versionReviewTeams.ts), [`src/panels/version-review-teams.css`](../src/panels/version-review-teams.css), [`src/panels/VersionReviewTeams.tsx`](../src/panels/VersionReviewTeams.tsx), and [`src/panels/TeamsFinishNotice.tsx`](../src/panels/TeamsFinishNotice.tsx) — explicit owner connect/reconnect/disconnect, reader self-binding/unbinding, single-recipient notify, uncertain/refusal feedback, and token-based styling.
  - Guarded hooks in `src/io/startup.ts`, `src/App.tsx`, and `src/panels/VersionReviewHandoff.tsx`.

## Verified Microsoft Platform Approach

Verified against official Microsoft Learn documentation on 2026-12-27:

1. **Selected approach: single-tenant Azure Bot Framework proactive 1:1 messaging (Bot Connector REST API v3).**
   - Token endpoint: `POST https://login.microsoftonline.com/{tenantId}/oauth2/v2.0/token` (`grant_type=client_credentials`, `scope=https://api.botframework.com/.default`).
   - Personal 1:1 conversation: `POST {serviceUrl}/v3/conversations` (`isGroup: false`, `channelData.tenant.id = {tenantId}`).
   - Activity POST: `POST {serviceUrl}/v3/conversations/{conversationId}/activities` with Adaptive Card v1.5 (`application/vnd.microsoft.card.adaptive`, single `Action.OpenUrl`, capped at `80 * 1024` bytes beneath the ~100 KB / `413 MessageSizeTooBig` limit).
   - Prerequisite: the target user must have the Sruja Teams app installed in personal scope (or in a team they belong to); otherwise Teams returns `403 BotNotInConversationRoster` or `404 ConversationNotFound`.
2. **Multi-tenant bot creation is deprecated:** Microsoft deprecated new multi-tenant Azure Bot registrations on **July 31, 2025**. Use **Single-Tenant** or **User-Assigned Managed Identity**. Cross-tenant distribution requires AppSource or tenant-managed app packages (`.zip`).
3. **Graph `ChatMessage.Send` is not used:** `ChatMessage.Send` is delegated-only (requires signed-in user). `Teamwork.Migrate.All` is restricted to data migration import workflows.
4. **Alternative for future consideration:** Graph RSC `TeamsActivity.Send.User` delivers Activity Feed pings rather than private 1:1 chat cards.
5. **Graph `$select` requirement:** `GET /v1.0/users/{id}` omits `userType` and `accountEnabled` by default; `lookupUser` explicitly requests `$select=id,userType,userPrincipalName,mail,accountEnabled`.

## Personal-Scope Teams App Manifest Template

Do **not** deploy until a maintainer approves real tenant setup and credentials. Replace placeholders with the provisioned Entra app ID and HTTPS Sruja origin:

```json
{
  "$schema": "https://developer.microsoft.com/en-us/json-schemas/teams/v1.17/MicrosoftTeams.schema.json",
  "manifestVersion": "1.17",
  "version": "1.0.0",
  "id": "<BOT_APP_CLIENT_ID>",
  "developer": {
    "name": "Sruja",
    "websiteUrl": "https://sruja.ai",
    "privacyUrl": "https://sruja.ai/privacy",
    "termsOfUseUrl": "https://sruja.ai/terms"
  },
  "name": { "short": "Sruja Review", "full": "Sruja Architecture Review Notifications" },
  "description": {
    "short": "Private version-review notifications from Sruja.",
    "full": "Delivers private 1:1 Adaptive Cards with a link to an assigned Sruja version review. No channel posts, no diagram bodies, and no automatic email."
  },
  "icons": { "outline": "outline.png", "color": "color.png" },
  "accentColor": "#2563EB",
  "bots": [
    {
      "botId": "<BOT_APP_CLIENT_ID>",
      "scopes": ["personal"],
      "supportsFiles": false,
      "isNotificationOnly": true
    }
  ],
  "permissions": [],
  "validDomains": ["app.sruja.ai"]
}
```

## Least Permissions, Consent, Disconnect, and Revocation

- **Bot Framework:** Client credentials token scoped strictly to `https://api.botframework.com/.default` (prefer **User-Assigned Managed Identity** on Azure; otherwise store secrets in Secret Manager).
- **Entra OIDC / PKCE binding:** `connect` and `bind` flows use `response_type=code`, PKCE (`S256`), and server-stored `nonce`. Redirect URI: `{TEAMS_CALLBACK_ORIGIN}/teams/callback`.
- **Recipient directory check:** Requires `User.Read.All` (application permission, admin-consented) only when live Graph re-verification is enabled, to verify `userType === 'Member'`, `accountEnabled === true`, and non-`#EXT#` UPN. Never grant `Chat.ReadWrite.All`, `ChatMessage.Send`, `Teamwork.Migrate.All`, or `Mail.Send`.
- **Disconnect:** `DELETE /s/{id}/teams` (owner only) atomically deletes `teams` and `teamsPending`, preserves `teamsInstallSeq` (so reinstalls strictly advance `installationGeneration`), and deletes `teamsBindings` and `teamsBindPending`.
- **Ownership transfer:** `changeShareAccess.ts` atomically deletes `teams`/`teamsPending` and increments `ownershipEpoch`, invalidating any prior installation immediately, and clears `teamsBindings`/`teamsBindPending`.
- **Provider revocation.** A 401 or explicit credential denial such as `invalid_client` revokes only the matching installation generation. Other 403 responses while opening a personal conversation or sending a card affect only that recipient.
- **Reviewer selection.** At connect or bind, Sruja stores the verified session address with the account ID and verified Entra identity. Only a unique active binding for the assigned address can receive a card. Access and account IDs are checked again before delivery.
- **Interrupted delivery.** Errors before the card POST allow a manual retry. A lost POST response or an attempt still pending after five minutes is treated as uncertain and cannot be retried automatically.
- **Tenant-side revocation:** Admins can revoke the enterprise app, remove the Teams app installation, or rotate/delete credentials in Microsoft Entra ID / Teams Admin Center.

## Environment Flags (Default Off)

| Variable | Side | Default | Purpose |
| --- | --- | --- | --- |
| `TEAMS_NOTIFY` | Server | `false` | Enables `/teams/callback` and `/s/<name>/teams`. Returns `404` when `false`. |
| `TEAMS_CALLBACK_ORIGIN` | Server | `""` | Clean HTTPS origin for `/teams/callback`. Without it, connect/bind return `503 setup`. |
| `VITE_TEAMS_NOTIFY` | Client | unset | Renders `VersionReviewTeams` and enables lazy `#teams-finish=1` / `#teams-bind-finish=1` handling when `'1'`. |

## Security & Operational Limitations Before Enabling Live

1. **Concrete `TeamsServiceProvider` not yet wired in `server/src/main.ts`:** `TEAMS` is intentionally `undefined` pending maintainer approval for Entra app registration, Azure Bot creation, Secret Manager / Managed Identity credentials, and concrete `TeamsAuthProvider` ID-token signature validation against tenant JWKS.
2. Apply and verify both Firestore TTL policies in `server/infra/setup.sh` before enabling. Publishing renews current bindings with the link. Pending binds expire within ten minutes and never renew. Firestore deletion is asynchronous.
3. **AppSource / multi-tenant distribution:** Because new multi-tenant Azure Bot registrations were deprecated July 31, 2025, supporting arbitrary external customer tenants requires either per-tenant app registrations or an AppSource-published Teams app package backed by single-tenant/managed-identity infrastructure.
4. **Independent review required:** All authorization, ownership transfer, Firestore transaction, callback, and popup changes require independent review before merging or enabling live flags.
5. Before enabling, drain revisions older than the Teams storage changes. Once any installation exists, disable both flags for rollback and keep a Teams-aware server. Older revisions can drop installation state on publish or leave stale grants valid after ownership changes.

## Tests

- Unit tests: `server/src/teamsReviewRules.test.ts`, `server/src/teamsReviewTransport.test.ts`, `server/src/teamsReviewDelivery.test.ts`, `src/io/linkTeams.test.ts`, `src/panels/VersionReviewTeams.test.tsx`.
- Firestore emulator integration test: `server/src/routes/teamsFirestore.test.ts` (connect, self-bind, 5 concurrent senders, uncertain dedup, publish preservation, disconnect + reinstall generation bump, mid-flight revocation during conversation creation, ownership transfer invalidation, cleanup on delete).
- Playwright Chromium browser test (desktop `1440×900` + phone `390×844`): `VITE_VERSION_REVIEW=1 VITE_TEAMS_NOTIFY=1 node scripts/smoke-teams-notify.mjs`.
