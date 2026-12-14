# The share service image. Build from the repository root, because the service imports
# `src/io/shareProtocol.ts`:
#   docker build -f server/Dockerfile -t sruja-share .
FROM node:24-slim AS build
WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev
COPY server/src ./server/src
COPY src/io/shareProtocol.ts ./src/io/shareProtocol.ts

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/server /app/server
COPY --from=build --chown=node:node /app/src /app/src
USER node
WORKDIR /app/server
EXPOSE 8080
CMD ["node", "src/main.ts"]
