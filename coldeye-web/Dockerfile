# =========================================================
# Cold Eye Web — Production Dockerfile (ref: mrkn-portfolio)
# Multi-stage build: Node builder + Nginx Alpine runtime
# =========================================================

FROM node:22-alpine AS builder

ENV NODE_ENV=development \
    NPM_CONFIG_LOGLEVEL=warn \
    NG_CLI_ANALYTICS=false \
    CI=true

WORKDIR /build

COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund --ignore-scripts

COPY tsconfig.json tsconfig.app.json angular.json ./
COPY src ./src
COPY public ./public

RUN npx ng build --configuration production --base-href /

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime

USER root
RUN rm -rf /etc/nginx/conf.d/default.conf /usr/share/nginx/html/* \
    && mkdir -p /etc/nginx/snippets

COPY --chown=nginx:nginx nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --chown=nginx:nginx nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=builder --chown=nginx:nginx /build/dist/coldeye-web/browser /usr/share/nginx/html

RUN cp /usr/share/nginx/html/index.html /usr/share/nginx/html/404.html \
    && chown nginx:nginx /usr/share/nginx/html/404.html

USER nginx
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget --quiet --tries=1 --spider http://localhost:8080/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
