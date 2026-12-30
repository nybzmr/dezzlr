#!/usr/bin/env bash
# Manual, protected GitHub job. Build from the checked commit only.
set -euo pipefail
[[ ${GITHUB_REF:?} == refs/heads/main && ${GITHUB_EVENT_NAME:?} == workflow_dispatch ]]
[[ ${REGISTRY:?} =~ ^[0-9]{12}\.dkr\.ecr\.ap-south-1\.amazonaws\.com$ ]]
[[ $(uname -m) == aarch64 && $(git rev-parse HEAD) == "$GITHUB_SHA" ]]
export REVISION=$GITHUB_SHA
for service in api web; do
  file=apps/api/Dockerfile
  if [[ $service == web ]]; then file=deploy/web.Dockerfile; fi
  repo="$REGISTRY/dezzlr-$service"
  tag="$repo:$REVISION-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
  git archive HEAD | docker buildx build --pull --no-cache --platform linux/arm64 -f "$file" --load -t "$tag" -
  docker image save -o "$RUNNER_TEMP/$service.tar" "$tag"
  python3 scripts/image-layers.py "$RUNNER_TEMP/$service.tar" "$RUNNER_TEMP/$service-layers"
  docker run --rm --network none -v "$RUNNER_TEMP/$service-layers:/layers:ro" \
    -v "$PWD/.gitleaks.toml:/config.toml:ro" zricethezav/gitleaks:v8.24.2@sha256:b5918eb91b8d2473cec722f066abb4352e4ffdc4ec9f4283ec143aba9ec9ebc4 \
    dir /layers --config /config.toml --redact --no-banner
  digest=$(docker push "$tag" | awk '/digest: sha256:/{print $3}')
  [[ $digest =~ ^sha256:[a-f0-9]{64}$ ]]
  ref="$repo@$digest"
  docker pull "$ref"
  if [[ $service == api ]]; then export API_IMAGE=$ref; else export WEB_IMAGE=$ref; fi
done
export MYSQL_IMAGE=mysql@sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea
export RESTIC_IMAGE=restic/restic@sha256:4cf4a61ef9786f4de53e9de8c8f5c040f33830eb0a10bf3d614410ee2fcb6120
docker pull "$MYSQL_IMAGE"
docker pull "$RESTIC_IMAGE"
node deploy/release.mjs create > release.env
node scripts/production.test.mjs --prebuilt --boot --replay
# No runtime credentials, application sources or package caches in the host bundle.
git archive --format=tar HEAD docker-compose.yml deploy apps/api/migrations > pilot.tar
tar -rf pilot.tar release.env
sha256sum pilot.tar release.env
sha256sum pilot.tar > pilot.sha256
