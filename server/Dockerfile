# The share service image. Build from the repository root, because the service and the card import files from
# `src/`, and the private Slack preview bundles the editor's exporter. Each is named below and in
# deploy-share.yml, and `server/src/image.test.ts` checks both lists:
#   docker build -f server/Dockerfile -t sruja-share .
# Only the isolated renderer needs V8 to enforce its per-child heap limit.
FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS card-runtime

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS build
WORKDIR /app
COPY server/package.json server/bun.lock ./server/
RUN cd server && bun install --production --frozen-lockfile --ignore-scripts
COPY server/src ./server/src
# The one font a card is drawn in, with its licence. Nothing is fetched to draw a card.
COPY server/fonts ./server/fonts
# The shared code the service and the card load. Where the card reaches into most of a folder, the folder is
# copied whole, so relative imports resolve inside the image; the rest is named.
COPY src/model ./src/model
COPY src/packs ./src/packs
COPY src/rules ./src/rules
COPY src/canvas/bandLabels.ts ./src/canvas/
COPY src/io/assistantPrompt.ts src/io/directoryEntry.ts src/io/hostedDraft.ts src/io/linkNotices.ts src/io/liveSession.ts src/io/publicDiagramFormat.ts src/io/publicDiagramRead.ts src/io/shareProtocol.ts ./src/io/

# Bundle the editor exporter for private Slack previews at build time. The editor's libraries and the rest of its
# source stay in this stage: only the bundle and the light theme reach the image.
FROM build AS bundle
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY src ./src
COPY cli/src/packs.ts ./cli/src/packs.ts
RUN mkdir /out && bun node_modules/.bin/rolldown server/src/slackDrawing.ts --platform node --format esm --file /out/slackDrawing.ts

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
WORKDIR /app
ENV NODE_ENV=production
COPY --from=card-runtime /usr/local/bin/node /usr/local/bin/node
# Node 26 links against libatomic on both amd64 and arm64. Use the same pinned Debian build.
COPY --from=card-runtime /usr/lib/*-linux-gnu/libatomic.so.1.* /usr/lib/libatomic.so.1
COPY --from=build --chown=bun:bun /app/server /app/server
COPY --from=build --chown=bun:bun /app/src /app/src
# The Slack preview loads the bundled exporter, which reads the light theme tokens beside the service at runtime.
COPY --from=bundle --chown=bun:bun /out/slackDrawing.ts /app/server/src/slackDrawing.ts
COPY --from=bundle --chown=bun:bun /app/src/styles/tokens.css /app/src/styles/tokens.css
USER bun
WORKDIR /app/server
EXPOSE 8080
CMD ["bun", "--no-install", "src/main.ts"]
