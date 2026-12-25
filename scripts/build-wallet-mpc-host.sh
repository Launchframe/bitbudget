#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
WALLET="$ROOT/wallet-mpc"
PKG="$WALLET/pkg"
WASM_BINDGEN_VERSION="${WASM_BINDGEN_VERSION:-0.2.114}"

if [ -s "$PKG/wallet_mpc.js" ] && [ -s "$PKG/wallet_mpc_bg.wasm" ] && [ -s "$PKG/wallet_mpc.d.ts" ]; then
  echo "wallet-mpc/pkg already present; skipping host build"
  exit 0
fi

command -v rustc >/dev/null
command -v cargo >/dev/null
command -v node >/dev/null

export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$WALLET/target/host}"
RUST_TOOLCHAIN="${WALLET_MPC_RUST_TOOLCHAIN:-1.94.1}"
rustup target add wasm32-unknown-unknown --toolchain "$RUST_TOOLCHAIN" >/dev/null 2>&1 || true
run_rust() {
  rustup run "$RUST_TOOLCHAIN" "$@"
}

if ! command -v wasm-bindgen >/dev/null || ! wasm-bindgen --version | grep -q "$WASM_BINDGEN_VERSION"; then
  run_rust cargo install wasm-bindgen-cli --locked --version "$WASM_BINDGEN_VERSION" --force
fi

WASM_CC_INCLUDE="$WALLET/wasm-cc"
export CC_wasm32_unknown_unknown="${CC_wasm32_unknown_unknown:-clang}"
export CFLAGS_wasm32_unknown_unknown="${CFLAGS_wasm32_unknown_unknown:--I$WASM_CC_INCLUDE -include $WASM_CC_INCLUDE/string.h}"
if command -v clang-14 >/dev/null 2>&1; then
  export CC_wasm32_unknown_unknown=clang-14
  if command -v llvm-ar-14 >/dev/null 2>&1; then
    export AR_wasm32_unknown_unknown=llvm-ar-14
  fi
fi

(cd "$WALLET" && run_rust cargo test --locked --all-features)
(cd "$WALLET" && run_rust cargo build --locked --release --target wasm32-unknown-unknown --features wasm)
wasm-bindgen --target web --typescript --out-dir "$PKG" \
  "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/wallet_mpc.wasm"

test -s "$PKG/wallet_mpc.js"
test -s "$PKG/wallet_mpc_bg.wasm"
test -s "$PKG/wallet_mpc.d.ts"
echo "Built wallet-mpc/pkg via host toolchain"