# syntax=docker/dockerfile:1
# do — everything runs in containers; no local Node needed.
#
# Targets:
#   dev      dev server on :5173 with the repo bind-mounted (sample data by default, LIVE=1 for real APIs)
#   test     the test suite
#   build    fetches sample data and builds dist/ (used by preview)
#   preview  the production build served by nginx on :8080, the same files S3 serves
#
# Usually driven by docker-compose.yml (see the commands at the top of that file).

ARG NODE_VERSION=22

# ---------- deps ----------
FROM node:${NODE_VERSION}-alpine AS base
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---------- dev ----------
FROM base AS dev
ENV PORT=5173 NODE_ENV=development
EXPOSE 5173
COPY --chown=node:node . .
# Restart on changes in the server, fetcher and shared code (folder watch also catches replaced files);
# web/ files are read fresh on every request.
CMD ["node", "--watch-path=scripts", "--watch-path=fetcher", "--watch-path=shared", "scripts/dev.mjs"]

# ---------- test ----------
FROM base AS test
COPY --chown=node:node . .
CMD ["npm", "test"]

# ---------- build ----------
FROM base AS build
COPY --chown=node:node . .
RUN npm test \
 && npm run fetch:fixtures \
 && npm run build -- --with-data

# ---------- preview ----------
FROM nginx:1.27-alpine AS preview
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
