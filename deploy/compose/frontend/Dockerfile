FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN npm install --global pnpm@11.21.0
COPY . .
ARG POUDY_FRONTEND_ENVIRONMENT
ARG POUDY_FRONTEND_BUILD_API_URL
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID
RUN bash -ec 'source deploy/scripts/lib/frontend-site.sh; \
    load_frontend_site "deploy/config/frontend-site-${POUDY_FRONTEND_ENVIRONMENT}.env"; \
    export NEXT_PUBLIC_API_MOCKING="" NEXT_PUBLIC_API_BASE_URL="https://${POUDY_SITE_HOST}"; \
    export NEXT_PUBLIC_SITE_URL="https://${POUDY_SITE_HOST}" NEXT_PUBLIC_ENVIRONMENT="${POUDY_FRONTEND_ENVIRONMENT}"; \
    export POUDY_SERVER_API_BASE_URL="${POUDY_FRONTEND_BUILD_API_URL:-${NEXT_PUBLIC_API_BASE_URL}}"; \
    deploy/scripts/package-frontend.sh /artifacts/frontend; \
    deploy/scripts/package-storybook.sh /artifacts/storybook'

FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY --from=build --chown=node:node /artifacts/frontend/ ./
ENV NODE_ENV=production
USER node
CMD ["node", "server.js"]

FROM nginx:1.28-alpine AS nginx
ARG POUDY_FRONTEND_ENVIRONMENT
RUN apk add --no-cache bash openssl curl \
    && rm /etc/nginx/conf.d/default.conf \
    && mkdir -p /usr/share/nginx/modules /var/www/letsencrypt
COPY deploy/nginx/ec2-nginx.conf /etc/nginx/nginx.conf
COPY deploy/nginx/ec2-frontend.conf deploy/nginx/ec2-frontend-https.conf deploy/compose/frontend/datahub.conf /opt/poudy/
COPY deploy/scripts/lib/frontend-site.sh deploy/scripts/lib/frontend-certificate.sh /opt/poudy/
COPY deploy/config/frontend-site-${POUDY_FRONTEND_ENVIRONMENT}.env /opt/poudy/frontend-site.env
COPY deploy/compose/frontend/40-poudy-config.sh /docker-entrypoint.d/
COPY --from=build /artifacts/storybook/ /var/www/poudy-storybook/
