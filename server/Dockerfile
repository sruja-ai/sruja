# The share service image. Build from the repository root, because the service imports files from
# `src/io`. Each is named below and in deploy-share.yml, and `server/src/image.test.ts` checks both lists:
#   docker build -f server/Dockerfile -t sruja-share .
FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS build
WORKDIR /app
COPY server/package.json server/bun.lock ./server/
RUN cd server && bun install --production --frozen-lockfile --ignore-scripts
COPY server/src ./server/src
COPY src/io/assistantPrompt.ts src/io/hostedDraft.ts src/io/shareProtocol.ts src/io/directoryEntry.ts src/io/linkNotices.ts src/io/liveSession.ts ./src/io/

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=bun:bun /app/server /app/server
COPY --from=build --chown=bun:bun /app/src /app/src
USER bun
WORKDIR /app/server
EXPOSE 8080
CMD ["bun", "--no-install", "src/main.ts"]
