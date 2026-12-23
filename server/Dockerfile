# The share service image. Build from the repository root, because the service imports
# two files from `src/io`:
#   docker build -f server/Dockerfile -t sruja-share .
FROM node:26-slim AS build
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev
COPY server/src ./server/src
COPY src/io/shareProtocol.ts src/io/directoryEntry.ts ./src/io/

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/server /app/server
COPY --from=build --chown=node:node /app/src /app/src
USER node
WORKDIR /app/server
EXPOSE 8080
CMD ["node", "src/main.ts"]
