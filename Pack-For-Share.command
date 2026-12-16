#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="${ROOT_DIR}/dist"
STAMP="$(date +%Y%m%d-%H%M)"
PKG_NAME="E2E-Test-Runner"
APP_VERSION="$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('${ROOT_DIR}/package.json','utf8')).version||'2.0.0')}catch{console.log('2.0.0')}" 2>/dev/null || echo "2.0.0")"
INCLUDE_NODE_MODULES="${INCLUDE_NODE_MODULES:-0}"

if [ "${1:-}" = "--with-node-modules" ]; then
  INCLUDE_NODE_MODULES=1
elif [ "${1:-}" != "--light" ] && [ -t 0 ]; then
  echo "============================================================"
  echo "  Pack E2E Test Runner เป็นไฟล์ .zip สำหรับส่งต่อ"
  echo "============================================================"
  echo "  [1] แบบเบา (แนะนำ ~50-100 KB) — ใช้ได้ทั้ง Mac M/Intel และ Windows"
  echo "      (เครื่องปลายทางดับเบิลคลิกครั้งแรกจะ npm install อัตโนมัติ ใช้ Chrome ในเครื่อง)"
  echo "  [2] รวม node_modules (~28 MB) — สำหรับ Mac Apple Silicon (M1-M4) ไม่ต้องรอ npm install"
  echo ""
  printf "เลือกแบบที่ต้องการ [1/2] (ค่าเริ่มต้น 1): "
  read -r choice || choice="1"
  if [ "$choice" = "2" ]; then
    INCLUDE_NODE_MODULES=1
  fi
fi

SUFFIX="light"
if [ "$INCLUDE_NODE_MODULES" = "1" ]; then
  SUFFIX="mac-arm64-full"
fi

STAGE_PARENT="$(mktemp -d)"
STAGE_DIR="${STAGE_PARENT}/${PKG_NAME}"
mkdir -p "$STAGE_DIR" "$DIST_DIR"

trap 'rm -rf "$STAGE_PARENT"' EXIT

# ไฟล์แกนหลักของระบบ GUI + Playwright (ไม่นำ .env และ auth cookies ไปด้วยเพื่อความปลอดภัย)
for item in \
  gui \
  helpers \
  playwright.config.ts \
  package.json \
  package-lock.json \
  .env.example \
  .gitignore \
  E2E-Test-Runner-macOS.command \
  E2E-Test-Runner-Windows.bat \
  README-DD.md
do
  if [ -e "${ROOT_DIR}/${item}" ]; then
    cp -R "${ROOT_DIR}/${item}" "${STAGE_DIR}/"
  fi
done

# ล้างไฟล์ที่ไม่ควรติดไปใน gui
rm -f "${STAGE_DIR}/gui/registry.json"

# คัดลอกโฟลเดอร์โปรเจกต์ทั้งหมด (เอาเฉพาะ .spec.ts และ auth.setup.ts ไม่เอา report/video/.env)
for proj_path in "${ROOT_DIR}"/*/; do
  [ -d "$proj_path" ] || continue
  proj_name="$(basename "$proj_path")"
  case "$proj_name" in
    node_modules|helpers|gui|playwright|test-results|playwright-report|reports|dist|runtime|skills|.git)
      continue
      ;;
  esac

  mkdir -p "${STAGE_DIR}/${proj_name}"
  # auth.setup.ts ถ้ามี
  if [ -f "${proj_path}/auth.setup.ts" ]; then
    cp "${proj_path}/auth.setup.ts" "${STAGE_DIR}/${proj_name}/"
  fi
  # คัดลอกโฟลเดอร์หน้าจอ (เฉพาะไฟล์ .spec.ts / .spec.js)
  for screen_path in "${proj_path}"/*/; do
    [ -d "$screen_path" ] || continue
    screen_name="$(basename "$screen_path")"
    [ "$screen_name" = "report" ] && continue
    shopt -s nullglob
    specs=("${screen_path}"/*.spec.ts "${screen_path}"/*.spec.js "${screen_path}"/*.spec.mjs)
    shopt -u nullglob
    if [ ${#specs[@]} -gt 0 ]; then
      mkdir -p "${STAGE_DIR}/${proj_name}/${screen_name}"
      cp "${specs[@]}" "${STAGE_DIR}/${proj_name}/${screen_name}/"
    fi
  done
done

# ถ้าเลือกแบบรวม node_modules
if [ "$INCLUDE_NODE_MODULES" = "1" ] && [ -d "${ROOT_DIR}/node_modules" ]; then
  echo "📦 กำลังรวม node_modules..."
  cp -R "${ROOT_DIR}/node_modules" "${STAGE_DIR}/"
fi

# ลบ .DS_Store ทั้งหมดและตั้งสิทธิ์รันไฟล์ .command
find "$STAGE_DIR" -name ".DS_Store" -delete
chmod +x "${STAGE_DIR}/E2E-Test-Runner-macOS.command"
[ -f "${STAGE_DIR}/helpers/_run.sh" ] && chmod +x "${STAGE_DIR}/helpers/_run.sh"

if [ "$INCLUDE_NODE_MODULES" = "1" ]; then
  ZIP_PATH="${DIST_DIR}/${PKG_NAME}-v${APP_VERSION}-${SUFFIX}-${STAMP}.zip"
else
  ZIP_PATH="${DIST_DIR}/${PKG_NAME}-v${APP_VERSION}-${STAMP}.zip"
fi
rm -f "$ZIP_PATH"

(cd "$STAGE_PARENT" && zip -rq "$ZIP_PATH" "$PKG_NAME")

ZIP_SIZE="$(du -sh "$ZIP_PATH" | awk '{print $1}')"
echo ""
echo "============================================================"
echo "  ✅ แพ็คไฟล์ .zip สำเร็จ! (v${APP_VERSION})"
echo "  ไฟล์ : $ZIP_PATH"
echo "  ขนาด : $ZIP_SIZE"
echo "  ใช้ได้ทั้งลงเครื่องใหม่ และอัปเดตเวอร์ชันเดิมผ่านปุ่ม 'v... • อัปเดต' ในแอพ"
echo "============================================================"

if [ -z "${1:-}" ] && [ -t 0 ]; then
  open -R "$ZIP_PATH" >/dev/null 2>&1 || true
  printf "\nกด Enter เพื่อปิดหน้าต่างนี้..."
  read -r _
fi
