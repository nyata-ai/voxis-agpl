#!/usr/bin/env bash
set -euo pipefail

root=${OSS_LLAMA_ATTACK_SURFACE_ROOT:-$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)}
env_file="$root/.env.example"
compose_file="$root/compose.yaml"
runtime_file=$(CDPATH= cd -- "$root/../../editions/oss/runtime/llama" && pwd)/Dockerfile
request_builder="$root/../../backend/internal/adapter/gemma/client.go"
expected_env_sha256='c7254dd210709e69714905dadea3fbfd0ff64a34168d0615536cef05e43e26f1'
expected_compose_sha256='47f2dfef12c89ecdd8b27197eb1509eae374faf653904eb65605f251e5d69273'
expected_runtime_sha256='2ded27b51d165853a07877b3241904b7bc27522662d75f2cd434ffde6053818f'
expected_request_builder_sha256='470e9403481a19800b122c6f2d209a04714c27d85ac4d62413a2d128cf8f5b8b'

require_sha256() {
  local file=$1 expected=$2 description=$3 actual
  actual=$(sha256sum "$file" | awk '{print $1}')
  [[ "$actual" == "$expected" ]] || {
    printf 'Llama attack-surface review is stale: %s changed.\n' "$description" >&2
    exit 1
  }
}

require_sha256 "$env_file" "$expected_env_sha256" 'the model environment'
require_sha256 "$compose_file" "$expected_compose_sha256" 'the model Compose service'
require_sha256 "$runtime_file" "$expected_runtime_sha256" 'the Llama runtime build'
require_sha256 "$request_builder" "$expected_request_builder_sha256" 'the Gemma request builder'
