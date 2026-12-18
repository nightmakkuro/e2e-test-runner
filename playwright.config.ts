import { defineConfig } from '@playwright/test';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

const PROJECT_NAME = process.env.TEST_PROJECT || 'Cashier';
const projectDir = path.resolve(__dirname, PROJECT_NAME);

// โหลดค่า .env หลัก แล้วให้ .env ประจำโปรเจกต์ (ถ้ามี) เขียนทับได้
dotenv.config({ path: path.resolve(__dirname, '.env') });
const projectEnvPath = path.join(projectDir, '.env');
if (fs.existsSync(projectEnvPath)) {
  dotenv.config({ path: projectEnvPath, override: true });
}

function hasSystemChrome(): boolean {
  if (process.env.USE_PLAYWRIGHT_CHROMIUM === 'true') return false;
  if (process.platform === 'darwin') {
    return fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  }
  if (process.platform === 'win32') {
    return (
      fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe') ||
      fs.existsSync('C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe') ||
      fs.existsSync(
        path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')
      )
    );
  }
  return fs.existsSync('/usr/bin/google-chrome') || fs.existsSync('/usr/bin/google-chrome-stable');
}

const useSystemChrome = hasSystemChrome();

const authFile =
  PROJECT_NAME === 'Cashier'
    ? path.resolve(__dirname, 'playwright/.auth/user.json')
    : path.resolve(__dirname, `playwright/.auth/${PROJECT_NAME.toLowerCase()}.json`);

const hasAuthSetup = fs.existsSync(path.join(projectDir, 'auth.setup.ts'));

const browserUse = {
  browserName: 'chromium' as const,
  ...(useSystemChrome ? { channel: 'chrome' as const } : {}),
};

const projects = hasAuthSetup
  ? [
      {
        name: 'setup',
        testMatch: /.*\.setup\.ts/,
        use: {
          ...browserUse,
          video: 'off' as const,
        },
      },
      {
        name: 'chromium',
        use: {
          ...browserUse,
          storageState: authFile,
        },
        dependencies: ['setup'],
      },
    ]
  : [
      {
        name: 'chromium',
        use: browserUse,
      },
    ];

export default defineConfig({
  testDir: `./${PROJECT_NAME}`,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['./helpers/thai-html-reporter.ts', { projectName: PROJECT_NAME, reportSubdir: 'report' }],
  ],
  use: {
    baseURL: (process.env.BASE_URL || 'http://localhost:8080')
      .trim()
      .replace(/\/login\.xhtml(?:\?.*)?$/i, '')
      .replace(/\/?$/, '/'),
    ignoreHTTPSErrors: true,
    screenshot: 'on',
    trace: 'on',
    video: {
      mode: 'on',
      size: { width: 1600, height: 1000 },
    },
    // ใช้ viewport: null เพื่อให้หน้าเว็บปรับขนาดพอดีกับหน้าต่างเบราว์เซอร์จริง (ไม่ล้นจอ/ไม่ถูกตัดขอบ)
    viewport: null,
    launchOptions: {
      args: ['--start-maximized', '--window-position=0,0', '--window-size=1920,1080'],
    },
  },
  projects,
});
