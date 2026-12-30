FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/
COPY apps/api/package.json apps/api/tsconfig.json apps/api/nest-cli.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY apps/customer-mobile/package.json apps/customer-mobile/
COPY apps/customer-web/package.json apps/customer-web/
COPY apps/merchant/package.json apps/merchant/

RUN npm ci --workspace=@dezzlr/shared --workspace=@dezzlr/api

COPY packages/shared/src packages/shared/src
COPY apps/api/src apps/api/src
COPY apps/api/public apps/api/public
COPY apps/api/migrations apps/api/migrations

RUN npm run build --workspace=@dezzlr/shared && npm run build --workspace=@dezzlr/api

FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS runner
RUN apk upgrade --no-cache
WORKDIR /app
ENV NODE_ENV=production
ENV RUN_MIGRATIONS_ON_START=true

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY apps/customer-mobile/package.json apps/customer-mobile/
COPY apps/customer-web/package.json apps/customer-web/
COPY apps/merchant/package.json apps/merchant/

# The shared lock marks TypeScript devOptional through mobile peers.
# Exclude optional packages only in the API runner, never in web or native builds.
RUN npm ci --omit=dev --omit=optional --workspace=@dezzlr/shared --workspace=@dezzlr/api && npm cache clean --force

COPY --chown=node:node --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --chown=node:node --from=builder /app/apps/api/dist ./apps/api/dist
COPY --chown=node:node --from=builder /app/apps/api/public ./apps/api/public
COPY --chown=node:node --from=builder /app/apps/api/migrations ./apps/api/migrations

RUN mkdir -p /var/dezzlr/private-uploads /var/dezzlr/public-media \
    && chown node:node /var/dezzlr/private-uploads /var/dezzlr/public-media \
    && chmod 700 /var/dezzlr/private-uploads /var/dezzlr/public-media

RUN mkdir -p /app/.dev/private-uploads && chown node:node /app /app/.dev /app/.dev/private-uploads /app/apps /app/apps/api /app/packages /app/packages/shared

USER node
EXPOSE 3001
CMD ["sh", "-c", "case \"${RUN_MIGRATIONS_ON_START:-true}\" in true|1|TRUE) node apps/api/dist/database/cli-migrate.js ;; esac && exec node apps/api/dist/main.js"]
