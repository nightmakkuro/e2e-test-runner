#!/usr/bin/env bash
set -uo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1090
  source "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi

HELPER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
E2E_DIR="$(cd "$HELPER_DIR/.." && pwd)"
cd "$E2E_DIR"

run_and_pause() {
  local title="$1"
  shift
  echo "============================================================"
  echo "  $title"
  echo "  Dir: $E2E_DIR"
  echo "============================================================"
  echo ""
  "$@"
  local status=$?
  echo ""
  echo "============================================================"
  if [ "$status" -eq 0 ]; then
    echo "  ✅ เสร็จสิ้น (Exit Code: 0)"
  else
    echo "  ❌ พบข้อผิดพลาด (Exit Code: $status)"
  fi
  echo "============================================================"
  printf "\nกด Enter เพื่อปิดหน้าต่างนี้..."
  read -r _
  exit "$status"
}

run_screen_all() {
  local screen_dir="$1"
  local screen_name
  screen_name="$(basename "$screen_dir")"
  local rel_target="Cashier/$screen_name/"
  local report_html="$screen_dir/report/index.html"

  echo "============================================================"
  echo "  MFA Cashier E2E — $screen_name (Run All)"
  echo "  Target: $rel_target"
  echo "============================================================"
  echo ""

  npx playwright test "$rel_target" --headed
  local status=$?

  echo ""
  echo "============================================================"
  if [ "$status" -eq 0 ]; then
    echo "  ✅ ทดสอบผ่านทั้งหมด (Exit Code: 0)"
  else
    echo "  ❌ มีเคสไม่ผ่าน (Exit Code: $status)"
  fi
  if [ -f "$report_html" ]; then
    echo "  📄 Report : $report_html"
    echo "  🎬 Video  : $screen_dir/report/video/"
    if [ "${E2E_GUI_MODE:-0}" != "1" ]; then
      open "$report_html" >/dev/null 2>&1 || true
    fi
  fi
  echo "============================================================"
  if [ "${E2E_GUI_MODE:-0}" != "1" ]; then
    printf "\nกด Enter เพื่อปิดหน้าต่างนี้..."
    read -r _
  fi
  exit "$status"
}
