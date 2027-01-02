#!/bin/sh
# Exercise the final production image without cloud credentials or network access.
set -eu
id=$(docker run -d --network none --memory 256m \
  -e BUCKET=demo-local -e ALLOWED_ORIGINS=http://localhost:5173 \
  -e GCLOUD_PROJECT=demo-sruja -e FIRESTORE_EMULATOR_HOST=127.0.0.1:1 "${1:?image required}")
trap 'docker logs "$id"; docker rm -f "$id" >/dev/null' EXIT
# Keep the probe outside the service's memory budget, sharing only its loopback.
docker run --rm --network "container:$id" --entrypoint bun "$1" --no-install -e '
  if (process.getuid() === 0) throw Error("Container runs as root")
  const url = "http://127.0.0.1:8080"
  const deadline = Date.now() + 120_000
  while (true) {
    const res = await fetch(url + "/health", { signal: AbortSignal.timeout(2000) }).catch(() => null)
    if (res?.ok && (await res.text()) === "ok") break
    if (Date.now() >= deadline) throw Error("Service did not become healthy")
    await Bun.sleep(500)
  }
  const config = await fetch(url + "/config", { signal: AbortSignal.timeout(5000) })
  if (!config.ok || !(await config.json()).maxBytes) throw Error("Missing service config")
'
docker stop --timeout 10 "$id" >/dev/null
test "$(docker inspect -f '{{.State.ExitCode}}' "$id")" = 0
# The Bun parent must be able to launch the heap-limited Node child, load the
# native rasteriser and render the requested picture without the bare fallback.
docker run --rm --network none --memory 256m --entrypoint bun "$1" --no-install -e '
  import { cardDrawer } from "./src/card/drawer.ts"
  const card = await cardDrawer().draw({ stock: true })
  if (card.drawn !== "stock") throw Error("Card worker failed to render")
'
# The opt-in Slack preview is drawn where a card is: the Bun parent starts the Node child, which loads the
# bundled exporter, the light theme beside the service, and the font and rasteriser among the service's own
# dependencies.
docker run --rm --network none --memory 256m --entrypoint bun "$1" --no-install -e '
  import { cardDrawer } from "./src/card/drawer.ts"
  const model = {
    version: 1,
    nodes: [{ id: "api", type: "service", name: "API <&>" }, { id: "db", type: "database", name: "Store" }],
    layout: { api: { x: -300, y: 0, w: 200, h: 70 }, db: { x: 30, y: 0, w: 200, h: 70 } },
    edges: [{ from: "api", to: "db", label: "Reads" }],
  }
  const drawn = await cardDrawer().preview(JSON.stringify(model))
  const png = drawn?.png
  if (!png || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw Error("Slack preview did not render")
  if (png.readUInt32BE(16) > 1440 || png.readUInt32BE(20) > 1080) throw Error("Slack preview is too large for its block")
  const gif = (await cardDrawer().preview(JSON.stringify(model), { animated: true }))?.png
  if (!gif || gif.subarray(0, 6).toString("ascii") !== "GIF89a") throw Error("Animated Slack preview did not render")
  if (gif.readUInt16LE(6) !== 480) throw Error("Animated Slack preview is not its 480-pixel frame")
'
