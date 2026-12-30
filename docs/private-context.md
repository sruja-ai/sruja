# Choose diagram context for Claude or Codex

Open a local diagram or an encrypted link that Sruja decrypts in the browser. In the editor, choose **More → Advanced tools → Choose context for AI…**. If a whole-diagram browser review is active, stop it first.

1. Choose individual blocks or accepted decisions. Nothing starts selected. To include the arrows between chosen blocks, select at least two blocks and check **Include connections between selected blocks**.
2. Read **Exact preview**. It shows the entire JSON payload. Check the wording for sensitive details. Reduce the selection if the preview exceeds 16,000 characters.
3. Choose **Copy for Claude or Codex** to put this text on your clipboard. Paste it into your chosen conversation. The clipboard and the receiving app may retain copies.
4. Alternatively, if WebMCP is available, choose **Allow one browser agent read**. Ask your browser agent to call `read_selected_context` with no arguments. Any agent with access to the page can use that one read. The first successful call returns the preview as a JSON object and ends access. A browser agent may send what it reads to its own provider.

**Stop access**, closing the dialog, editing the model, changing diagrams, leaving the page or waiting 60 seconds ends an unused grant. Revocation cannot recall copies already delivered.

The preview includes selected block names and types, generated aliases such as `B1`, and selected decision statements. Optional arrows use those aliases and an interaction type. Sruja omits internal IDs, custom labels, properties, notes, evidence, links, decision rationale and the page address. Text with link or key patterns, unsupported punctuation or more than 500 characters is excluded. This filter cannot recognize every secret. The feature makes no request to an AI provider or sharing service.

## Team access

This flow is unavailable when Sruja knows the diagram or an enclosing diagram came from a team link. It checks again before copy and browser access, and ends an active grant when a team origin is recorded. Use your team's authorized access process for team diagrams.

Team provenance lives in browser storage. Downloaded diagrams, reimported files, copies opened elsewhere and files whose origin record was lost may appear local. This browser check cannot enforce team policy on those copies. It also cannot control what someone with access to the screen or clipboard does with that information.
