#!/bin/sh
# T3 Code Android URL opener shim for Ubuntu rootfs (xdg-open / open / browser).
# Dispatches URLs to CoreProcessSupervisor (stdout) and Android Activity Manager.

URL=""

for arg in "$@"; do
  case "$arg" in
    http://*|https://*)
      URL="$arg"
      break
      ;;
  esac
done

if [ -z "$URL" ]; then
  for arg in "$@"; do
    case "$arg" in
      -*|"")
        ;;
      *)
        URL="$arg"
        break
        ;;
    esac
  done
fi

[ -z "$URL" ] && exit 0

# Primary channel: captured by CoreProcessSupervisor / OpenUrlWatcher
echo "AGY_OPEN_URL=$URL"
echo "ANTIGRAVITY_OPEN_URL: $URL"

# Fallback via Android Activity Manager if /system/bin/am is reachable
if [ -x /system/bin/am ]; then
  /system/bin/am broadcast -a dev.t3code.android.ACTION_OPEN_URL --es url "$URL" >/dev/null 2>&1 || true
  /system/bin/am start -a android.intent.action.VIEW -d "$URL" >/dev/null 2>&1 || true
fi

exit 0
