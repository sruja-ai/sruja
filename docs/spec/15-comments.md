# 15. Comments

Proposed on 13 December 2026, and built on 14 December 2026, with the second of the three ways to
answer a question — the one the proposal recommends — decided and built. What was built is in
[What was built](#what-was-built).

From plan 2, task 3.2: "Comments pinned to a block or a connection, stored in the diagram file and
carried through share links. Owner decides whether review questions can be answered with a comment
instead of put aside."

## What there is now

- [The first specification](04-policies-and-rule-packs.md#review-comments) sets out comments in
  full: on a block, a connection, a question, a step or the whole diagram, with an author, replies,
  open and resolved, a comments panel, and merging comments from several files. None is built.
- A question is put aside with the × on its card, in one step. The file keeps which questions were
  put aside, and nothing of why.
- A note is words beside the blocks. It is joined to nothing.

So a design review leaves no trace, in the file, of why a question was set aside.

## The design: a first step

**A comment is pinned to a block or a connection.** It has text of up to 500 characters, the name of
whoever wrote it, and the time. The name is typed once and remembered by this browser. There are no
accounts, and nothing says an author is who they say.

**In the file**, after `flows`:

```json
"comments": [
  {
    "id": "c1",
    "target": "db1",
    "author": "Asha",
    "at": "2026-12-13T10:15:00Z",
    "text": "Do we need a read replica before launch?"
  }
]
```

- A comment whose block or connection is gone stays, and is listed apart as belonging to nothing.
- A file of several diagrams holds the comments of each with that diagram.
- A share link carries the file, so it carries the comments. The sheet that makes a link says how
  many go with it. A comment carries a name, which is worth knowing before sending.

**In the app.** A block or a connection with a comment has a mark on it. With it selected, the end
of the Properties tab lists its comments, each with its author, its time and its words, and a box to
add one. One undo step for adding, changing or taking one away. Comments are not on show while
presenting.

**Not in the first step**, and each a pull request of its own later: replies, open and resolved, a
list of every comment in the panel, and merging comments from another file.

## The owner decides: how a question is answered

Today a question is open, or put aside, and that is all. Three ways to go:

1. **Leave putting aside as it is, and let a comment be added to a question.** The question goes on
   counting as open. Words on a card do not answer it.
2. **Answer with a comment.** Beside the × on a card, **Answer**. The words are kept as a comment
   pinned to that question, and shown on its card and among the comments of its block. The question
   leaves the count of open ones, and sits under **Answered**, where it opens to show its answer.
   Taking the answer away brings the question back. Putting aside with × stays as it is, for a
   question that is simply not worth asking here.
3. **Ask for a reason whenever a question is put aside.** The × asks for words, kept as a comment
   on the question. This is what the first specification described. It goes against what the README
   says now, that the × puts a question aside in one step.

**The second is recommended.** It keeps one step for putting aside, and gives a place to the reason,
which is what a review wants to keep: "Accepted risk: the vendor guarantees failover." It is in the
file, and goes with a link.

With it, nothing new is kept in the file for an answered question. It is a comment whose target is
the question's key, `core-no-timeout:e1`, which is what the file already uses to say a question was
put aside.

## Pull requests, one change each

1. The file: `comments`, its checks, `npm run schema`, and [the diagram file](../diagram-file.md).
2. Adding, reading, changing and taking away a comment on a block or a connection: the mark, the
   inspector, and undo.
3. The share sheet saying how many comments go with a link.
4. The answer to a question, as decided above.

## Done when

- A comment made in the app is on its block after a reload, in a file that is downloaded and opened
  again, and in a diagram opened from a link.
- A file from before opens unchanged, and a file with comments opens in a version from before, the
  comments kept and not shown.
- The twenty examples and the trap drawing are asked what they were.
- Seen in a browser at 1440 by 900 and at 1920 by 1080, in the three themes.

## What was built

Built on 14 December 2026, the four pull requests and the owner's decision with them:

- **The file.** `comments` after `flows`, described in `src/model/schema.json`: each with its id,
  what it is pinned to, its author, its time and up to 500 words. One whose target is gone stays,
  and is listed apart as belonging to nothing, on the design notes.
- **On a block or a connection.** A mark on the canvas; at the end of its properties, the comments
  it carries and a box to add one, under the name typed once and remembered. One undo step for
  adding, changing or taking one away. Not on show while presenting.
- **The share sheet** says how many comments go with a link.
- **The answer.** Beside × on a card, **Answer**: the words are a comment pinned to the question's
  key, shown on the card under **Answered** and among the comments of what it is about, and the
  question leaves the count of open ones. **Take the answer away** brings it back. × still puts a
  question aside in one step, with a place for why it was put aside, which the design notes carry.
- What the build went past the proposal with, both from the roadmap bets the owner asked for: the
  design notes, a Markdown export of what is still open, what was answered and what was put aside;
  and **Compare designs**, which puts the questions two drawings settle, keep and add side by side.
