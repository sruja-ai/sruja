# Policies

A policy is a JSON file of design checks. The app reads it as data and uses the same rule engine
as other packs. Policy results offer design advice.

Open **More → Check against a policy** to choose a policy. Results and set-aside reasons stay in
the current session.

## Write a policy in the browser

Choose **New policy**, or choose a policy from the diagram, the session or the built-in list
and select **Change a copy**. A built-in copy gets a new ID. For an update, keep the policy
and check IDs and change the version. To keep two policies, give the copy a different ID.

For example, to ask who owns a database, write the question and why it matters. Set
**Applies to** to **Database**. Open **Conditions**, choose **When all conditions are true**,
then choose **Owner**, **Is empty** and **Yes**. This reads the `owner` property, which is
separate from the Owner recorded in About. Without a condition, the question applies to
every matching target. The editor keeps more complex conditions unchanged and labels them.

Under **Turn off advisory questions**, select any pack questions to skip in the review.
**Preview** shows what the checks ask about the open diagram. **Download** saves a JSON
file you can import again. **Use in this session** selects the policy in the sheet.
Only **Add to this diagram’s review** or **Update this diagram** puts it into the diagram,
where it travels with saved and shared copies.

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
  behind it. Active results show the policy name, version, and source.
- Each check has an `id` unique within that policy, a `severity` — `high`, `warn` or `info` —
  and `appliesTo`: block types, `edge`, `node`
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

Importing the same policy content again, from either a file or an address, keeps one entry with
its original source and set-aside reasons. Formatting and object key order do not affect this
comparison. A changed document or version with the same ID replaces the session copy and
keeps set-aside reasons only for unchanged checks. The diagram keeps its version until you update it.
Reloading clears the session's imports and set-aside reasons. Built-in policy IDs are reserved.
Choose the built-in policy in the sheet or give your copy a new ID before importing it.

## Policy results

The sheet counts checks by result.

- **Questions raised** shows the question, affected blocks or connections, why it matters, and
  any suggested action. A question flags missing information if a property it checks is missing
  on any listed block or connection.
- **No question raised** means the check raised no question and the properties it checks were provided.
- **Missing information** means the check raised no question and a checked property is missing.
- **No matching blocks or connections** means the drawing has no target for that check.
- **Disabled checks** are optional checks that are turned off for this drawing and were skipped.
- **Set aside** groups checks you set aside with a reason. The reason applies only to that check
  in that policy. Use **Restore** to return a check to the results.

Missing information is based on properties checked directly on each block or connection. An
absent property, null, or empty text counts as missing. Defaults can affect whether a question is raised.
