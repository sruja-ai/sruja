# Sruja Marketplace submission for Google Chat

This is a submission draft. Use the [deployment and rollback guide](sharing-deploy.md#google-chat-review-pilot) for the connector and the [public guide](../public/google-chat.html) for user instructions. Keep production changes, public submission and expansion beyond the pilot on hold until authorized.

## Store listing

| Field | Value |
| --- | --- |
| Application name | Sruja |
| Language | English |
| Category | Communication |
| Pricing | Free of charge |
| Developer website | https://sruja.ai/ |
| Support email | support@sruja.ai |
| Support | https://app.sruja.ai/google-chat.html |
| Setup | https://app.sruja.ai/google-chat.html#setup |
| Admin config | https://app.sruja.ai/google-chat.html#admin |
| Privacy policy | https://sruja.ai/privacy.html |
| Terms of service | https://sruja.ai/terms.html |

### Short description

Send a private Google Chat card for a Sruja architecture review. Open the exact diagram version, comment, approve or request changes.

### Detailed description

Sruja is a free architecture diagram editor. When a teammate publishes a design, you can ask for a review of that version and send a private card in Google Chat. Even if the team publishes another version, the card points to the one you were asked to review.

Both people need a work Google account in the same Google Workspace domain, with team reviews and Chat delivery enabled in Sruja. Sign in to Sruja with that account. Install Sruja in Google Chat and open a direct message. Your administrator may need to allow or install the app. Send /help for setup instructions.

To send a card, open Version review as the owner or a publisher of a Sruja team link. Save a request for a teammate with access, choose Google Chat and select Notify in Google Chat. The card includes a version number and link. It leaves out the drawing, title and review notes.

To respond, choose Open version and inspect the diagram in Sruja. You can decide there or select Enable Google Chat actions for that version for up to 24 hours. Return to the card to Comment, Approve or Request changes. Add a message for comments and change requests. A decision closes the card to further responses.

Google processes your interactions with the app. Sruja records your response with your email address for everyone who can open the team link. Sending a card does not grant access. Send stop in the direct message to pause new cards or start to resume. Sruja retains your latest choice, Google user ID and timestamp until you request deletion. To revoke an existing card's permission, choose Disable Google Chat actions in Sruja.

## Before submitting

- Confirm the name matches the Chat app, manifest and OAuth consent screen. Verify the developer identity, monitored email, website ownership, trader status and supported regions with the maintainer. Confirm availability of the selected category in the console.
- Confirm public distribution is intended **before saving visibility**. Google treats that choice as permanent. Check user and administrator installation, Chat availability, direct messages only and the production endpoint. Register the slash command `/help` with ID `1` and description “Learn how to review a version and manage notifications” The welcome message must arrive automatically and differ from Help. Test ordinary messages too. Use plain text `stop` and `start` in direct messages.
- Verify the actual runtime can use the [Chat app scope](https://developers.google.com/workspace/chat/authenticate-authorize-chat-app) `https://www.googleapis.com/auth/chat.bot` to find its existing direct conversation and post a card. It acts as the app. Keep separate the user's Google sign-in to Sruja and the reviewer’s consent for one version. Check the OAuth audience, production status, scope consistency and any required verification in the publishing project. Do not add user message history, directory or Drive permissions for card delivery.
- After authorized deployment, open each listed URL signed out. Check the guide, setup and admin anchors, the Google Chat section of the privacy policy and the terms. Check the support mailbox can receive mail. Verify that the app can be found and opened from Chat in the intended test audience.
- Run `node scripts/google-chat-marketplace.mjs` for local assets under `local-assets/google-chat-marketplace`. Check the color icons on transparent backgrounds (32 and 128 px, plus 48 and 96 px for a web app) and 220 × 140 px banner. Include a **real Google Chat screenshot** showing the integration with synthetic test data. Editor views can accompany it. Use 1–10 sharp, full-bleed images with square corners at 1280 × 800 px. Exclude personal accounts and live links. A simulated card or editor-only capture cannot establish that Chat works.
- Give Google's reviewers access to an isolated, functioning test setup through the private submission process. Provide dedicated test accounts and a reset path for the steps below. Do not commit credentials or expose test accounts in the listing. Verify the review team can use the configured domain before submitting. Measure response time including cold starts. Resolve any interaction taking over two seconds without delay feedback.
- Recheck Google's [store listing fields](https://developers.google.com/workspace/marketplace/create-listing) and [review requirements](https://developers.google.com/workspace/marketplace/about-app-review). Confirm the app is ready for public use and all required checks and authorizations are in place before submission. Marketplace approval, Chat app status and enabling delivery on the Sruja service are separate steps.

## Instructions for Google’s review team

Use separate browser profiles for the supplied owner and reviewer accounts in the same test Workspace. Use only synthetic diagrams. For help, contact support@sruja.ai.

1. Sign in to [Sruja](https://app.sruja.ai/) with Google in both profiles. In the reviewer profile, find Sruja in Google Chat, install it if needed and open its direct conversation. Check for a welcome message. Send `/help` and check for separate instructions. Send an ordinary message and check that the app responds.
2. As owner, draw a sample system and choose **Share → My team**. Limit access to named people, add the reviewer's work account and publish. Open **Version review**, ask that reviewer for a review and save. Check that this alone sends no card. Choose **Google Chat** under **Send private review cards via**, then **Notify in Google Chat**. Check the sent status and the reviewer’s direct message.
3. As reviewer, try **Approve** before enabling actions. Verify the review stays pending. As owner, publish another version. Choose **Open version** on the original card. Check that the review panel opens automatically for the original version and that actions are still disabled. Select **Open version** in the panel and verify the drawing appears without creating another copy. Return through **More → Version review** and locate the original version. Enable Google Chat actions in that review, disable them and verify another attempt from Chat leaves it pending.
4. Enable actions again. Submit a **Comment** with sample text. Check the confirmation and the comment in Sruja. Verify that a blank **Request changes** prompts for a message. Submit with a reason, check the saved decision and verify that **Approve** on that card cannot add a second decision.
5. Send `stop`. Request a review of a fresh version and try notifying the reviewer. Verify no new card arrives. Send `start`, then use another fresh version to verify delivery resumes. Open it, enable actions and **Approve**. Confirm the approval in Sruja for that version only.
6. Repeat with another pending version. Enable actions and have the owner remove the reviewer's link access. Check that the original card cannot save a comment or decision and the link no longer opens for the reviewer. To repeat the walkthrough, create a new synthetic team link and request a fresh review.
