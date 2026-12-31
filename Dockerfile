FROM node:22-bookworm-slim AS build

ENV NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json ./api/package.json
COPY web/package.json ./web/package.json
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-bookworm-slim

LABEL cp-try=1

ARG RELEASE=dev
ENV NODE_ENV=production \
    PORT=8080 \
    RELEASE=${RELEASE} \
    CP_RELEASE=${RELEASE}

RUN mkdir -p /app /data \
    && chown -R node:node /app /data

WORKDIR /app

COPY package.json package-lock.json ./
COPY api/package.json ./api/package.json
COPY web/package.json ./web/package.json
RUN npm ci --omit=dev --workspace api --no-audit --no-fund \
    && npm cache clean --force

COPY --from=build --chown=node:node /app/api/dist api/dist
COPY --from=build --chown=node:node /app/web/dist web/dist
COPY --chown=node:node api/migrations api/migrations
COPY --chown=node:node api/worker /app/worker
RUN chmod +x /app/worker

USER 1000:1000

EXPOSE 8080

CMD ["node", "--max-old-space-size=320", "api/dist/server.js"]
