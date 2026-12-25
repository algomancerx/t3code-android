#!/usr/bin/env bash
# 06_package.sh - Packages Android resources, assets, native libs, and classes.dex into unaligned.apk.
set -euo pipefail

export ANDROID_DATA="${ANDROID_DATA:-/data}"

UNALIGNED_APK="${1:-$BUILD_DIR/unaligned.apk}"
MANIFEST="${2:-$APP_DIR/src/main/AndroidManifest.xml}"
RES_DIR="${3:-$APP_DIR/src/main/res}"
ANDROID_JAR="${4:-$TOOLS_DIR/android.jar}"
STAGE_ASSETS="${5:-$BUILD_DIR/staging/assets}"
DEX_FILE="${6:-$BUILD_DIR/dex/classes.dex}"
BUILD_RES_DIR="${7:-${BUILD_DIR:-}/res}"

RES_ARGS=()
if [ -n "${BUILD_RES_DIR:-}" ] && [ -d "$BUILD_RES_DIR" ]; then
    RES_ARGS+=(-S "$BUILD_RES_DIR")
fi
RES_ARGS+=(-S "$RES_DIR" --auto-add-overlay)

echo "[*] [06_package] Packaging base resources into unaligned APK..."
aapt package -f \
    -M "$MANIFEST" \
    "${RES_ARGS[@]}" \
    -I "$ANDROID_JAR" \
    -F "$UNALIGNED_APK"

echo "[*] [06_package] Injecting classes.dex, assets, and native libs into APK..."
python3 - "$UNALIGNED_APK" "$DEX_FILE" "$STAGE_ASSETS" <<'PY'
import sys, zipfile, os

apk_path = sys.argv[1]
dex_path = sys.argv[2]
assets_dir = sys.argv[3]

with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as z:
    z.write(dex_path, "classes.dex")
    staging_parent = os.path.dirname(assets_dir)
    if os.path.isdir(assets_dir):
        for root, dirs, files in os.walk(assets_dir):
            for f in files:
                full = os.path.join(root, f)
                rel = os.path.relpath(full, staging_parent)
                # Avoid recompressing already-compressed archives
                comp = zipfile.ZIP_STORED if f.endswith(('.gz', '.tgz', '.xz', '.zip', '.png', '.jpg')) else zipfile.ZIP_DEFLATED
                z.write(full, rel, compress_type=comp)
    lib_dir = os.path.join(staging_parent, "lib")
    if os.path.isdir(lib_dir):
        for root, dirs, files in os.walk(lib_dir):
            for f in sorted(files):
                full = os.path.join(root, f)
                rel = os.path.relpath(full, staging_parent)
                # Store native .so uncompressed so Android extracts/mmaps cleanly
                z.write(full, rel, compress_type=zipfile.ZIP_STORED)
PY

echo "[OK] [06_package] Created $(stat -c%s "$UNALIGNED_APK") bytes unaligned.apk"
