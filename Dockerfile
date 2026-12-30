FROM node:22-bookworm-slim AS build

ENV NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-bookworm-slim

LABEL cp-try=1

ARG RELEASE=dev
ENV NODE_ENV=production \
    PORT=8080 \
    RELEASE=${RELEASE}

RUN groupadd -r -g 1000 app \
    && useradd -r -u 1000 -g app -m -d /home/app app \
    && mkdir -p /app /data \
    && chown -R app:app /app /data

WORKDIR /app

COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace api --no-audit --no-fund \
    && npm cache clean --force

COPY --from=build --chown=app:app /app/api/dist api/dist
COPY --from=build --chown=app:app /app/web/dist web/dist
COPY --chown=app:app api/migrations api/migrations
COPY --chown=app:app api/worker /app/worker
RUN chmod +x /app/worker

USER 1000:1000

EXPOSE 8080

CMD ["node", "--max-old-space-size=320", "api/dist/server.js"]
