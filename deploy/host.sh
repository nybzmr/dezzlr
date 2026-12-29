# Source from an installed release. Never source a downloaded manifest as shell.
set -euo pipefail
umask 077
. /etc/dezzlr/ops.sh
case ${PILOT_STAGE:?} in staging|production) ;; *) exit 2 ;; esac
export AWS_DEFAULT_REGION=ap-south-1
export COMPOSE_PROJECT_NAME=dezzlr-$PILOT_STAGE
export COMPOSE_FILE="$(pwd -P)/docker-compose.yml"
export COMPOSE_ENV_FILES="/etc/dezzlr/runtime.env,$(pwd -P)/release.env"
export RESTIC_IMAGE
RESTIC_IMAGE=$(sed -n 's/^RESTIC_IMAGE=//p' release.env)
export APPROVED_RELEASE_SHA
APPROVED_RELEASE_SHA=$(cat approved.sha256)
node deploy/release.mjs verify
