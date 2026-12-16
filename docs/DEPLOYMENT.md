# Dezzlr production Compose deployment

## Clean installation

Use one host with Docker Engine and Docker Compose v2.24.4+ or newer. The image builds install their own dependencies. One API runs the jobs and migrations. MySQL 8.4 and the API have no published ports. Caddy serves three separate web origins and an API hostname for Expo and webhooks.

1. Point four distinct DNS names at the host. Open inbound TCP 80 and 443 for [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https). Use bare hostnames in the domain fields. Set CORS_ORIGINS to the three exact HTTPS web origins without trailing slashes.
2. From the repository root, prepare a **new** file with `umask 077 && cp -n deploy/production.env.example .env.production`. Fill it from a secret manager. Use distinct random values as indicated. Keep an independent protected copy of PAYOUT_DATA_KEY. Losing it prevents decryption of bank details. Avoid conflicting exported shell variables, which take precedence over the file. Never print rendered Compose configuration with real values.
3. Supply live Razorpay credentials and the matching webhook secret for `https://<API_DOMAIN>/api/v1/payments/webhooks/razorpay`. Configure an approved [MSG91 SMS flow](https://docs.msg91.com/en/sms/send-sms) with matching sender and template variables. Verify delivery and payment events separately before launch. Boot checks do not validate provider credentials.
4. Match API_DOMAIN to the production EXPO_PUBLIC_API_URL in [eas.json](../apps/customer-mobile/eas.json), currently `https://api.dezzlr.in/api/v1`. Rebuild after URL changes. [Expo embeds public variables in bundles](https://docs.expo.dev/guides/environment-variables/). Keep secrets out of them. See [mobile builds](MOBILE_BUILD.md).
5. On a fresh installation run the following from the root.

```sh
docker compose --env-file .env.production config --quiet
docker compose --env-file .env.production up --build --wait --wait-timeout 180
docker compose --env-file .env.production ps
```

The API applies pending SQL files in filename order and records completed filenames in schema_migrations. List the release set with `ls apps/api/migrations/*.sql` (15 through 015 at Phase 1). Never seed production. Use a single migrator. If DDL fails, stop the rollout and inspect the actual schema before retrying. Partial files can commit changes.

## First admin and checks

For the first admin, supply ADMIN_EMAIL, ADMIN_FULL_NAME and ADMIN_PASSWORD as temporary exported variables in a protected shell. Use a unique password of at least 12 characters. Keep recovery material safe because public admin password reset is blocked.

```sh
docker compose --env-file .env.production exec -T -e ADMIN_EMAIL -e ADMIN_FULL_NAME -e ADMIN_PASSWORD api node apps/api/dist/database/cli-create-admin.js
unset ADMIN_EMAIL ADMIN_FULL_NAME ADMIN_PASSWORD
```

Open each portal and fetch `/api/v1/config/public` on all four hosts. Check for Razorpay mode and disabled Google auth. This deployment uses existing email/password credentials with SMS verification and SMS recovery for eligible verified phones. Email OTP and Google sign-in are off. Some account screens still show unavailable options.

Inside the API container, use `/health` for liveness and `/ready` for database readiness on port 3001. Send X-Metrics-Token to `/ready` and `/metrics` when METRICS_TOKEN is set. These probe endpoints are internal. Caddy proxies API paths and food illustrations. It serves Vite assets and SPA routes on the web origins.

## Persistence and upgrades

Retain the Compose project name and volumes for MySQL, private uploads, public media and Caddy state. Never use `down -v` on a deployment. Before upgrades, back up MySQL and both upload trees together. The current SQL backup alone is insufficient.

For installations predating Phase 1, stop writes and preserve any files from the old API container's /var/dezzlr/public-media **before** removing or recreating it. Restore them into the new dezzlr_public_media volume. Check ownership on both volumes, including any pre-existing root-owned dezzlr_private_uploads. The runtime is node (UID/GID 1000). Image directory permissions initialize fresh volumes only. Verify reads and writes before reopening. No populated-volume migration or restore has been rehearsed.

## Disposable verification

In a clean checkout with Node and npm, run `npm ci`, `npm run build`, then `node scripts/production.test.mjs --boot`. This uses random credentials, a unique local Compose project, unpublished ports, local TLS certificates and disposable volumes. It removes its test project on exit. Without --boot it only checks Compose configuration. This exercise makes no live payment or SMS requests.
