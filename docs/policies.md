# Policies

A policy is a rule pack that is only data: a JSON file of design questions, checked against a
drawing with the same rule engine every pack uses. Anyone can write and share one. Nothing in a
policy runs as code — the file is read as text, and its checks are read as data — and what a policy
says about a drawing is advice: what it covers and what it does not, never a grade, and never a
word about a design being compliant, passing or failing. That wording is held to by a test
(`src/wording.test.ts`), and it holds the policy files too.

Policies are checked under **More → Check against a policy**. Nothing of what is said there is kept
in the drawing: leaving a policy out takes its findings with it, and the diagram is never touched.

## The format

A policy is one JSON document, read against schema version 1. A version this app does not know is
refused with a word about it, so a newer policy never half-loads.

```json
{
  "schemaVersion": 1,
  "id": "dpdp-basics",
  "name": "DPDP basics",
  "version": "0.1.0",
  "maintainer": "sruja",
  "description": "Design questions about personal data.",
  "rules": [
    {
      "id": "dpdp-no-retention-period",
      "severity": "warn",
      "appliesTo": ["database", "fileStore", "cache"],
      "when": { "prop": "retentionDays", "isEmpty": true },
      "question": "When is this data deleted, and who decides?",
      "why": "Data kept without a limit grows in value and in exposure.",
      "suggestion": "Set a retention period on this store."
    }
  ]
}
```

- `id`, `name`, `version`, `maintainer` and `description` say what the policy is and who stands
  behind it. The sheet shows all five, with how many checks it holds.
- Each check has an `id` (begin it with the policy's own id, so it can never name two different
  checks), a `severity` — `high`, `warn` or `info` — and `appliesTo`: block types, `edge`, `node`
  or a tag written `#stores-data`.
- `when` is optional, and is a condition written as data: `prop` with a comparison such as `eq`,
  `ne`, `isEmpty`, `isSet`, `gt`, `in`, or several combined with `all`, `any` and `not`. A check
  without `when` asks about every block or connection it applies to.
- `question` and `why` are required; `suggestion` is optional. All three are read as words, and
  shown in the sheet beside what they are about, in the names of the drawing.
- A rule that carries code — an `evaluate` key, as a pack's rule may — is refused, with a word
  about it. A policy is only data.

## Where policies come from

- **Standard policies** are JSON files under `src/packs/policies/`, listed in the index there, and
  accepted into the repository by pull request. They are read when the sheet opens, the same way an
  imported file would be read; one that does not read clean is not offered, and says why.
- **A file import** reads a policy from this computer. It stays in the browser: nothing is sent
  anywhere, and nothing is kept past this visit.
- **An address** is fetched from where it was published, read as text, and held the same way. A
  policy read from an address is not checked by anyone here, so the sheet says to treat it as
  advice, not law.

## What is said about a drawing

For each chosen policy, the sheet says how many of its checks the drawing addresses as it stands,
and lists each check with something to answer: the question, why it matters, the suggested fix, and
what the check is about, in the names of the drawing. A check that does not apply here can be put
to one side, with a written reason, and brought back. Coverage is counted as advice about a
drawing, in the words of the sheet: never a score out of a total, a badge, or a verdict.
