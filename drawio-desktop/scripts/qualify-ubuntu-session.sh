#!/usr/bin/env bash
set -euo pipefail
[[ ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || exit 1
export FORMAT="$1"
mkdir -p .test-artifacts/linux-package-runtime
export XDG_CONFIG_HOME="$RUNNER_TEMP/trellis-package-config" XDG_DATA_HOME="$RUNNER_TEMP/trellis-package-data" XDG_RUNTIME_DIR="$RUNNER_TEMP/trellis-package-runtime"
mkdir -p "$RUNNER_TEMP/trellis-package-config" "$RUNNER_TEMP/trellis-package-data" "$RUNNER_TEMP/trellis-package-runtime"
chmod 700 "$RUNNER_TEMP/trellis-package-runtime"
mkdir -p "$RUNNER_TEMP/trellis-package-config/xfce4/xfconf/xfce-perchannel-xml"
cp test/fixtures/linux-package-panel.xml "$RUNNER_TEMP/trellis-package-config/xfce4/xfconf/xfce-perchannel-xml/xfce4-panel.xml"
if [[ "$FORMAT" == AppImage ]]; then
stat -c '%U:%G %a %n' /opt /etc/apparmor.d /usr/local /usr/local/bin > .test-artifacts/linux-package-runtime/integration-parent-permissions-before.log
sudo chown root:root /opt /etc/apparmor.d /usr/local /usr/local/bin
sudo chmod go-w /opt /etc/apparmor.d /usr/local /usr/local/bin
stat -c '%U:%G %a %n' /opt /etc/apparmor.d /usr/local /usr/local/bin > .test-artifacts/linux-package-runtime/integration-parent-permissions-after.log
fi
dbus-run-session -- xvfb-run --auto-servernum --server-args="-screen 0 1920x1080x24 -nolisten tcp" bash -euo pipefail -c '
  export XDG_CURRENT_DESKTOP=XFCE
  printf "%s" "trellis-disposable-package-keyring" | gnome-keyring-daemon --foreground --unlock --components=secrets > .test-artifacts/linux-package-runtime/keyring.log 2>&1 & keyring_pid=$!
  xfce4-panel --disable-wm-check > .test-artifacts/linux-package-runtime/panel.log 2>&1 & panel_pid=$!
  cleanup() { kill "$panel_pid" "$keyring_pid" 2>/dev/null || true; wait "$panel_pid" "$keyring_pid" 2>/dev/null || true; }
  trap cleanup EXIT
  timeout 30s bash -c "until gdbus call --session --dest org.kde.StatusNotifierWatcher --object-path /StatusNotifierWatcher --method org.freedesktop.DBus.Peer.Ping; do sleep 0.3; done"
  printf "%s" "fixture" | timeout 30s secret-tool store --label="Trellis package readiness" application trellis-package
  if [[ "$FORMAT" == invitation ]]; then
    node scripts/test-report-runner.mjs --out-dir .test-artifacts/linux-qualification/report -- --test-name-pattern="cold and running production editors review invitation files" test/trellis-lifecycle-electron.test.cjs 2>&1 | tee .test-artifacts/linux-qualification/tests.log
  else
    node scripts/qualify-linux-package.cjs "$FORMAT" dist/qualification .test-artifacts/linux-package-runtime
  fi
' > .test-artifacts/linux-package-runtime/driver.log 2>&1
