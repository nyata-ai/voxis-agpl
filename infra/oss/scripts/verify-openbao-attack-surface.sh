#!/usr/bin/env bash
set -euo pipefail

root=${OSS_OPENBAO_ATTACK_SURFACE_ROOT:-$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)}
env_file="$root/.env.example"
compose_file="$root/compose.yaml"
config_file="$root/openbao/openbao.hcl"
init_file="$root/scripts/init-openbao.sh"
lib_file="$root/scripts/lib/openbao.sh"
runtime_file=$(CDPATH= cd -- "$root/../../editions/oss/runtime/openbao" && pwd)/Dockerfile
expected_image='quay.io/openbao/openbao@sha256:91f37e006ca5a1ea274b146c5406e2abfb67e5338267ce56c0874285879d9e2d'
expected_env_sha256='15b6e5e2e3bcdafd60cc1552ef0e0593ee00d7b9a233cfd042bc641c098e659a'
expected_compose_sha256='ac35d7840eb5bb51707fce982a8da8761a199d1c2b8332811196594f374b81d6'
expected_config_sha256='e6884ea2f45381e775eb15f1e33bacc097b0c15976ada30e52d36bbaf00af536'
expected_init_sha256='f8ffba4c1c2be71d4d2a80f954f11ad90769de24ee71d193f73e428de3303feb'
expected_lib_sha256='b330052fcff83b9babd0656f53404ec0a1a391fc8b4ffa68f5c11ff5e237c7e3'
expected_runtime_sha256='dbb900389f85c5a805efefeb5f8ab9be4c09917cd35440a3d838b91cd115b091'

require_sha256() {
  local file=$1 expected=$2 description=$3 actual
  actual=$(sha256sum "$file" | awk '{print $1}')
  [[ "$actual" == "$expected" ]] || {
    printf 'OpenBao attack-surface review is stale: %s changed.\n' "$description" >&2
    exit 1
  }
}

openbao_image=$(awk -F= '$1 == "OPENBAO_IMAGE" { print $2; exit }' "$env_file")
[[ "$openbao_image" == "$expected_image" ]] || {
  printf 'The reviewed OpenBao attack surface applies only to the pinned 2.6.6 image.\n' >&2
  exit 1
}

require_sha256 "$env_file" "$expected_env_sha256" 'the locked OpenBao image'
require_sha256 "$compose_file" "$expected_compose_sha256" 'the OpenBao Compose service and network'
require_sha256 "$config_file" "$expected_config_sha256" 'the OpenBao listener configuration'
require_sha256 "$init_file" "$expected_init_sha256" 'the OpenBao initialization script'
require_sha256 "$lib_file" "$expected_lib_sha256" 'the OpenBao policies and AppRoles'
require_sha256 "$runtime_file" "$expected_runtime_sha256" 'the OpenBao runtime image build'
