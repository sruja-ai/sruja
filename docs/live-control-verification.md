# Live editing handoff verification (#1194)

Run from the repository root with the app and server dependencies installed, Playwright Chromium and WebKit installed, and a local Firestore emulator. The browser walk refuses non-loopback emulator addresses. Use a fresh port if 30973 is taken.

Start the emulator in one terminal (adjust the jar version to the one installed by Firebase Tools).

```sh
java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.22.0.jar --host 127.0.0.1 --port 30973
```

In another terminal run these checks.

```sh
export FIRESTORE_EMULATOR_HOST=127.0.0.1:30973
npm --prefix server test
npx vitest run src/live
node scripts/smoke-live-view.mjs
node scripts/smoke-live-control.mjs
```

The new walk starts two service instances with separate Firestore clients, a shared default links database and a separate live-sessions database in a unique emulator project. WebSocket connections alternate between instances. Sign-in and the team link are synthetic. Each engine uses isolated browser contexts for the owner and two readers, plus another connection as the first reader. The owner and second reader use 1440 × 900. The first reader uses a 390 × 844 touch viewport.

- The owner chooses the guest number shown on the request. The server keys the decision by the pending request ID. The walk checks competing requests, a second tab, privacy, decline, grant, release and reclaim.
- The controller adds, renames, moves, connects and removes blocks. A second writer cannot edit with the inspector, keyboard, paste or drag. A viewer can zoom independently.
- A duplicate must get one acknowledgement and one stale refusal, with one increment in the stored sequence and frame count. A held edit arriving after reclaim must get a control refusal with both counters unchanged. Disconnecting a controller returns control to the owner. Rejoining gives read access only. Removing access closes the controller. An old join cannot enter a restarted session.
- The walk compares full in-memory and persisted models, including private external links, and copy counts before and after handoffs. The owner cannot end while a guest has control. It ends by closing the owner page. The adjacent server tests cover competing grants, expiry, instance shutdown, link replacement and take/write races.
- The editor uses a temporary model after handoff. Keeping changes requires the original owner model to still be current. The walk calls the publishing client as the controller and verifies the service refuses it. Keeping edits leaves version 1 unchanged. An explicit owner publish produces version 2 with both edits and no private link.

## Release decision

Keep LIVE_CONTROL disabled. These local tests use synthetic identities and simulated socket loss. They do not establish production latency, cost or real sign-in behavior. Before activation, obtain independent access and saved-data review, then verify with actual separate accounts in staging. Check controller revocation across instances, an offline device, a suspended mobile browser, a near-limit diagram, retaining and undoing edits, and explicit owner publishing with the reader denied. Deploy the compatible editor before enabling the service flag. End active delegated sessions before rolling back.

## Local result on 1 January 2027

Both walks completed in Chromium and WebKit. The emulator suite ran 1,110 tests successfully. The full app check completed with 8,611 tests successful and one skipped when run separately from the emulator. A concurrent run hit timing problems in the CLI architecture check and two import-sheet cases. The normal bundle, live-enabled bundle and cold editor were within their respective limits.

The architecture model covers the link session but does not describe control transfers. Its advisory questions did not add a handoff check. The tests above exercise ordering and data isolation across that boundary.
