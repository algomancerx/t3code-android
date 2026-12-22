#!/system/bin/sh
# t3-launch - Bare-metal Android wrapper for T3 Code Linux ARM64 binary
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
RUNTIME_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
T3_DIR="$RUNTIME_DIR/t3"
T3_PORT="${T3_PORT:-45257}"

unset LD_LIBRARY_PATH
unset LD_PRELOAD

PRELOAD="$RUNTIME_DIR/lib/libandroid_compat.so"
if [ -f "$RUNTIME_DIR/lib/liblse_compat.so" ]; then
    PRELOAD="$PRELOAD:$RUNTIME_DIR/lib/liblse_compat.so"
fi

if [ $# -eq 0 ]; then
    exec "$T3_DIR/ld-linux-aarch64.so.1" \
        --library-path "$RUNTIME_DIR/lib:$T3_DIR/lib" \
        --preload "$PRELOAD" \
        "$T3_DIR/t3" serve --host 127.0.0.1 --port "$T3_PORT" --no-browser --mode desktop
else
    exec "$T3_DIR/ld-linux-aarch64.so.1" \
        --library-path "$RUNTIME_DIR/lib:$T3_DIR/lib" \
        --preload "$PRELOAD" \
        "$T3_DIR/t3" "$@"
fi
