#!/usr/bin/env bash
set -euo pipefail

# Publish the committed public source only. git archive reads immutable blobs,
# so ignored .env files, service volumes, build output and Git history stay out.
root=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
cd "$root"
revision=$(git rev-parse --verify 'HEAD^{commit}')
[[ "$(git rev-parse --show-prefix)" == "" ]] &&
  git show "${revision}:UPSTREAM.json" | jq -e '.target_repository == "nyata-ai/voxis-source-available"' >/dev/null || {
  echo 'Run this in a clone of the public Voxis edition.' >&2
  exit 1
}
if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
  echo 'Use a clean checkout of the public source you intend to distribute.' >&2
  exit 1
fi
build_dir=infra/oss/.source-build
mkdir -p "$build_dir"
archive=$(mktemp "$build_dir/source.XXXXXX")
trap 'rm -f -- "$archive"' EXIT
git archive --format=tar.gz --output="$archive" "$revision"
mv -- "$archive" "$build_dir/source.tar.gz"
printf 'Prepared public Voxis source at %s from %s.\n' "$build_dir/source.tar.gz" "$revision"
