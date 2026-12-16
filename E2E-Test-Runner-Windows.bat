@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
cd /d "%ROOT_DIR%"

set "LOCAL_NODE_DIR=%ROOT_DIR%\runtime\node"
if exist "%LOCAL_NODE_DIR%\node.exe" (
  set "PATH=%LOCAL_NODE_DIR%;%PATH%"
)

set "PORT=4310"
set "URL=http://127.0.0.1:%PORT%"

echo ============================================================
echo   E2E Test Runner (Windows App Mode)
echo   Dir : %ROOT_DIR%
echo   URL : %URL%
echo ============================================================

:: 1. ตรวจสอบ Node.js — หากยังไม่มี ให้ดาวน์โหลด Portable Node.js ให้อัตโนมัติ (ไม่ต้องติดตั้งเอง)
set "NODE_VER=v22.19.0"
if /I "%PROCESSOR_ARCHITECTURE%"=="ARM64" (
  set "NODE_ARCH=win-arm64"
) else (
  set "NODE_ARCH=win-x64"
)
set "NODE_URL=https://nodejs.org/dist/%NODE_VER%/node-%NODE_VER%-%NODE_ARCH%.zip"

where node >nul 2>&1
if errorlevel 1 (
  echo.
  echo [INFO] ไม่พบ Node.js ในเครื่อง — กำลังดาวน์โหลด Node.js ^(Portable^) ให้อัตโนมัติ...
  echo        ^(ทำแค่ครั้งแรกครั้งเดียว ใช้เวลาประมาณ 15-30 วินาที^)

  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$ProgressPreference='SilentlyContinue';" ^
    "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;" ^
    "$runtimeDir = Join-Path $env:ROOT_DIR 'runtime';" ^
    "$tmpDir = Join-Path $runtimeDir '_tmp_node';" ^
    "$zipFile = Join-Path $runtimeDir '_node.zip';" ^
    "$destDir = $env:LOCAL_NODE_DIR;" ^
    "New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null;" ^
    "try {" ^
    "  Invoke-WebRequest -Uri $env:NODE_URL -OutFile $zipFile -UseBasicParsing;" ^
    "  if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force };" ^
    "  Expand-Archive -Path $zipFile -DestinationPath $tmpDir -Force;" ^
    "  $inner = Get-ChildItem -Path $tmpDir -Directory | Select-Object -First 1;" ^
    "  if (Test-Path $destDir) { Remove-Item $destDir -Recurse -Force };" ^
    "  Move-Item -Path $inner.FullName -Destination $destDir;" ^
    "} finally {" ^
    "  Remove-Item $zipFile -Force -ErrorAction SilentlyContinue;" ^
    "  Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue;" ^
    "}"

  if not exist "%LOCAL_NODE_DIR%\node.exe" (
    echo.
    echo [ERROR] ดาวน์โหลด Node.js อัตโนมัติไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต
    echo         หรือติดตั้งเองที่: https://nodejs.org
    pause
    exit /b 1
  )

  set "PATH=!LOCAL_NODE_DIR!;!PATH!"
  echo [OK] เตรียม Node.js เรียบร้อยแล้ว!
)

:: หา path จริงของ node.exe สำหรับเปิดเซิร์ฟเวอร์แบบแยกหน้าต่าง
if exist "%LOCAL_NODE_DIR%\node.exe" (
  set "NODE_EXE=%LOCAL_NODE_DIR%\node.exe"
) else (
  for /f "delims=" %%N in ('where node') do (
    if not defined NODE_EXE set "NODE_EXE=%%N"
  )
)

:: 2. ติดตั้ง Dependencies อัตโนมัติครั้งแรก (ข้ามการโหลด Chromium 377MB หากมี Google Chrome)
if not exist "%ROOT_DIR%\node_modules\@playwright" (
  echo.
  echo [INFO] กำลังติดตั้งเครื่องมือครั้งแรก ^(ใช้เวลาประมาณ 15-30 วินาที^)...
  set "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1"
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ERROR] npm install ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่
    pause
    exit /b 1
  )
)

:: 3. ตรวจสอบ Google Chrome (หากไม่มี Chrome เลย จะโหลด Playwright Chromium ให้อัตโนมัติ)
set "CHROME_EXE="
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" set "CHROME_EXE=C:\Program Files\Google\Chrome\Application\chrome.exe"
if not defined CHROME_EXE if exist "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" set "CHROME_EXE=C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
if not defined CHROME_EXE if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "CHROME_EXE=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"

if not defined CHROME_EXE (
  dir /b /ad "%LOCALAPPDATA%\ms-playwright\chromium-*" >nul 2>&1
  if errorlevel 1 (
    echo.
    echo [INFO] ไม่พบ Google Chrome ในเครื่อง กำลังติดตั้ง Playwright Chromium อัตโนมัติ...
    call npx playwright install chromium
  )
)

:: 3.5 ติดตั้ง Playwright ffmpeg (ขนาดเล็ก ~3 MB) สำหรับบันทึกวิดีโอการทดสอบ
dir /b /ad "%LOCALAPPDATA%\ms-playwright\ffmpeg-*" >nul 2>&1
if errorlevel 1 (
  echo.
  echo [INFO] กำลังเตรียมตัวบันทึกวิดีโอ Playwright ^(ขนาดเล็ก ~3 MB^)...
  call npx playwright install ffmpeg
)

:: 4. สร้างไฟล์ .env เริ่มต้นหากยังไม่มี
if not exist "%ROOT_DIR%\.env" (
  if exist "%ROOT_DIR%\.env.example" copy "%ROOT_DIR%\.env.example" "%ROOT_DIR%\.env" >nul
)

:: 4.5 สร้างทางลัดพร้อมไอคอนแอพ (E2E Test Runner.lnk) ในโฟลเดอร์ให้อัตโนมัติ (ทำครั้งเดียว)
if exist "%ROOT_DIR%\gui\icon.ico" (
  if not exist "%ROOT_DIR%\E2E Test Runner.lnk" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "$ws = New-Object -ComObject WScript.Shell;" ^
      "$sc = $ws.CreateShortcut((Join-Path $env:ROOT_DIR 'E2E Test Runner.lnk'));" ^
      "$sc.TargetPath = Join-Path $env:ROOT_DIR 'E2E-Test-Runner-Windows.bat';" ^
      "$sc.WorkingDirectory = $env:ROOT_DIR;" ^
      "$sc.IconLocation = (Join-Path $env:ROOT_DIR 'gui\icon.ico') + ',0';" ^
      "$sc.Description = 'E2E Test Runner';" ^
      "$sc.Save()" >nul 2>&1
  )
)

:: 5. สตาร์ทเซิร์ฟเวอร์ GUI หากยังไม่รัน (เปิดแยกหน้าต่างแบบซ่อน เพื่อไม่ให้ดับเมื่อปิดหน้าต่าง CMD)
curl -sf "%URL%/api/health" >nul 2>&1
if errorlevel 1 (
  echo [INFO] กำลังเปิดเซิร์ฟเวอร์ GUI...
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$srv = Join-Path $env:ROOT_DIR 'gui\server.mjs';" ^
    "$outLog = Join-Path $env:TEMP 'e2e-test-runner-gui.log';" ^
    "$errLog = Join-Path $env:TEMP 'e2e-test-runner-gui.err.log';" ^
    "Start-Process -FilePath $env:NODE_EXE -ArgumentList @('\"' + $srv + '\"') -WorkingDirectory $env:ROOT_DIR -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog"

  set "READY=0"
  for /L %%i in (1,1,25) do (
    if "!READY!"=="0" (
      curl -sf "%URL%/api/health" >nul 2>&1
      if not errorlevel 1 (
        set "READY=1"
      ) else (
        ping -n 1 -w 300 127.0.0.1 >nul
      )
    )
  )

  if "!READY!"=="0" (
    echo [ERROR] เปิดเซิร์ฟเวอร์ไม่สำเร็จ ดูรายละเอียดที่ %TEMP%\e2e-test-runner-gui.err.log
    if exist "%TEMP%\e2e-test-runner-gui.err.log" type "%TEMP%\e2e-test-runner-gui.err.log"
    if exist "%TEMP%\e2e-test-runner-gui.log" type "%TEMP%\e2e-test-runner-gui.log"
    pause
    exit /b 1
  )
)

echo [OK] พร้อมใช้งาน กำลังเปิดหน้าต่างแอพ...

if defined CHROME_EXE (
  start "" "%CHROME_EXE%" --app="%URL%" --window-size=1380,860
) else (
  start "" "%URL%"
)

echo เปิดหน้าต่าง E2E Test Runner แล้ว!
timeout /t 2 /nobreak >nul
