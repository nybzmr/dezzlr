FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/customer-mobile/package.json apps/customer-mobile/
COPY apps/admin/package.json apps/admin/
COPY apps/merchant/package.json apps/merchant/
COPY apps/customer-web/package.json apps/customer-web/
RUN npm ci -w @dezzlr/shared -w @dezzlr/admin -w @dezzlr/merchant -w @dezzlr/customer-web
COPY packages/shared packages/shared
COPY apps/admin apps/admin
COPY apps/merchant apps/merchant
COPY apps/customer-web apps/customer-web
RUN npm run build:shared && npm run build -w @dezzlr/customer-web -w @dezzlr/merchant -w @dezzlr/admin

FROM caddy:2-alpine
RUN apk upgrade --no-cache
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/customer-web/dist /srv/customer
COPY --from=build /app/apps/merchant/dist /srv/merchant
COPY --from=build /app/apps/admin/dist /srv/admin
