# API image. Build from the repository root:  docker build -f server/Dockerfile -t gathered-ladle-api .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY ui/package.json ui/
RUN npm ci --workspace shared --workspace server --include-workspace-root
COPY shared shared
COPY server server
RUN npm run build -w shared && npm run build -w server

FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY ui/package.json ui/
RUN npm ci --omit=dev --workspace shared --workspace server

FROM node:22-alpine
ENV NODE_ENV=production PORT=4000 UPLOAD_DIR=/data/uploads
WORKDIR /app
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=build /app/shared/package.json shared/package.json
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/server/package.json server/package.json
COPY --from=build /app/server/dist server/dist
COPY server/drizzle server/drizzle
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
WORKDIR /app/server
EXPOSE 4000
VOLUME ["/data/uploads"]
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:4000/health || exit 1
# Migrations are applied by the server at startup (see src/server.ts).
CMD ["node", "dist/server.js"]
