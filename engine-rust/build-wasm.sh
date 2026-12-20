#!/usr/bin/env bash
set -euo pipefail

# Builds the drop-in Rust WebAssembly kernel and installs it over the
# AssemblyScript build at public/wasm/helios_physics.wasm.
#
# Prerequisites (run locally where Rust is installed):
#   rustup target add wasm32-unknown-unknown

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_WASM="${SCRIPT_DIR}/target/wasm32-unknown-unknown/release/helios_physics_wasm.wasm"
OUT_WASM="${ROOT_DIR}/public/wasm/helios_physics.wasm"

echo "Running Rust kernel unit tests..."
cargo test --manifest-path "${SCRIPT_DIR}/Cargo.toml"

echo "Compiling helios-physics-wasm (release, wasm32-unknown-unknown)..."
cargo build --manifest-path "${SCRIPT_DIR}/Cargo.toml" --target wasm32-unknown-unknown --release

mkdir -p "$(dirname "${OUT_WASM}")"
cp "${TARGET_WASM}" "${OUT_WASM}"
ls -lh "${OUT_WASM}"
echo "Installed Rust Wasm kernel to ${OUT_WASM}"
