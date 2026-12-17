# Public diagrams

**Decision pending, 16 December 2026.** This proposal is independent of the
[Library and sharing redesign](2026-12-15-clean-ui-ux-design.md). That work can ship with
the two current sharing options.

## Which reader are we serving?

A team wants one stable address that shows the latest version it deliberately publishes.
Where should a reader see that version?

| Option | Reader experience | Cost to consider |
| --- | --- | --- |
| Public Sruja page | Open a read-only diagram without signing in, zoom and explore it. | Define which diagram details readers can inspect or copy. |
| Embedded picture | Read the diagram inside a README or Confluence page. | Render an accessible image and explain cache delays after updates or removal. |
| Both | Use one published version for the page and picture. | Keep both views consistent through updates, expiry and revocation. |

Start with a page if readers need to explore a system. Prioritize a picture if the main task
is keeping existing documentation current. Confirm the use case before choosing a format.

## Boundaries for either format

- Require the owner to sign in and explicitly choose public visibility. Preview exactly what
  will be exposed, including linked diagrams, notes and metadata. Explain that the service can
  read the published material and anyone can view it. Never convert an existing link implicitly.
- Publish a snapshot. Unsaved work and subsequent edits stay private until the next publish.
  Keep the same address and reject conflicting updates. Only the owner may update or stop it.
- Keep encrypted copies and Workspace links isolated. Test anonymous access to each audience,
  including direct requests for older versions and linked diagrams.
- Stop serving the material on revocation or expiry. Explain that downloaded copies and external
  caches can persist. Test the result at both the original address and any image address.

## Decisions before implementation

Choose the format, the fields included, whether readers may copy or watch, and whether old
versions remain public. Set an expiry and renewal policy, a per-owner storage limit and a way
to report abuse. Request rate limits alone do not bound stored diagrams.

If a page is chosen, evaluate a separate public mode in the versioned share service. If a
picture is chosen, specify rendering, alternative text and cache invalidation. Review the
access rules and tests for the chosen format before exposing a new audience in Share.
