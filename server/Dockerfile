# The share service image. Build from the repository root, because the service imports
# the share protocol and the headless review rules:
#   docker build -f server/Dockerfile -t sruja-share .
FROM node:26-slim AS build
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev
COPY server/src ./server/src
COPY src/io/shareProtocol.ts src/io/directoryEntry.ts ./src/io/

COPY src/model ./src/model
COPY src/packs ./src/packs
COPY src/rules ./src/rules
COPY cli/src/packs.ts ./cli/src/

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/server /app/server
COPY --from=build --chown=node:node /app/src /app/src
COPY --from=build --chown=node:node /app/cli /app/cli
USER node
WORKDIR /app/server
EXPOSE 8080
CMD ["node", "src/main.ts"]
