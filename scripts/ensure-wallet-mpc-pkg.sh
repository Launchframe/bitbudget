#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
PKG="$ROOT/wallet-mpc/pkg"

if [ -s "$PKG/wallet_mpc.js" ] && [ -s "$PKG/wallet_mpc_bg.wasm" ]; then
  exit 0
fi

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  bash "$ROOT/scripts/build-wallet-mpc.sh"
else
  bash "$ROOT/scripts/build-wallet-mpc-host.sh"
fi