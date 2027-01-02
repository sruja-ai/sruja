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
