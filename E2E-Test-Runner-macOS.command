#!/usr/bin/env bash
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

LOCAL_NODE_DIR="${ROOT_DIR}/runtime/node"
export PATH="${LOCAL_NODE_DIR}/bin:/opt/homebrew/bin:/usr/local/bin:${HOME}/.volta/bin:${HOME}/.asdf/shims:${PATH}"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1090
  source "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi

PORT="${GUI_PORT:-4310}"
URL="http://127.0.0.1:${PORT}"

echo "============================================================"
echo "  E2E Test Runner (Mac App Mode)"
echo "  Dir : $ROOT_DIR"
echo "  URL : $URL"
echo "============================================================"

# 1. ตรวจสอบ Node.js — หากยังไม่มี ให้ดาวน์โหลด Portable Node.js ให้อัตโนมัติ (ไม่ต้องติดตั้งเอง/ไม่ต้องใช้รหัสแอดมิน)
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "📦 ไม่พบ Node.js ในเครื่อง — กำลังดาวน์โหลด Node.js (Portable) ให้อัตโนมัติ..."
  echo "   (ทำแค่ครั้งแรกครั้งเดียว ใช้เวลาประมาณ 15-30 วินาที)"

  NODE_VER="v22.19.0"
  RAW_ARCH="$(uname -m)"
  if [ "$RAW_ARCH" = "arm64" ]; then
    NODE_ARCH="arm64"
  else
    NODE_ARCH="x64"
  fi

  NODE_URL="https://nodejs.org/dist/${NODE_VER}/node-${NODE_VER}-darwin-${NODE_ARCH}.tar.gz"
  TMP_TAR="$(mktemp /tmp/node-portable.XXXXXX.tar.gz)"

  if ! curl -fL --progress-bar "$NODE_URL" -o "$TMP_TAR"; then
    rm -f "$TMP_TAR"
    echo ""
    echo "❌ ดาวน์โหลด Node.js อัตโนมัติไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต"
    echo "   หรือติดตั้งเองที่: https://nodejs.org"
    printf "\nกด Enter เพื่อปิดหน้าต่างนี้..."
    read -r _
    exit 1
  fi

  mkdir -p "$LOCAL_NODE_DIR"
  if ! tar -xzf "$TMP_TAR" --strip-components=1 -C "$LOCAL_NODE_DIR"; then
    rm -f "$TMP_TAR"
    rm -rf "$LOCAL_NODE_DIR"
    echo "❌ แตกไฟล์ Node.js ไม่สำเร็จ"
    printf "\nกด Enter เพื่อปิดหน้าต่างนี้..."
    read -r _
    exit 1
  fi
  rm -f "$TMP_TAR"
  export PATH="${LOCAL_NODE_DIR}/bin:${PATH}"
  echo "✅ เตรียม Node.js $(node -v) เรียบร้อยแล้ว!"
fi

# 2. ติดตั้ง Dependencies อัตโนมัติครั้งแรก (ไม่ต้องโหลดเบราว์เซอร์ 377MB หากมี Google Chrome)
if [ ! -d "${ROOT_DIR}/node_modules/@playwright" ]; then
  echo ""
  echo "📦 กำลังติดตั้งเครื่องมือครั้งแรก (ใช้เวลาประมาณ 10-20 วินาที)..."
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --no-audit --no-fund
  if [ $? -ne 0 ]; then
    echo "❌ ติดตั้ง npm install ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่"
    printf "\nกด Enter เพื่อปิดหน้าต่างนี้..."
    read -r _
    exit 1
  fi
fi

# 3. ตรวจสอบ Google Chrome (หากไม่มี Chrome เลย จะโหลด Chromium ให้เองอัตโนมัติ)
CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
if [ ! -x "$CHROME_BIN" ]; then
  PW_CHROME="$(find "$HOME/Library/Caches/ms-playwright" -maxdepth 4 -name "Google Chrome for Testing" -type f 2>/dev/null | head -n 1 || true)"
  if [ -z "$PW_CHROME" ]; then
    echo ""
    echo "🌐 ไม่พบ Google Chrome ในเครื่อง กำลังติดตั้ง Playwright Chromium อัตโนมัติ..."
    npx playwright install chromium
  fi
fi

# 3.5 ติดตั้ง Playwright ffmpeg (ขนาดเล็ก ~3 MB) สำหรับบันทึกวิดีโอการทดสอบ
if ! ls -d "$HOME/Library/Caches/ms-playwright"/ffmpeg-* >/dev/null 2>&1; then
  echo ""
  echo "🎬 กำลังเตรียมตัวบันทึกวิดีโอ Playwright (ขนาดเล็ก ~3 MB)..."
  npx playwright install ffmpeg
fi

# 4. สร้างไฟล์ .env เริ่มต้นหากยังไม่มี
if [ ! -f "${ROOT_DIR}/.env" ] && [ -f "${ROOT_DIR}/.env.example" ]; then
  cp "${ROOT_DIR}/.env.example" "${ROOT_DIR}/.env"
fi

# 4.5 ตั้งไอคอนแอพให้ไฟล์เข้าโปรแกรมใน Finder (ทำงานเงียบๆ ไม่หน่วงเวลา)
if [ -f "${ROOT_DIR}/gui/icon.png" ]; then
  osascript -l JavaScript -e '
    ObjC.import("AppKit");
    function run(argv) {
      var img = $.NSImage.alloc.initWithContentsOfFile(argv[0]);
      if (img && !img.isNil()) {
        $.NSWorkspace.sharedWorkspace.setIconForFileOptions(img, argv[1], 0);
      }
    }
  ' "${ROOT_DIR}/gui/icon.png" "${ROOT_DIR}/E2E-Test-Runner-macOS.command" >/dev/null 2>&1 &
fi

# 5. สตาร์ทเซิร์ฟเวอร์ GUI หากยังไม่รัน
if ! curl -sf "${URL}/api/health" >/dev/null 2>&1; then
  echo "⏳ กำลังเปิดเซิร์ฟเวอร์ GUI..."
  nohup node "${ROOT_DIR}/gui/server.mjs" >/tmp/e2e-test-runner-gui.log 2>&1 </dev/null &
  disown || true

  READY=0
  for _ in $(seq 1 30); do
    if curl -sf "${URL}/api/health" >/dev/null 2>&1; then
      READY=1
      break
    fi
    sleep 0.2
  done

  if [ "$READY" -ne 1 ]; then
    echo "❌ เปิดเซิร์ฟเวอร์ไม่สำเร็จ ดูรายละเอียดที่ /tmp/e2e-test-runner-gui.log"
    cat /tmp/e2e-test-runner-gui.log
    printf "\nกด Enter เพื่อปิดหน้าต่างนี้..."
    read -r _
    exit 1
  fi
fi

echo "✅ พร้อมใช้งาน กำลังเปิดหน้าต่างแอพ..."

if [ -x "$CHROME_BIN" ]; then
  nohup "$CHROME_BIN" --app="$URL" --window-size=1380,860 >/dev/null 2>&1 </dev/null &
  disown || true
else
  PW_CHROME="$(find "$HOME/Library/Caches/ms-playwright" -maxdepth 4 -name "Google Chrome for Testing" -type f 2>/dev/null | head -n 1 || true)"
  if [ -n "$PW_CHROME" ] && [ -x "$PW_CHROME" ]; then
    nohup "$PW_CHROME" --app="$URL" --window-size=1380,860 >/dev/null 2>&1 </dev/null &
    disown || true
  else
    open "$URL"
  fi
fi

sleep 0.5
echo "🚀 เปิดหน้าต่าง E2E Test Runner แล้ว (สามารถปิดหน้าต่าง Terminal นี้ได้เลย)"
