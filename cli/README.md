# Sruja CLI

Review a software architecture diagram from your terminal. Run the same checks as
the [Sruja editor](https://app.sruja.ai/) locally or on a pull request.

## Review your first diagram

[Open Sruja](https://app.sruja.ai/), draw a request between two services, and
save the diagram as `architecture.json`. In the folder where you saved it, run

```sh
npx @sruja/cli check architecture.json
```

Read the questions next to each connection. A warning invites discussion.
A blocking finding makes the command exit with code 1.

Use Node.js 22.18+ on 22.x, 24.2+ on 24.x, or 26+. Run `npx @sruja/cli --help` for all commands.

## Check what changed

Save a revised diagram as `draft.json`. To block only new violations in CI, run

```sh
npx @sruja/cli diff --gate architecture.json draft.json
```

<details>
<summary>Try the comparison with the bundled examples</summary>

In this sample, two services retry the same request when a reply goes missing.
Compare the working design with the proposed change.

```sh
npm install --save-dev @sruja/cli
npx sruja diff --gate node_modules/@sruja/cli/examples/checkout-fixed.json node_modules/@sruja/cli/examples/checkout-incident.json
```

Expect exit code 1 and `core-retry-amplification`. Swap the filenames to check the
repair. [See why the calls multiply](https://sruja.ai/examples/checkout-retries/).

</details>

[CLI guide and exit codes](https://github.com/sruja-ai/sruja/blob/main/docs/cli.md#exit-codes) · [Connect an AI assistant](https://github.com/sruja-ai/sruja/blob/main/docs/cli.md#mcp-server) · [Report an issue](https://github.com/sruja-ai/sruja/issues)

Licensed under [MIT](https://github.com/sruja-ai/sruja/blob/main/LICENSE-MIT) or [Apache-2.0](https://github.com/sruja-ai/sruja/blob/main/LICENSE-APACHE).
