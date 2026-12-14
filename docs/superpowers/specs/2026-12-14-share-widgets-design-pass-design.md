# Share widgets — sign-in and team surfaces, design pass

## Intent and why

The sign-in and team-management surfaces (My Links inside the Share sheet) render with **no styles at
all**: `.share__mine`, `.share__list`, `.text-button`, `.share__modes`, `.share__team` have no rules in
any sheet, so they draw as raw browser defaults — bare text buttons, bulleted lists, no spacing. The
pass gives them the professional look the rest of the dialog already has, without changing any behaviour.

## Goals, non-goals, anti-goals

- Goal: the sign-in area reads as the standard Google sign-in button (white, four-colour G, "Sign in
  with Google"); the signed-in state reads as an account row (email, Workspace badge, separated
  Sign out); links read as aligned rows (title, mode badge, expiry, Stop); the team section reads as a
  grouped form.
- Non-goal: no behaviour change — same endpoints, same strings the tests pin, no new confirm steps.
- Anti-goal: raw browser defaults anywhere in the Share sheet; brand-inconsistent Google button.

## Constraints

- `system.test.ts` reads every sheet as text: colours and lengths only from tokens (`--accent`,
  `--panel-quiet`, `--line`, `--space-*`, `--radius-*`, `--text-*`, `--weight-*`…). Exceptions get a
  reason in the test's `BY_HAND` list — the white Google button and its dark text take that road,
  following the `.switch__knob` precedent, because Google's brand keeps the button white in every theme.
- `MyLinks.test.tsx` pins exact strings: "Sign in with Google", "Sign in to see the links",
  the email, "Workspace …", "we can read those", "Sign out" — the restructure keeps every one.
- Icon sizes in TSX must be 12/14/16/18; SVG fills are not checked.

## Approaches

- **A. Style pass on the existing structure (picked).** Keep the DOM's meaning and every string;
  add the missing styles; brand the sign-in button; structure the account row and link rows.
- B. Full redesign of the Share sheet — rejected: the layout is sound once styled; the risk and
  review cost buy nothing the ask needs.

## The design

- `panels.css` gains: `.text-button`, `.share__mine`, `.share__account`, `.share__badge` (team and
  anyone variants), `.share__list`, `.share__google`, and layout for `.share__modes` / `.share__team`
  — every length and colour from tokens, except the two `BY_HAND` brand entries above.
- `MyLinks.tsx`: the signed-out block becomes hint + Google button (`share__google`, inline four-colour
  G, `data-testid="sign-in"` kept); the signed-in block becomes an account row (name, Workspace badge,
  Sign out); the list becomes rows with a mode badge and expiry. Same test ids and strings.
- `ShareDialog.tsx` needs nothing — its classes now resolve to the new rules.

## Left to the builder

- The exact G path data (Google's published sign-in branding); badge colour choices from the tokens.
