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
- A check may carry a `control`, an object that says where the control comes from, whom it belongs
  to and what would answer it. See [Where a check comes from](#where-a-check-comes-from).
- A rule that carries code — an `evaluate` key, as a pack's rule may — is refused, with a word
  about it. A policy is only data.

## Where a check comes from

Two teams can apply two internal policies to one system. A check that carries a `control` can be
traced to the standard it comes from and to the person who owns it:

```json
{
  "id": "ledger-access-named",
  "severity": "warn",
  "appliesTo": ["ledger"],
  "question": "Who can read this ledger?",
  "why": "Access that nobody named is access nobody checks.",
  "control": {
    "source": "Internal access standard, section 4",
    "sourceVersion": "4.2",
    "scope": "Every store that holds customer data",
    "owner": "Security team",
    "evidence": "The access list, and the date it was last read",
    "reviewBy": "2027-02-28"
  }
}
```

- Every field is optional text of at most 500 characters: `source`, `sourceVersion`, `scope`,
  `owner`, `evidence` (what a reviewer should ask to see) and `reviewBy`, a calendar date
  (`YYYY-MM-DD`) by which the control itself should be looked at again. The reason a check asks
  stays in `why`. Fields this app does not know are kept, and the schema version stays 1.
- **In the editor**, each check has a closed **Where this comes from** part with the six fields. A
  field left empty is left out of the file. Other details a control holds are kept as the
  policy wrote them. What is written wrong is shown as it is, with its problem,
  and stays unchanged until it is put right.
- **A file or an address** whose `control` is written wrong is refused, with one line for each
  problem: a field that is not text or is over 500 characters, a `reviewBy` that is not a calendar
  date (`2027-02-30` is not one), or a `control` that is not an object.
- **A diagram that already holds such a policy** keeps it as it is, with its questions. Only the
  fields that can be read are shown.
- **Shown the same way everywhere**: in the review under **Why this question** and in the policy
  sheet, as **Where this comes from**, and in `sruja questions` as text and as JSON and in the MCP
  review, a line or a field for each one the policy wrote. A `reviewBy` that has gone by is said in
  the browser as "Was due for review on …"; the command line gives the date alone.
- `source` is shown as text. It is never made a link, and nothing is fetched from it.
- Nothing blocks, no question is raised or answered, and nothing says a control is met because of
  these details.

## Evidence and decisions

A diagram can keep what a reviewer was shown about a check, and what the reviewer decided. Both are in the
optional `policyRecords` list of [the diagram file](diagram-file.md). The review, the policy sheet, [`sruja questions` and the MCP
review](cli.md#evidence-and-decisions-of-policy-checks) show them. Neither a comparison nor the changes since a review name them. They are design
review guidance: no record changes a question, the exit code of `check` or an invariant.

### Add evidence and record a decision

Each policy question in the review says how its check stands under **Evidence and decisions**. So does the policy sheet, for a check
that is the same in the diagram. Open it for the records, why it stands as it does and what has changed since.

- **Add evidence** asks what the evidence says, for the words, an optional link and date, and your name. For a restricted
  source it asks only whom or where to ask.
- **Record a decision** is a separate form with a reason. An exception also needs the last date it holds.
- **Accept as my evidence** on a proposal of an agent opens a form filled in from it. What you save is evidence under your name. The
  proposal stays, marked as one, until you remove it.
- **Remove** takes one record away, with **Undo** beside the message. To correct a record, add a new one and remove the old one.

Each action is one undo step. Escape closes a form and keeps its words until the page is reloaded. **Cancel** gives them up. The name is the one your last comment
was written under, and nothing checks it. **Other evidence and decisions**, at the end of the review, has the records of checks that
ask nothing now, those whose policy, check or target is gone, and how many do not read. A view-only diagram shows records and offers no action.

The **design notes** list the evidence and the decisions in force, count the decisions that are not, and say that they are guidance and not certification. The file is for your own team: it names people and has the
links of the evidence. A shared copy leaves records out unless you choose **Include evidence and where values came from**, and the change summary for a pull request never has them.

### How it is saved

```json
"policyRecords": [
  {
    "id": "r1", "kind": "evidence",
    "policy": "access-review", "check": "ledger-readers", "target": "ledger",
    "by": "Asha", "at": "2026-12-01",
    "says": "supports", "words": "The access list of November.",
    "link": "https://wiki.example.com/access", "goodUntil": "2027-03-31",
    "about": { "check": "5d3f0a11-164", "type": "0c9b7e52-21", "properties": "7be21f04-31", "connections": "811c9dc5-2" }
  },
  {
    "id": "d1", "kind": "decision",
    "policy": "access-review", "check": "ledger-readers", "target": "ledger",
    "by": "Ravi", "at": "2026-12-02",
    "decision": "exception", "reason": "The old readers go in January.", "until": "2027-01-31",
    "about": { "check": "5d3f0a11-164", "type": "0c9b7e52-21", "properties": "7be21f04-31", "connections": "811c9dc5-2" }
  }
]
```

- **Every record** has an `id` of its own, the `policy`, the `check` and one `target`, who wrote it (`by`) and when (`at`, a date, or
  a time with its zone). Records that share an `id` are not used. Each text has at most 500 characters.
- **Evidence** says `supports`, `contradicts` or `does not apply`, in `words`, with an optional `link` (HTTP or HTTPS, no password in it) and an
  optional date it is `goodUntil`.
- **Restricted evidence** has `"restricted": true` and `ask`, whom or where to ask. It has no `words`, `link` or other field: one that
  carries more does not read.
- **Evidence from an agent** has `"by": { "agent": "review-agent", "revision": "sha256:…" }`, the agent and the revision of the
  file it read. It is a proposal, whatever else it says. An agent gets such a record finished from
  [`review_preview`](cli.md#propose-evidence-as-an-agent), and a person adds it to the file.
- **A decision** is `accepted`, `exception` or `change needed`, by a person, with a `reason`. An exception needs the date it holds
  `until`, and covers only the check and target it names. A decision by an agent does not read.
- **`about`** is a fingerprint in four parts: the whole check, the type of the target, its properties, and its connections with their
  properties. For a check that asks about the block at the other end, that block's type and properties count too. Connections of that block do not, also when the check asks about them. Moving, resizing, recolouring or renaming a block changes none of them, and neither does a new name or version of the policy.

How a check stands for a target is worked out from the records and never saved. The first that applies counts:

| Standing | When |
| --- | --- |
| `decision unclear` | A record that does not read may be a later decision, or the latest is dated after tomorrow. An earlier decision is not used instead. |
| `reopened` | The latest decision is about something that has changed. |
| `exception expired` | The latest decision is an exception whose date has gone by. |
| `exception` | The latest decision is an exception that still holds. It holds through its own date. |
| `decided` | The latest decision is `accepted` or `change needed`. |
| `conflicting` | Current evidence says different things. |
| `restricted` | All current evidence is restricted. |
| `does not apply` | Current evidence says the check does not apply. |
| `evidence given` | There is current evidence. It may contradict. |
| `out of date` | People gave evidence, and none of it is current. |
| `proposed only` | Only agents gave evidence. |
| `no evidence` | There is no evidence. |

The latest decision is the one that no other was surely made after. A date alone does not say in which time zone it was that date, so
a decision with a date and one with a time around that day can be in either order: then the later in the list counts, and one that
does not read makes the decision unclear. Give a time with its zone to avoid that. A record that does not read and does not name its policy,
check and target as text has only its warning, since nobody can tell which decision it is about.

Current evidence was given by a person, is in date, and is about the check and target as they are now. With a decision, the
standing of the evidence is still worked out beside it. A question put aside and a missing value never count as a decision.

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
  any suggested action, and, where the check has one, [where it comes from](#where-a-check-comes-from).
  A question flags missing information if a property it checks is missing
  on any listed block or connection.
- **No question raised** means the check raised no question and the properties it checks were provided.
- **Missing information** means the check raised no question and a checked property is missing.
- **No matching blocks or connections** means the drawing has no target for that check.
- **Disabled checks** are optional checks that are turned off for this drawing and were skipped.
- **Set aside** groups checks you set aside with a reason. The reason applies only to that check
  in that policy. Use **Restore** to return a check to the results.

Missing information is based on properties checked directly on each block or connection. An
absent property, null, or blank text counts as missing. Spaces, tabs and nonbreaking spaces alone
are blank. Zero and false are supplied values. Defaults can affect whether a question is raised.

Rechecking a diagram may bring back an ownership question if the stored name contains only
whitespace. The check leaves the stored value unchanged. A name alone cannot verify ownership.
