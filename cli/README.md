# Sruja CLI

Review architecture changes from the terminal. Sruja reads a diagram, explains
risks such as stacked retries, and can fail a pull request when a change introduces
a new violation. Reviews run locally without a Sruja account.

[Open the editor](https://app.sruja.ai) · [CLI and MCP guide](https://github.com/sruja-ai/sruja/blob/main/docs/cli.md) · [Report an issue](https://github.com/sruja-ai/sruja/issues)

## Try it

Use Node.js 22.18+ on 22.x, 24.2+ on 24.x, or 26+. To see the available commands
without installing globally, run

```sh
npx @sruja/cli --help
```

## Can one checkout trigger nine payment attempts?

Install the CLI in a project or an empty directory. The package includes two
diagrams so you can try a review without cloning the repository.

```sh
npm install --save-dev @sruja/cli
npx sruja diff --gate node_modules/@sruja/cli/examples/checkout-fixed.json node_modules/@sruja/cli/examples/checkout-incident.json
```

**Exit code 1 is expected.** Look for `core-retry-amplification`. Checkout can
try Orders three times, and Orders can try Payments three times per attempt.
If responses keep getting lost, Payments can receive up to nine calls for one order.

Reverse the comparison to review the repair.

```sh
npx sruja diff --gate node_modules/@sruja/cli/examples/checkout-incident.json node_modules/@sruja/cli/examples/checkout-fixed.json
```

Orders now leaves retries to Checkout. The command prints `no invariant was added`
and exits 0. [Walk through the incident in the editor](https://app.sruja.ai/?example=checkout-incident).

## Review your own system

Save a diagram from the editor as `architecture.json`, then run

```sh
npx sruja check architecture.json
npx sruja questions --json architecture.json
```

Use `check` to fail CI on blocking findings. Use `diff --gate` to block only
new violations. Exit code 2 means the input or command needs attention.

## Connect an AI assistant

For a read-only MCP server, configure your client to launch the following
command from your project directory. Grant access only to a folder of diagrams
you want the assistant to read.

```sh
npx sruja mcp --allow ./diagrams
```

[Configure your MCP client](https://github.com/sruja-ai/sruja/blob/main/docs/cli.md) · [MCP security guide](https://github.com/sruja-ai/sruja/blob/main/docs/security/mcp.md)

Licensed under [MIT](https://github.com/sruja-ai/sruja/blob/main/LICENSE-MIT) or [Apache-2.0](https://github.com/sruja-ai/sruja/blob/main/LICENSE-APACHE).
