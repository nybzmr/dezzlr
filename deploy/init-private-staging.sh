#!/usr/bin/env bash
# Create a fresh staging-only env file without reading the developer's .env.
set -euo pipefail
umask 077
set -C
if [[ $# != 2 || ! $1 =~ ^[a-f0-9]{7,40}$ || ${2##*/} != .env.private-staging ]]; then
  echo 'Usage: bash deploy/init-private-staging.sh <git-hex-revision> <path-to-.env.private-staging>' >&2
  exit 2
fi
{
  printf 'STAGE_RELEASE=%s\n' "$1"
  for field in DB ROOT ACCESS REFRESH QR DOCUMENT CHECKOUT OTP METRICS HOOK; do
    secret=$(openssl rand -hex 32)
    printf 'STAGE_%s=%s\n' "$field" "$secret"
  done
  payout=$(openssl rand -base64 32)
  printf 'STAGE_PAYOUT=%s\n' "$payout"
} > "$2"
