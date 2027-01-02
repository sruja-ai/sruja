# Find and fix a retry problem before merging

[Open the checkout review in Sruja](https://app.sruja.ai/?example=checkout-incident&review=1) to try the question in the browser. The example has **Checkout → Orders → Payments** with two retries on each connection. Checkout can make three attempts, and each can trigger three attempts by Orders: **up to nine calls to Payments** for one checkout. This is a worst case allowed by the diagram, not a measurement of production traffic.

## Follow the question in the editor

In **Review**, select **What happens when retries stack on retries?** The drawing highlights **Orders → Payments**. On a phone, reopen **Review panel** if it closes. Before changing anything, open **Show Why this question** and read the reason and suggested check. That explanation shows how retries compound along the path; it does not say the running system made nine calls.

Choose **Open the properties of Orders → Payments**, set **Retries** to **0**, then choose **Back to review**. The stacked-retry question should clear. Checkout still has two retries, so it can reach Payments up to three times. Choose **More → Download**, then reopen the JSON with **Library → Open a file…** and check that the saved retry count is `0`. The original example remains available for comparison.

## Reproduce a failing check and its recovery

From the repository root with dependencies installed, make a corrected copy in a fresh
temporary directory. These commands use a POSIX shell and Node 26 or later.

```sh
work=$(mktemp -d)
cp docs/examples/checkout-retries.json "$work/stacked.json"
node --input-type=module - "$work" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const dir = process.argv[2]
const drawing = JSON.parse(readFileSync(dir + '/stacked.json', 'utf8'))
drawing.edges.find(edge => edge.id === 'e2').props.retries = 0
writeFileSync(dir + '/single.json', JSON.stringify(drawing, null, 2))
JS
```

Treat the corrected copy as the approved base. Propose adding retries back to Orders.

```sh
npm run cli -- diff --gate "$work/single.json" "$work/stacked.json"
```

Expect exit **1** and a new invariant named `core-retry-amplification@e2`.
The first path is always the base. Reversing the files models a pull request that
removes the extra retries from an already affected branch.

```sh
npm run cli -- diff --gate "$work/stacked.json" "$work/single.json"
```

Expect exit **0** and the retry question listed as settled. To test the corrected
proposal against the original approved base, compare `single.json` with itself.
The gate checks for newly introduced violations. A clean gate can coexist with older
issues. Use `npm run cli -- check "$work/single.json"` for the whole drawing.
Exit **2** means the comparison could not run. Check the paths and JSON before retrying.

## See a known problem get worse

Raise the retries on Orders → Payments from 2 to 3 and compare with the original.

```sh
node --input-type=module - "$work" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const dir = process.argv[2]
const drawing = JSON.parse(readFileSync(dir + '/stacked.json', 'utf8'))
drawing.edges.find(edge => edge.id === 'e2').props.retries = 3
writeFileSync(dir + '/worse.json', JSON.stringify(drawing, null, 2))
JS
npm run cli -- diff --gate "$work/stacked.json" "$work/worse.json"
```

Expect `worst-case calls increased from 9 to 12: Checkout → Orders → Payments` and exit **0**.
The problem was already there, and the gate fails only on new or unverified invariants, so read
this line in review. With `--json`, `retryBounds` lists each increase with its `connection`, `path`,
`before` and `after`. When a lost retry count makes the later number unknown, `change` is `unknown`
and `after` is `null`. `unconfirmed` is true when the bound rests on a value nobody confirmed.
Equal, lower and resolved bounds are not listed.

## See what happens when the count is lost

A partial import can drop the retry count instead of setting it to 0. Remove it and compare again.

```sh
node --input-type=module - "$work" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const dir = process.argv[2]
const drawing = JSON.parse(readFileSync(dir + '/stacked.json', 'utf8'))
delete drawing.edges.find(edge => edge.id === 'e2').props.retries
writeFileSync(dir + '/lost.json', JSON.stringify(drawing, null, 2))
JS
npm run cli -- diff --gate "$work/stacked.json" "$work/lost.json"
```

Expect exit **1**, the question listed as unverified and
`unverified invariant: core-retry-amplification@e2:unverified`. Nothing shows that Orders stopped
retrying. Record the real count, including **0**, to settle it. In the editor, **Retries** is empty
on that connection until you enter a number.

## Check the same evidence with an agent

Start the [MCP server](cli.md#mcp-server) with `npm run --silent cli -- mcp --allow "$work"`.
In your MCP client, call `review_open` with `{"path":"stacked.json"}` and look for
`core-retry-amplification` on connection `e2`. Call `review_diff` with
`{"beforePath":"stacked.json","afterPath":"single.json"}`. Its `settled` list
contains the same question that disappeared in the editor.

To run the comparison across all three interfaces without setting up a client, use
`npm test -- cli/src/parity.test.ts -t "checkout retry"`.
