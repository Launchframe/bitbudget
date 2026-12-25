#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
PKG="$ROOT/wallet-mpc/pkg"

if [ -s "$PKG/wallet_mpc.js" ] && [ -s "$PKG/wallet_mpc_bg.wasm" ]; then
  exit 0
fi

host_has_clang() {
  command -v clang >/dev/null 2>&1 || command -v clang-14 >/dev/null 2>&1
}

docker_usable() {
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1
}

if docker_usable; then
  bash "$ROOT/scripts/build-wallet-mpc.sh"
  exit 0
fi

if host_has_clang; then
  bash "$ROOT/scripts/build-wallet-mpc-host.sh"
  exit 0
fi

cat >&2 <<'EOF'
wallet-mpc/pkg is missing and cannot be compiled in this environment.

- Local / CI with Docker: run `pnpm wallet-mpc:build` (or ensure Docker is available during `pnpm build`).
- Local without Docker: install `clang` (wasm32 C deps) and retry, or run `pnpm wallet-mpc:build`.

Vercel preview builds do not include clang or Docker by default; ship prebuilt `wallet-mpc/pkg`
from the isolated Docker build pipeline (see PR #201 / docs/wallet) or build on a machine with Docker
before deploy. This script intentionally does not invoke a failing `clang` host compile.
EOF
exit 1