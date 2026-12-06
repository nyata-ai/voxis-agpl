#!/usr/bin/env bash
set -euo pipefail

root=${OSS_LLAMA_ATTACK_SURFACE_ROOT:-$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)}
env_file="$root/.env.example"
compose_file="$root/compose.yaml"
runtime_file=$(CDPATH= cd -- "$root/../../editions/oss/runtime/llama" && pwd)/Dockerfile
request_builder="$root/../../backend/internal/adapter/gemma/client.go"
expected_env_sha256='52a17bcf7b6b390f89c4196a98bc04f4024efeb34bc29502a5b06950f93b174e'
expected_compose_sha256='21695759a8b93f5be81fbd94a8b467b6d9e44347d9eef7dfbe1110fd9c3a7d0f'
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
