# The share service image. Build from the repository root, because the service and the card import files from
# `src/`. Each is named below and in deploy-share.yml, and `server/src/image.test.ts` checks both lists:
#   docker build -f server/Dockerfile -t sruja-share .
FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev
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

FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/server /app/server
COPY --from=build --chown=node:node /app/src /app/src
USER node
WORKDIR /app/server
EXPOSE 8080
CMD ["node", "src/main.ts"]
