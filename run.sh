#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$HERE"

# 1. Build libstarfish_dsp.so automatically on Maschine+ Developer Image if not pre-built
if [ ! -f "$HERE/libstarfish_dsp.so" ]; then
  if command -v gcc >/dev/null 2>&1; then
    echo "[STARFISH] Building libstarfish_dsp.so..."
    make -C "$HERE/native" MARCH=x86-64
  else
    echo "[STARFISH] ERROR: libstarfish_dsp.so is missing and gcc is not installed."
    echo "[STARFISH] Download the compiled artifact from GitHub Actions (build.yml)."
    exit 1
  fi
fi

# 2. Detect Developer Image (ni-maschine-plus-demo) vs Release Image (ni-mh1071-display)
MODE="dev"
if command -v ni-mh1071-display >/dev/null 2>&1 && ! systemctl list-unit-files ni-maschine-plus-demo.service >/dev/null 2>&1; then
  MODE="release"
fi

unbind_vtcon() {
  for vt in /sys/class/vtconsole/vtcon*; do
    if [ -f "$vt/name" ] && grep -q "frame buffer" "$vt/name"; then
      echo 0 > "$vt/bind" 2>/dev/null || true
    fi
  done
}

rebind_vtcon() {
  for vt in /sys/class/vtconsole/vtcon*; do
    if [ -f "$vt/name" ] && grep -q "frame buffer" "$vt/name"; then
      echo 1 > "$vt/bind" 2>/dev/null || true
    fi
  done
}

clear_fbs() {
  for fb in /dev/fb0 /dev/fb1; do
    if [ -w "$fb" ]; then
      dd if=/dev/zero of="$fb" bs=65536 count=16 >/dev/null 2>&1 || true
    fi
  done
}

restore_maschine() {
  trap - EXIT INT TERM
  echo "[STARFISH] Restoring Maschine+ display services..."
  clear_fbs
  if [ "$MODE" = "release" ]; then
    rebind_vtcon
    ni-mh1071-display off || true
  else
    rebind_vtcon
    systemctl start ni-mh1071-console getty@tty1 ni-maschine-plus-demo 2>/dev/null || true
  fi
}

trap restore_maschine EXIT INT TERM

if [ "$MODE" = "release" ]; then
  ni-mh1071-display on dual
else
  systemctl stop ni-maschine-plus-demo ni-mh1071-console getty@tty1 2>/dev/null || true
  sleep 0.25
fi
unblank_fbs() {
  for b in /sys/class/graphics/fb0/blank /sys/class/graphics/fb1/blank; do
    if [ -w "$b" ]; then
      echo 0 > "$b" 2>/dev/null || true
    fi
  done
}

unbind_vtcon
clear_fbs
unblank_fbs

mkdir -p "$HERE/results"
echo "[STARFISH] Starting dual-screen synth (hold FILE 1.5s for SYSTEM MENU, or Ctrl-C to quit)..."
# Do NOT use exec here — bash must stay alive so trap restore_maschine runs on exit!
while true; do
  set +e
  python3 "$HERE/starfish_mplus.py" --stats 10 --log "$HERE/results/starfish-run.log" "$@"
  RC=$?
  set -e
  if [ "$RC" -eq 42 ]; then
    echo "[STARFISH] Restarting..."
    unblank_fbs
    sleep 0.3
    continue
  fi
  if [ "$RC" -eq 43 ]; then
    echo "[STARFISH] Shutting down Maschine+..."
    trap - EXIT INT TERM
    clear_fbs
    sync || true
    systemctl --force --force poweroff 2>/dev/null \
      || systemctl poweroff --no-block 2>/dev/null \
      || /sbin/poweroff -f 2>/dev/null \
      || /usr/sbin/poweroff -f 2>/dev/null \
      || /sbin/shutdown -h now 2>/dev/null \
      || poweroff 2>/dev/null \
      || { echo 1 > /proc/sys/kernel/sysrq 2>/dev/null; echo o > /proc/sysrq-trigger 2>/dev/null; } \
      || true
    sleep 5
    exit 0
  fi
  break
done
