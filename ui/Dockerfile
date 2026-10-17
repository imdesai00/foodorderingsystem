# Web image: the built SPA behind nginx, which also proxies /api, /uploads and /sitemap.xml to the API so the browser sees ONE origin
# (no CORS, first-party cookies). Build from the repository root:  docker build -f ui/Dockerfile -t gathered-ladle-web .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY ui/package.json ui/
RUN npm ci --workspace shared --workspace ui --include-workspace-root
COPY shared shared
COPY ui ui
# Empty = same origin as the page (the proxy below).
ENV VITE_API_URL=
RUN npm run build -w shared && npm run build -w ui

FROM nginx:1.27-alpine
COPY ui/nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/ui/dist /usr/share/nginx/html
ENV API_UPSTREAM=http://api:4000
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/healthz || exit 1
