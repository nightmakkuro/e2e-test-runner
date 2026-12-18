import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let FFMPEG_PATH = null;
try {
  FFMPEG_PATH = require('ffmpeg-static');
} catch {
  FFMPEG_PATH = null;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ROOT_ENV_PATH = path.join(ROOT_DIR, '.env');
const INDEX_HTML_PATH = path.join(__dirname, 'index.html');

const HOST = '127.0.0.1';
const PORT = Number(process.env.GUI_PORT || 4310);

const UPDATE_ALLOWED_ITEMS = [
  'gui',
  'helpers',
  'playwright.config.ts',
  'package.json',
  'package-lock.json',
  '.env.example',
  '.gitignore',
  'E2E-Test-Runner-macOS.command',
  'E2E-Test-Runner-Windows.bat',
  'README-DD.md',
];

function getAppPkg() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  } catch {
    return {};
  }
}

function getAppVersion() {
  return String(getAppPkg().version || '2.0.0');
}

function getUpdateConfig() {
  const pkg = getAppPkg();
  const rootEnv = readEnvFile(ROOT_ENV_PATH);
  return {
    repo: String(rootEnv.UPDATE_REPO || pkg.updateRepo || 'nightmakkuro/e2e-test-runner').trim(),
    branch: String(rootEnv.UPDATE_BRANCH || pkg.updateBranch || 'main').trim(),
    token: String(rootEnv.GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim(),
  };
}

function compareSemver(a, b) {
  const pa = String(a || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

async function checkGitHubUpdate() {
  const currentVersion = getAppVersion();
  const { repo, branch, token } = getUpdateConfig();
  const headers = {
    'User-Agent': `E2E-Test-Runner/${currentVersion}`,
    'Cache-Control': 'no-cache',
  };
  let url = `https://raw.githubusercontent.com/${repo}/${branch}/package.json?t=${Date.now()}`;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers.Accept = 'application/vnd.github.raw+json';
    headers['X-GitHub-Api-Version'] = '2022-11-28';
    url = `https://api.github.com/repos/${repo}/contents/package.json?ref=${encodeURIComponent(branch)}&t=${Date.now()}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) {
      if ((res.status === 404 || res.status === 401 || res.status === 403) && !token) {
        throw new Error('Repo เป็น Private — กรุณากรอก GitHub Token ด้านล่างก่อนตรวจสอบ');
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error('GitHub Token ไม่ถูกต้องหรือไม่มีสิทธิ์อ่าน Repo นี้ (HTTP ' + res.status + ')');
      }
      throw new Error(`ไม่สามารถดึงข้อมูลเวอร์ชันจาก GitHub ได้ (HTTP ${res.status})`);
    }
    const remotePkg = await res.json();
    const latestVersion = String(remotePkg.version || currentVersion);
    return {
      currentVersion,
      latestVersion,
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
      hasToken: Boolean(token),
      repo,
      branch,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function downloadGitHubUpdateZip() {
  const currentVersion = getAppVersion();
  const { repo, branch, token } = getUpdateConfig();
  const headers = { 'User-Agent': `E2E-Test-Runner/${currentVersion}` };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers.Accept = 'application/vnd.github+json';
    headers['X-GitHub-Api-Version'] = '2022-11-28';
  }

  const zipUrl = token
    ? `https://api.github.com/repos/${repo}/zipball/${encodeURIComponent(branch)}`
    : `https://github.com/${repo}/archive/refs/heads/${encodeURIComponent(branch)}.zip`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(zipUrl, { headers, redirect: 'follow', signal: controller.signal });
    if (!res.ok) {
      if ((res.status === 404 || res.status === 401 || res.status === 403) && !token) {
        throw new Error('Repo เป็น Private — กรุณากรอก GitHub Token ด้านล่างก่อนอัปเดต');
      }
      throw new Error(`ดาวน์โหลดแพ็กเกจจาก GitHub ไม่สำเร็จ (HTTP ${res.status})`);
    }
    const arrayBuf = await res.arrayBuffer();
    return Buffer.from(arrayBuf);
  } finally {
    clearTimeout(timer);
  }
}

const IGNORED_ROOT_DIRS = new Set([
  'node_modules',
  'helpers',
  'gui',
  'playwright',
  'test-results',
  'playwright-report',
  'reports',
  'dist',
  'runtime',
  'skills',
  '.git',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
};

// ---------------- Validation & Helpers ----------------

function isSafeSegment(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 80 &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('..') &&
    !name.startsWith('.') &&
    !IGNORED_ROOT_DIRS.has(name)
  );
}

function isSpecFile(filename) {
  return /\.spec\.(ts|js|mjs)$/i.test(filename) && !/\.setup\.(ts|js|mjs)$/i.test(filename);
}

function parseFolderRound(folderName) {
  const m = folderName.match(/^(.+?)__r(\d+)$/i);
  if (m) {
    return { baseId: m[1], round: Number(m[2]) };
  }
  return { baseId: folderName, round: 1 };
}

function inferBaseIdFromFilename(filename) {
  const base = path.basename(filename).replace(/\.spec\.(ts|js|mjs)$/i, '');
  const codeMatch = base.match(/^([a-z]{2,4}\d{4,6})/i);
  if (codeMatch) {
    const code = codeMatch[1].toLowerCase();
    const rest = base.slice(code.length).toLowerCase();
    if (/(?:^|[-_])keep(?:$|[-_])/.test(rest)) return `${code}-keep`;
    if (/(?:^|[-_])delete(?:$|[-_])/.test(rest)) return `${code}-delete`;
    if (/(?:^|[-_])report(?:$|[-_])/.test(rest)) return `${code}-report`;
    if (/(?:^|[-_])process(?:$|[-_])/.test(rest)) return `${code}-process`;
    if (/(?:^|[-_])update(?:$|[-_])/.test(rest)) return `${code}-update`;
    return code;
  }
  return base.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'test';
}

function parseScreenGroupAndMode(baseId) {
  const m = String(baseId || '').match(/^(.+?)-(keep|delete|report|process|update)$/i);
  if (m) {
    return {
      groupCode: m[1].toUpperCase(),
      mode: m[2].toLowerCase(),
    };
  }
  return {
    groupCode: String(baseId || '').toUpperCase(),
    mode: 'general',
  };
}

function cleanGroupTitle(title, groupCode) {
  let t = String(title || '').trim();
  const escaped = String(groupCode || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (escaped) {
    t = t.replace(new RegExp(`^${escaped}\\s*[:\\-]\\s*`, 'i'), '');
  }
  t = t.replace(/\s*\((?:CRUD\s*)?แบบ(?:ไม่)?ลบข้อมูล\)/gi, '');
  t = t.replace(/\s*\[(?:ไม่)?ลบข้อมูล\]/gi, '');
  t = t.replace(/\s*\(รอบที่\s*\d+\)/gi, '');
  return t.trim() || groupCode;
}

function readRunHistory(dir, summary) {
  const histPath = path.join(dir, 'report', 'run-history.json');
  if (fs.existsSync(histPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(histPath, 'utf8'));
      if (parsed && typeof parsed.runCount === 'number') {
        return {
          runCount: parsed.runCount,
          runs: Array.isArray(parsed.runs) ? parsed.runs.slice(0, 15) : [],
        };
      }
    } catch {
      // ignore corrupted history
    }
  }
  if (summary) {
    return {
      runCount: 1,
      runs: [
        {
          atThai: summary.generatedAtThai || '-',
          status: summary.failed > 0 ? 'failed' : 'passed',
          passed: summary.passed ?? 0,
          failed: summary.failed ?? 0,
          total: summary.total ?? 0,
          durationMs: summary.totalDurationMs ?? 0,
        },
      ],
    };
  }
  return { runCount: 0, runs: [] };
}

function recordRunHistory(dir, exitCode, stopped) {
  try {
    const reportDir = path.join(dir, 'report');
    fs.mkdirSync(reportDir, { recursive: true });
    const summaryPath = path.join(reportDir, 'summary.json');
    let summary = null;
    if (fs.existsSync(summaryPath)) {
      try {
        summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
      } catch {
        summary = null;
      }
    }
    const histPath = path.join(reportDir, 'run-history.json');
    let existing = { runCount: 0, runs: [] };
    if (fs.existsSync(histPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(histPath, 'utf8'));
        if (parsed && typeof parsed.runCount === 'number') {
          existing = {
            runCount: parsed.runCount,
            runs: Array.isArray(parsed.runs) ? parsed.runs : [],
          };
        }
      } catch {
        // ignore
      }
    }
    const nowThai = new Date().toLocaleString('th-TH', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    const entry = {
      at: new Date().toISOString(),
      atThai: (summary && summary.generatedAtThai) || nowThai,
      status: stopped ? 'stopped' : exitCode === 0 ? 'passed' : 'failed',
      passed: summary ? summary.passed ?? 0 : 0,
      failed: summary ? summary.failed ?? 0 : exitCode === 0 ? 0 : 1,
      total: summary ? summary.total ?? 0 : 0,
      durationMs: summary ? summary.totalDurationMs ?? 0 : 0,
    };
    const next = {
      runCount: existing.runCount + 1,
      runs: [entry, ...existing.runs].slice(0, 20),
    };
    fs.writeFileSync(histPath, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // ignore history write errors
  }
}

function inferScreenTitle(dir, specFiles, baseId) {
  for (const file of specFiles) {
    try {
      const content = fs.readFileSync(path.join(dir, file), 'utf8');
      const m = content.match(/test\.describe\(\s*['"`]([^'"`]+)['"`]/);
      if (m && m[1]) return m[1].trim();
    } catch {
      // ignore
    }
  }
  return baseId.toUpperCase();
}

// ---------------- .env Settings ----------------

function readEnvFile(envPath) {
  const values = {};
  if (!fs.existsSync(envPath)) return values;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    values[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return values;
}

function getSafeSettings(projectName) {
  const rootEnv = readEnvFile(ROOT_ENV_PATH);
  const projectEnv =
    projectName && isSafeSegment(projectName)
      ? readEnvFile(path.join(ROOT_DIR, projectName, '.env'))
      : {};
  const merged = { ...rootEnv, ...projectEnv };
  return {
    baseUrl: merged.BASE_URL || '',
    testUser: merged.TEST_USER || '',
    presentationMode: (rootEnv.PRESENTATION_MODE || 'true').toLowerCase() !== 'false',
  };
}

function updateGithubToken(token) {
  const clean = String(token || '').trim();
  let content = fs.existsSync(ROOT_ENV_PATH) ? fs.readFileSync(ROOT_ENV_PATH, 'utf8') : '';
  if (clean) {
    if (/^GITHUB_TOKEN=/m.test(content)) {
      content = content.replace(/^GITHUB_TOKEN=.*$/m, `GITHUB_TOKEN=${clean}`);
    } else {
      content = `${content.trimEnd()}\nGITHUB_TOKEN=${clean}\n`;
    }
  } else {
    content = content.replace(/^GITHUB_TOKEN=.*\r?\n?/gm, '');
  }
  fs.writeFileSync(ROOT_ENV_PATH, content.replace(/^\n+/, ''), 'utf8');
  return { hasToken: Boolean(clean) };
}

function updatePresentationMode(enabled) {
  const val = enabled ? 'true' : 'false';
  let content = fs.existsSync(ROOT_ENV_PATH) ? fs.readFileSync(ROOT_ENV_PATH, 'utf8') : '';
  if (/^PRESENTATION_MODE=/m.test(content)) {
    content = content.replace(/^PRESENTATION_MODE=.*$/m, `PRESENTATION_MODE=${val}`);
  } else {
    content = `${content.trimEnd()}\nPRESENTATION_MODE=${val}\n`;
  }
  fs.writeFileSync(ROOT_ENV_PATH, content, 'utf8');
  return getSafeSettings();
}

// ---------------- Projects Discovery ----------------

function getAllProjects() {
  const dirents = fs.readdirSync(ROOT_DIR, { withFileTypes: true });
  const projects = [];
  for (const d of dirents) {
    if (!d.isDirectory() || !isSafeSegment(d.name)) continue;
    const projectDir = path.join(ROOT_DIR, d.name);
    const screens = getProjectScreens(d.name);
    const groupCount = new Set(screens.map((s) => s.groupCode)).size;
    const settings = getSafeSettings(d.name);
    projects.push({
      name: d.name,
      dir: projectDir,
      groupCount,
      screenCount: screens.length,
      baseUrl: settings.baseUrl,
      testUser: settings.testUser,
    });
  }
  return projects.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

function sanitizeBaseUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  u = u.replace(/\/login\.xhtml(?:\?.*)?$/i, '');
  u = u.replace(/\/+$/, '');
  return u;
}

function ensureProjectAuthSetup(projectName) {
  if (!isSafeSegment(projectName)) return;
  const projectDir = path.join(ROOT_DIR, projectName);
  if (!fs.existsSync(projectDir)) return;
  const authSetupPath = path.join(projectDir, 'auth.setup.ts');
  if (fs.existsSync(authSetupPath)) return;

  const settings = getSafeSettings(projectName);
  if (!settings.testUser) return;

  const template = `import { test as setup } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { login } from '../helpers/primefaces';

const PROJECT_NAME = process.env.TEST_PROJECT || path.basename(__dirname);
const authFile =
  PROJECT_NAME === 'Cashier'
    ? path.resolve(__dirname, '../playwright/.auth/user.json')
    : path.resolve(__dirname, \`../playwright/.auth/\${PROJECT_NAME.toLowerCase()}.json\`);
const TEST_USER = process.env.TEST_USER || '';
const TEST_PASS = process.env.TEST_PASS || '';

setup('authenticate once for all tests', async ({ page }) => {
  fs.mkdirSync(path.dirname(authFile), { recursive: true });
  if (!TEST_USER || !TEST_PASS) {
    fs.writeFileSync(authFile, JSON.stringify({ cookies: [], origins: [] }, null, 2));
    setup.skip(true, 'กรุณาตั้งค่า TEST_USER และ TEST_PASS ก่อนรัน');
    return;
  }

  await login(page, TEST_USER, TEST_PASS);
  await page.context().storageState({ path: authFile });
});
`;
  fs.writeFileSync(authSetupPath, template, 'utf8');
}

function createProject({ name, baseUrl, testUser, testPass }) {
  const cleanName = String(name || '').trim();
  if (!/^[a-zA-Z0-9ก-๙ _-]{1,40}$/.test(cleanName) || !isSafeSegment(cleanName)) {
    throw new Error('ชื่อโปรเจกต์ไม่ถูกต้อง (ใช้ตัวอักษร ตัวเลข _ หรือ - ได้เท่านั้น)');
  }
  const projectDir = path.join(ROOT_DIR, cleanName);
  if (fs.existsSync(projectDir)) {
    throw new Error(`มีโปรเจกต์ "${cleanName}" อยู่แล้ว`);
  }
  fs.mkdirSync(projectDir, { recursive: true });

  const envLines = [];
  const cleanUrl = sanitizeBaseUrl(baseUrl);
  if (cleanUrl) envLines.push(`BASE_URL=${cleanUrl}`);
  if (testUser && String(testUser).trim()) envLines.push(`TEST_USER=${String(testUser).trim()}`);
  if (testPass && String(testPass).trim()) envLines.push(`TEST_PASS=${String(testPass).trim()}`);
  if (envLines.length > 0) {
    fs.writeFileSync(path.join(projectDir, '.env'), `${envLines.join('\n')}\n`, 'utf8');
  }
  ensureProjectAuthSetup(cleanName);

  return { name: cleanName, dir: projectDir };
}

function updateProject({ currentName, newName, baseUrl, testUser, testPass }) {
  if (!isSafeSegment(currentName)) {
    throw new Error('ชื่อโปรเจกต์เดิมไม่ถูกต้อง');
  }
  const currentDir = path.join(ROOT_DIR, currentName);
  if (!fs.existsSync(currentDir) || !fs.statSync(currentDir).isDirectory()) {
    throw new Error(`ไม่พบโปรเจกต์ "${currentName}"`);
  }

  if (runnerState.running && runnerState.currentUid?.startsWith(`${currentName}/`)) {
    throw new Error('ไม่สามารถแก้ไขโปรเจกต์ที่กำลังรันทดสอบอยู่ได้ กรุณากดหยุดก่อน');
  }

  const targetName = String(newName || currentName).trim();
  if (!/^[a-zA-Z0-9ก-๙ _-]{1,40}$/.test(targetName) || !isSafeSegment(targetName)) {
    throw new Error('ชื่อโปรเจกต์ใหม่ไม่ถูกต้อง (ใช้ตัวอักษร ตัวเลข _ หรือ - ได้เท่านั้น)');
  }

  let targetDir = currentDir;
  if (targetName !== currentName) {
    targetDir = path.join(ROOT_DIR, targetName);
    if (fs.existsSync(targetDir)) {
      throw new Error(`มีโปรเจกต์ "${targetName}" อยู่แล้ว`);
    }
    fs.renameSync(currentDir, targetDir);
  }

  const envPath = path.join(targetDir, '.env');
  const existingEnv = readEnvFile(envPath);
  const nextEnv = { ...existingEnv };

  if (baseUrl !== undefined) {
    const cleanUrl = sanitizeBaseUrl(baseUrl);
    if (cleanUrl) nextEnv.BASE_URL = cleanUrl;
    else delete nextEnv.BASE_URL;
  }
  if (testUser !== undefined) {
    const cleanUser = String(testUser).trim();
    if (cleanUser) nextEnv.TEST_USER = cleanUser;
    else delete nextEnv.TEST_USER;
  }
  if (testPass !== undefined && String(testPass).trim() !== '') {
    nextEnv.TEST_PASS = String(testPass).trim();
  }

  const entries = Object.entries(nextEnv);
  if (entries.length > 0) {
    const content = entries.map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
    fs.writeFileSync(envPath, content, 'utf8');
  } else if (fs.existsSync(envPath)) {
    fs.rmSync(envPath, { force: true });
  }
  ensureProjectAuthSetup(targetName);

  return { name: targetName, dir: targetDir };
}

function deleteProject(projectName) {
  if (!isSafeSegment(projectName)) {
    throw new Error('ไม่อนุญาตให้ลบโฟลเดอร์นี้');
  }
  if (runnerState.running && runnerState.currentUid?.startsWith(`${projectName}/`)) {
    throw new Error('ไม่สามารถลบโปรเจกต์ที่กำลังรันทดสอบอยู่ได้ กรุณากดหยุดก่อน');
  }
  const projectDir = path.resolve(ROOT_DIR, projectName);
  const allowedParent = path.resolve(ROOT_DIR) + path.sep;
  if (!projectDir.startsWith(allowedParent) || !fs.existsSync(projectDir)) {
    throw new Error(`ไม่พบโปรเจกต์ "${projectName}"`);
  }
  fs.rmSync(projectDir, { recursive: true, force: true });
  return { name: projectName };
}

// ---------------- Video Merging & Screen Inspection ----------------

function ensureMergedVideo(videoDir, folderName) {
  if (!fs.existsSync(videoDir)) return null;
  const mergedName = `${folderName}-all.webm`;
  const mergedPath = path.join(videoDir, mergedName);

  const clips = fs
    .readdirSync(videoDir)
    .filter((f) => /\.webm$/i.test(f) && f !== mergedName)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (clips.length === 0) {
    return fs.existsSync(mergedPath) ? mergedName : null;
  }

  let needsMerge = !fs.existsSync(mergedPath);
  if (!needsMerge) {
    const mergedMtime = fs.statSync(mergedPath).mtimeMs;
    for (const c of clips) {
      if (fs.statSync(path.join(videoDir, c)).mtimeMs > mergedMtime) {
        needsMerge = true;
        break;
      }
    }
  }

  if (needsMerge) {
    try {
      if (clips.length === 1) {
        fs.copyFileSync(path.join(videoDir, clips[0]), mergedPath);
      } else if (FFMPEG_PATH && fs.existsSync(FFMPEG_PATH)) {
        const listFile = path.join(videoDir, '.concat-list.txt');
        const content = clips
          .map((c) => `file '${path.join(videoDir, c).replace(/'/g, "'\\''")}'`)
          .join('\n');
        fs.writeFileSync(listFile, content, 'utf8');
        try {
          execFileSync(
            FFMPEG_PATH,
            ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', mergedPath],
            { stdio: 'ignore' }
          );
        } finally {
          fs.rmSync(listFile, { force: true });
        }
      }
    } catch {
      // fallback if merge fails
    }
  }

  return fs.existsSync(mergedPath) ? mergedName : null;
}

function inspectScreenFolder(projectName, folderName) {
  const dir = path.join(ROOT_DIR, projectName, folderName);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;

  const specFiles = fs
    .readdirSync(dir)
    .filter((f) => isSpecFile(f))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (specFiles.length === 0) return null;

  const { baseId, round } = parseFolderRound(folderName);
  const reportDir = path.join(dir, 'report');
  const reportHtml = path.join(reportDir, 'index.html');
  const summaryPath = path.join(reportDir, 'summary.json');
  const videoDir = path.join(reportDir, 'video');
  const imagesDir = path.join(reportDir, 'images');

  let summary = null;
  if (fs.existsSync(summaryPath)) {
    try {
      summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
    } catch {
      summary = null;
    }
  }

  const filePrefix = `/files/${encodeURIComponent(projectName)}/${encodeURIComponent(folderName)}`;
  const mergedName = ensureMergedVideo(videoDir, folderName);
  let mergedVideo = null;
  if (mergedName) {
    try {
      const full = path.join(videoDir, mergedName);
      const stat = fs.statSync(full);
      mergedVideo = {
        name: mergedName,
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        url: `${filePrefix}/report/video/${encodeURIComponent(mergedName)}`,
      };
    } catch {
      mergedVideo = null;
    }
  }

  let videos = [];
  if (fs.existsSync(videoDir)) {
    try {
      videos = fs
        .readdirSync(videoDir)
        .filter((f) => /\.(webm|mp4)$/i.test(f) && f !== mergedName)
        .map((name) => {
          const full = path.join(videoDir, name);
          const stat = fs.statSync(full);
          return {
            name,
            sizeBytes: stat.size,
            mtimeMs: stat.mtimeMs,
            url: `${filePrefix}/report/video/${encodeURIComponent(name)}`,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    } catch {
      videos = [];
    }
  }

  let images = [];
  if (fs.existsSync(imagesDir)) {
    try {
      images = fs
        .readdirSync(imagesDir)
        .filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f))
        .map((name) => ({
          name,
          url: `${filePrefix}/report/images/${encodeURIComponent(name)}`,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    } catch {
      images = [];
    }
  }

  const rawTitle = (summary && summary.screenTitle) || inferScreenTitle(dir, specFiles, baseId);
  const screenTitle = rawTitle.replace(/\s*\(รอบที่\s*\d+\)\s*$/, '');
  const { groupCode, mode } = parseScreenGroupAndMode(baseId);
  const cleanTitle = cleanGroupTitle(screenTitle, groupCode);
  const history = readRunHistory(dir, summary);

  return {
    uid: `${projectName}/${folderName}`,
    project: projectName,
    id: folderName,
    baseId,
    groupCode,
    mode,
    round,
    code: baseId.toUpperCase(),
    folderName,
    screenTitle,
    cleanTitle,
    dir,
    relTarget: `${projectName}/${folderName}/`,
    specFiles,
    hasReport: fs.existsSync(reportHtml),
    reportUrl: fs.existsSync(reportHtml) ? `${filePrefix}/report/index.html` : null,
    summary,
    runCount: history.runCount,
    runHistory: history.runs,
    mergedVideo,
    videos,
    images,
  };
}

function getProjectScreens(projectName) {
  if (!isSafeSegment(projectName)) return [];
  const projectDir = path.join(ROOT_DIR, projectName);
  if (!fs.existsSync(projectDir)) return [];

  const dirents = fs.readdirSync(projectDir, { withFileTypes: true });
  const screens = [];
  for (const d of dirents) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const item = inspectScreenFolder(projectName, d.name);
    if (item) screens.push(item);
  }
  return screens.sort((a, b) => {
    const cmp = a.baseId.localeCompare(b.baseId, undefined, { numeric: true });
    if (cmp !== 0) return cmp;
    return a.round - b.round;
  });
}

function getAllScreens() {
  const all = [];
  for (const proj of getAllProjects()) {
    all.push(...getProjectScreens(proj.name));
  }
  return all;
}

function findScreenByUid(uid) {
  if (typeof uid !== 'string') return null;
  const slash = uid.indexOf('/');
  if (slash === -1) return null;
  const projectName = uid.slice(0, slash);
  const folderName = uid.slice(slash + 1);
  if (!isSafeSegment(projectName) || !isSafeSegment(folderName)) return null;
  return inspectScreenFolder(projectName, folderName);
}

// ---------------- Import *.spec.ts with Round Auto-Increment ----------------

function allocateNextRoundFolder(projectName, baseId) {
  const projectDir = path.join(ROOT_DIR, projectName);
  fs.mkdirSync(projectDir, { recursive: true });

  const existing = fs
    .readdirSync(projectDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => parseFolderRound(d.name))
    .filter((info) => info.baseId.toLowerCase() === baseId.toLowerCase());

  if (existing.length === 0) {
    return { folderName: baseId, round: 1 };
  }

  const maxRound = existing.reduce((max, info) => Math.max(max, info.round), 1);
  const nextRound = maxRound + 1;
  return { folderName: `${baseId}__r${nextRound}`, round: nextRound };
}

function normalizeHelperImports(content) {
  return String(content || '').replace(
    /((?:from|import|require\s*\()\s*['"])(?:\.\/|(?:\.\.\/)+)(helpers\/[^'"]+['"])/g,
    '$1../../$2'
  );
}

function importSpecContent(projectName, filename, content) {
  if (!isSafeSegment(projectName)) {
    throw new Error('กรุณาเลือกโปรเจกต์ปลายทางให้ถูกต้อง');
  }
  const safeName = path.basename(filename).trim();
  if (!isSpecFile(safeName)) {
    throw new Error(`ไฟล์ "${safeName}" ไม่ใช่ไฟล์ทดสอบ .spec.ts`);
  }
  const baseId = inferBaseIdFromFilename(safeName);
  const { folderName, round } = allocateNextRoundFolder(projectName, baseId);
  const destDir = path.join(ROOT_DIR, projectName, folderName);
  fs.mkdirSync(destDir, { recursive: true });
  const destPath = path.join(destDir, safeName);
  fs.writeFileSync(destPath, normalizeHelperImports(content), 'utf8');
  return {
    project: projectName,
    uid: `${projectName}/${folderName}`,
    baseId,
    code: baseId.toUpperCase(),
    folderName,
    round,
    filename: safeName,
    destPath,
  };
}

function collectSpecPaths(inputPath, depth = 0) {
  const resolved = path.resolve(inputPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`ไม่พบไฟล์หรือโฟลเดอร์: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    if (!isSpecFile(path.basename(resolved))) {
      throw new Error(`กรุณาเลือกไฟล์ .spec.ts (ได้รับ: ${path.basename(resolved)})`);
    }
    return [resolved];
  }
  if (stat.isDirectory() && depth <= 2) {
    const found = [];
    for (const entry of fs.readdirSync(resolved, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'report') {
        continue;
      }
      const child = path.join(resolved, entry.name);
      if (entry.isFile() && isSpecFile(entry.name)) {
        found.push(child);
      } else if (entry.isDirectory() && depth < 2) {
        found.push(...collectSpecPaths(child, depth + 1));
      }
    }
    return found;
  }
  return [];
}

function importSpecPaths(projectName, paths) {
  if (!isSafeSegment(projectName)) {
    throw new Error('กรุณาเลือกโปรเจกต์ปลายทางให้ถูกต้อง');
  }
  const results = [];
  for (const p of paths) {
    const specPaths = collectSpecPaths(p);
    for (const srcPath of specPaths) {
      const content = fs.readFileSync(srcPath, 'utf8');
      results.push(importSpecContent(projectName, path.basename(srcPath), content));
    }
  }
  if (results.length === 0) {
    throw new Error('ไม่พบไฟล์ .spec.ts ในรายการที่เลือก');
  }
  return results;
}

function deleteScreenByUid(uid) {
  if (runnerState.running && runnerState.currentUid === uid) {
    throw new Error('ไม่สามารถลบรายการที่กำลังรันทดสอบอยู่ได้ กรุณากดหยุดก่อน');
  }
  const screen = findScreenByUid(uid);
  if (!screen) {
    throw new Error('ไม่พบรายการที่ต้องการลบ');
  }
  const projectRoot = path.resolve(ROOT_DIR, screen.project) + path.sep;
  const targetDir = path.resolve(screen.dir);
  if (!targetDir.startsWith(projectRoot)) {
    throw new Error('ไม่อนุญาตให้ลบ path นอกโปรเจกต์');
  }
  fs.rmSync(targetDir, { recursive: true, force: true });
  return screen;
}

// ---------------- Runner State & SSE ----------------

const sseClients = new Set();
let hasEverHadClient = false;
let idleShutdownTimer = null;

function scheduleIdleShutdownIfNeeded() {
  if (idleShutdownTimer) {
    clearTimeout(idleShutdownTimer);
    idleShutdownTimer = null;
  }
  if (hasEverHadClient && sseClients.size === 0 && !runnerState.running) {
    idleShutdownTimer = setTimeout(() => {
      if (sseClients.size === 0 && !runnerState.running) {
        console.log('No active GUI windows remaining; shutting down cleanly.');
        process.exit(0);
      }
    }, 15_000);
  }
}

const runnerState = {
  running: false,
  currentUid: null,
  currentLabel: null,
  queue: [],
  startedAt: null,
  child: null,
  stopRequested: false,
  logs: [],
};

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function broadcastSnapshot() {
  broadcast('snapshot', {
    version: getAppVersion(),
    projects: getAllProjects(),
    screens: getAllScreens(),
    status: getRunnerStatus(),
    settings: getSafeSettings(),
  });
}

function appendLog(text, stream = 'stdout') {
  const clean = text.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
  const lines = clean.split(/\r?\n/);
  for (const line of lines) {
    if (line === '') continue;
    const entry = { ts: Date.now(), stream, line };
    runnerState.logs.push(entry);
    if (runnerState.logs.length > 600) runnerState.logs.shift();
    broadcast('log', entry);
  }
}

function getRunnerStatus() {
  return {
    running: runnerState.running,
    currentUid: runnerState.currentUid,
    currentLabel: runnerState.currentLabel,
    queue: runnerState.queue,
    startedAt: runnerState.startedAt,
  };
}

function runNextInQueue() {
  if (runnerState.stopRequested || runnerState.queue.length === 0) {
    runnerState.running = false;
    runnerState.currentUid = null;
    runnerState.currentLabel = null;
    runnerState.queue = [];
    runnerState.startedAt = null;
    runnerState.child = null;
    runnerState.stopRequested = false;
    broadcastSnapshot();
    scheduleIdleShutdownIfNeeded();
    return;
  }

  const nextUid = runnerState.queue.shift();
  const screen = findScreenByUid(nextUid);
  if (!screen) {
    appendLog(`⚠️ ไม่พบไฟล์ .spec.ts สำหรับ ${nextUid}`, 'stderr');
    runNextInQueue();
    return;
  }

  ensureProjectAuthSetup(screen.project);
  const settings = getSafeSettings(screen.project);
  const label = `${screen.project} / ${screen.code} (รอบที่ ${screen.round})`;
  runnerState.running = true;
  runnerState.currentUid = screen.uid;
  runnerState.currentLabel = label;
  runnerState.startedAt = Date.now();
  broadcast('status', getRunnerStatus());

  appendLog(
    `▶ เริ่มรัน ${label} [${screen.specFiles.join(', ')}] (Presentation Mode: ${settings.presentationMode ? 'ON' : 'OFF'})`,
    'system'
  );

  const isWin = process.platform === 'win32';
  const nodeBinDir = path.dirname(process.execPath);
  const localNpx = path.join(nodeBinDir, isWin ? 'npx.cmd' : 'npx');
  const npxBin = fs.existsSync(localNpx) ? localNpx : isWin ? 'npx.cmd' : 'npx';
  const childEnv = {
    ...process.env,
    PATH: isWin
      ? `${nodeBinDir};${process.env.PATH || ''}`
      : `${nodeBinDir}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || ''}`,
    TEST_PROJECT: screen.project,
    PRESENTATION_MODE: settings.presentationMode ? 'true' : 'false',
    FORCE_COLOR: '0',
  };

  const child = isWin
    ? spawn(npxBin, ['playwright', 'test', `${screen.folderName}/`, '--headed'], {
        cwd: ROOT_DIR,
        shell: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: childEnv,
      })
    : spawn(npxBin, ['playwright', 'test', `${screen.folderName}/`, '--headed'], {
        cwd: ROOT_DIR,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: childEnv,
      });

  runnerState.child = child;

  child.stdout.on('data', (chunk) => appendLog(chunk.toString('utf8'), 'stdout'));
  child.stderr.on('data', (chunk) => appendLog(chunk.toString('utf8'), 'stderr'));

  child.on('error', (err) => {
    appendLog(`❌ เริ่มรันไม่สำเร็จ: ${err.message}`, 'stderr');
  });

  child.on('close', (code, signal) => {
    const wasStopped = runnerState.stopRequested;
    recordRunHistory(screen.dir, code, wasStopped);
    const statusText = wasStopped
      ? `⏹ หยุดการทดสอบ ${label} แล้ว`
      : code === 0
        ? `✅ ${label} เสร็จสิ้น (ผ่านทั้งหมด)`
        : `❌ ${label} จบการทำงาน (Exit Code: ${code ?? signal})`;
    appendLog(statusText, code === 0 ? 'system' : 'stderr');
    runnerState.child = null;
    broadcastSnapshot();
    runNextInQueue();
  });
}

function stopRunner() {
  if (!runnerState.running) return false;
  runnerState.stopRequested = true;
  runnerState.queue = [];
  const child = runnerState.child;
  if (child && child.pid) {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], () => {});
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
      setTimeout(() => {
        try {
          if (child.pid) process.kill(-child.pid, 'SIGKILL');
        } catch {
          // already exited
        }
      }, 3000);
    }
  }
  broadcast('status', getRunnerStatus());
  return true;
}

// ---------------- Native File/Folder Pickers (macOS & Windows) ----------------

function runNativePicker(mode) {
  if (process.platform === 'win32') {
    const psScript =
      mode === 'folder'
        ? `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'เลือกโฟลเดอร์ที่มีไฟล์ .spec.ts'; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }`
        : `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'เลือกไฟล์ .spec.ts ที่ต้องการ Import'; $d.Filter = 'Playwright Spec (*.spec.ts;*.spec.js)|*.spec.ts;*.spec.js|All files (*.*)|*.*'; $d.Multiselect = $true; if ($d.ShowDialog() -eq 'OK') { $d.FileNames | ForEach-Object { Write-Output $_ } }`;
    return new Promise((resolve, reject) => {
      execFile('powershell', ['-NoProfile', '-STA', '-Command', psScript], (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr || err.message));
          return;
        }
        const paths = stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        resolve({ canceled: paths.length === 0, paths });
      });
    });
  }

  const osaScript =
    mode === 'folder'
      ? 'POSIX path of (choose folder with prompt "เลือกโฟลเดอร์ที่มีไฟล์ .spec.ts")'
      : `set chosenFiles to choose file with prompt "เลือกไฟล์ .spec.ts ที่ต้องการ Import (เลือกได้หลายไฟล์)" with multiple selections allowed
set outText to ""
repeat with f in chosenFiles
  set outText to outText & POSIX path of f & linefeed
end repeat
return outText`;

  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', osaScript], (err, stdout, stderr) => {
      if (err) {
        if (String(stderr || err.message).includes('-128')) {
          resolve({ canceled: true, paths: [] });
          return;
        }
        reject(new Error(stderr || err.message));
        return;
      }
      const paths = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      resolve({ canceled: false, paths });
    });
  });
}

// ---------------- HTTP Helpers ----------------

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, maxBytes = 60 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('ไฟล์มีขนาดใหญ่เกิน 60 MB'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function findExtractedAppRoot(extractDir) {
  const hasCore = (dir) =>
    fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'gui', 'server.mjs'));
  if (hasCore(extractDir)) return extractDir;
  for (const entry of fs.readdirSync(extractDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
    const candidate = path.join(extractDir, entry.name);
    if (hasCore(candidate)) return candidate;
  }
  return null;
}

function copyRecursiveSafe(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      if (entry.name === '.DS_Store') continue;
      copyRecursiveSafe(path.join(src, entry.name), path.join(dst, entry.name));
    }
  } else if (stat.isFile()) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, fs.readFileSync(src));
  }
}

function applyUpdateFromZipBuffer(zipBuffer) {
  if (runnerState.running) {
    throw new Error('ไม่สามารถอัปเดตระหว่างที่กำลังรันทดสอบได้ กรุณากดหยุดก่อน');
  }
  if (!zipBuffer || zipBuffer.length < 22) {
    throw new Error('ไฟล์ .zip ไม่ถูกต้องหรือเสียหาย');
  }

  const fromVersion = getAppVersion();
  const runtimeDir = path.join(ROOT_DIR, 'runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  const tmpBase = fs.mkdtempSync(path.join(runtimeDir, '_tmp_upd_'));
  const tmpZip = path.join(tmpBase, 'update.zip');
  const tmpExtract = path.join(tmpBase, 'extracted');

  try {
    fs.writeFileSync(tmpZip, zipBuffer);
    fs.mkdirSync(tmpExtract, { recursive: true });

    if (process.platform === 'win32') {
      execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          'Expand-Archive -Path $env:UPD_ZIP -DestinationPath $env:UPD_OUT -Force',
        ],
        {
          env: { ...process.env, UPD_ZIP: tmpZip, UPD_OUT: tmpExtract },
          stdio: 'pipe',
          windowsHide: true,
        }
      );
    } else {
      execFileSync('unzip', ['-qo', tmpZip, '-d', tmpExtract], { stdio: 'pipe' });
    }

    const srcRoot = findExtractedAppRoot(tmpExtract);
    if (!srcRoot) {
      throw new Error('ไฟล์ .zip นี้ไม่ใช่แพ็กเกจ E2E Test Runner ที่ถูกต้อง (ไม่พบ gui/server.mjs)');
    }

    let toVersion = fromVersion;
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(srcRoot, 'package.json'), 'utf8'));
      toVersion = String(pkg.version || fromVersion);
    } catch {
      // ignore
    }

    const updatedItems = [];
    for (const item of UPDATE_ALLOWED_ITEMS) {
      const src = path.join(srcRoot, item);
      if (!fs.existsSync(src)) continue;
      const dst = path.join(ROOT_DIR, item);
      copyRecursiveSafe(src, dst);
      updatedItems.push(item);
    }

    if (process.platform !== 'win32') {
      const macCmd = path.join(ROOT_DIR, 'E2E-Test-Runner-macOS.command');
      if (fs.existsSync(macCmd)) {
        try {
          fs.chmodSync(macCmd, 0o755);
        } catch {
          // ignore
        }
      }
    }

    // ลบไฟล์ชื่อเก่า (หากมี) เมื่อมีไฟล์ชื่อใหม่ครบแล้ว
    if (fs.existsSync(path.join(ROOT_DIR, 'E2E-Test-Runner-macOS.command'))) {
      fs.rmSync(path.join(ROOT_DIR, 'E2E-Test-Runner.command'), { force: true });
    }
    if (fs.existsSync(path.join(ROOT_DIR, 'E2E-Test-Runner-Windows.bat'))) {
      fs.rmSync(path.join(ROOT_DIR, 'E2E-Test-Runner.bat'), { force: true });
    }

    return { fromVersion, toVersion, updatedItems };
  } finally {
    try {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

function scheduleSelfRestart() {
  for (const res of sseClients) {
    try {
      res.end();
    } catch {
      // ignore
    }
  }
  sseClients.clear();

  setTimeout(() => {
    const startFresh = () => {
      const child = spawn(process.execPath, [__filename], {
        cwd: ROOT_DIR,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: process.env,
      });
      child.unref();
      process.exit(0);
    };
    try {
      server.close(() => startFresh());
      setTimeout(startFresh, 800).unref();
    } catch {
      startFresh();
    }
  }, 250);
}

function serveFileWithRange(req, res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const range = req.headers.range;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

// ---------------- HTTP Server ----------------

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const pathname = urlObj.pathname;

    if (req.method === 'GET' && pathname === '/') {
      serveFileWithRange(req, res, INDEX_HTML_PATH);
      return;
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/favicon.ico') {
      serveFileWithRange(req, res, path.join(__dirname, 'icon.ico'));
      return;
    }

    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      (pathname === '/gui/icon.svg' ||
        pathname === '/gui/icon.png' ||
        pathname === '/gui/icon.ico' ||
        pathname === '/gui/manifest.json')
    ) {
      serveFileWithRange(req, res, path.join(__dirname, path.basename(pathname)));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, { ok: true, pid: process.pid, port: PORT, version: getAppVersion() });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`event: init\ndata: ${JSON.stringify({ status: getRunnerStatus(), logs: runnerState.logs })}\n\n`);
      hasEverHadClient = true;
      if (idleShutdownTimer) {
        clearTimeout(idleShutdownTimer);
        idleShutdownTimer = null;
      }
      sseClients.add(res);
      const keepAlive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepAlive);
          sseClients.delete(res);
          scheduleIdleShutdownIfNeeded();
        }
      }, 15_000);
      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
        scheduleIdleShutdownIfNeeded();
      });
      return;
    }

    // Full snapshot (projects + screens + status + settings)
    if (req.method === 'GET' && pathname === '/api/state') {
      sendJson(res, 200, {
        version: getAppVersion(),
        hasGithubToken: Boolean(getUpdateConfig().token),
        projects: getAllProjects(),
        screens: getAllScreens(),
        status: getRunnerStatus(),
        settings: getSafeSettings(),
      });
      return;
    }

    // Save or clear GitHub Token (for Private Repo updates)
    if (req.method === 'POST' && pathname === '/api/update/token') {
      const body = await readJsonBody(req);
      const resToken = updateGithubToken(body.token);
      sendJson(res, 200, { ok: true, ...resToken });
      return;
    }

    // Check latest version on GitHub
    if (req.method === 'GET' && pathname === '/api/update/check') {
      const info = await checkGitHubUpdate();
      sendJson(res, 200, info);
      return;
    }

    // 1-click online update directly from GitHub
    if (req.method === 'POST' && pathname === '/api/update/github') {
      if (runnerState.running) {
        sendJson(res, 409, { error: 'ไม่สามารถอัปเดตระหว่างที่กำลังรันทดสอบได้ กรุณากดหยุดก่อน' });
        return;
      }
      const zipBuffer = await downloadGitHubUpdateZip();
      const result = applyUpdateFromZipBuffer(zipBuffer);
      sendJson(res, 200, { ok: true, ...result });
      scheduleSelfRestart();
      return;
    }

    // Safe 1-click app update from .zip (never touches .env, projects, reports, videos, or node_modules)
    if (req.method === 'POST' && pathname === '/api/update') {
      const zipBuffer = await readRawBody(req);
      const result = applyUpdateFromZipBuffer(zipBuffer);
      sendJson(res, 200, { ok: true, ...result });
      scheduleSelfRestart();
      return;
    }

    // Create new project
    if (req.method === 'POST' && pathname === '/api/projects') {
      const body = await readJsonBody(req);
      const created = createProject(body);
      broadcastSnapshot();
      sendJson(res, 201, { project: created, projects: getAllProjects() });
      return;
    }

    // Update project (rename & .env settings)
    if (req.method === 'POST' && pathname === '/api/projects/update') {
      const body = await readJsonBody(req);
      const updated = updateProject(body);
      broadcastSnapshot();
      sendJson(res, 200, { project: updated, projects: getAllProjects() });
      return;
    }

    // Delete project
    if (req.method === 'POST' && pathname === '/api/projects/delete') {
      const body = await readJsonBody(req);
      const removed = deleteProject(body.name);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, removed, projects: getAllProjects() });
      return;
    }

    // Update global Presentation Mode
    if (req.method === 'POST' && pathname === '/api/settings') {
      const body = await readJsonBody(req);
      const updated = updatePresentationMode(Boolean(body.presentationMode));
      broadcast('settings', updated);
      sendJson(res, 200, updated);
      return;
    }

    // Import via native file/folder picker (macOS Finder / Windows Explorer)
    if (req.method === 'POST' && pathname === '/api/import/pick') {
      const body = await readJsonBody(req);
      const projectName = body.project;
      if (!isSafeSegment(projectName)) {
        sendJson(res, 400, { error: 'กรุณาเลือกโปรเจกต์ก่อน Import' });
        return;
      }
      const mode = body.mode === 'folder' ? 'folder' : 'file';
      const picked = await runNativePicker(mode);
      if (picked.canceled || picked.paths.length === 0) {
        sendJson(res, 200, { canceled: true });
        return;
      }
      const imported = importSpecPaths(projectName, picked.paths);
      broadcastSnapshot();
      sendJson(res, 200, { canceled: false, imported });
      return;
    }

    // Import via Drag & Drop or browser file picker
    if (req.method === 'POST' && pathname === '/api/import/upload') {
      const body = await readJsonBody(req);
      const projectName = body.project;
      if (!isSafeSegment(projectName)) {
        sendJson(res, 400, { error: 'กรุณาเลือกโปรเจกต์ก่อน Import' });
        return;
      }
      const files = Array.isArray(body.files) ? body.files : [];
      if (files.length === 0) {
        sendJson(res, 400, { error: 'กรุณาเลือกหรือวางไฟล์ .spec.ts อย่างน้อย 1 ไฟล์' });
        return;
      }
      const imported = files.map((f) => importSpecContent(projectName, f.name, String(f.content || '')));
      broadcastSnapshot();
      sendJson(res, 200, { imported });
      return;
    }

    // Import via pasted path
    if (req.method === 'POST' && pathname === '/api/import/path') {
      const body = await readJsonBody(req);
      const projectName = body.project;
      if (!isSafeSegment(projectName)) {
        sendJson(res, 400, { error: 'กรุณาเลือกโปรเจกต์ก่อน Import' });
        return;
      }
      if (!body.path || typeof body.path !== 'string') {
        sendJson(res, 400, { error: 'กรุณาระบุ path ของไฟล์ .spec.ts หรือโฟลเดอร์' });
        return;
      }
      const imported = importSpecPaths(projectName, [body.path.trim()]);
      broadcastSnapshot();
      sendJson(res, 200, { imported });
      return;
    }

    // Delete a screen/round item
    if (req.method === 'POST' && pathname === '/api/screens/delete') {
      const body = await readJsonBody(req);
      const removed = deleteScreenByUid(body.uid);
      broadcastSnapshot();
      sendJson(res, 200, { ok: true, removed: { uid: removed.uid, code: removed.code, round: removed.round } });
      return;
    }

    // Run tests
    if (req.method === 'POST' && pathname === '/api/run') {
      if (runnerState.running) {
        sendJson(res, 409, { error: 'กำลังมีงานทดสอบรันอยู่ กรุณารอให้เสร็จหรือกดหยุดก่อน' });
        return;
      }
      const body = await readJsonBody(req);
      let targetUids = [];
      if (body.all) {
        const screens =
          body.project && body.project !== 'ALL'
            ? getProjectScreens(body.project)
            : getAllScreens();
        targetUids = screens.map((s) => s.uid);
      } else if (Array.isArray(body.uids)) {
        targetUids = body.uids;
      } else if (body.uid) {
        targetUids = [body.uid];
      }

      if (targetUids.length === 0) {
        sendJson(res, 400, { error: 'ไม่มีรายการทดสอบในโปรเจกต์ที่เลือก' });
        return;
      }

      runnerState.logs = [];
      runnerState.stopRequested = false;
      runnerState.queue = [...targetUids];
      broadcast('clear-logs', {});
      runNextInQueue();
      sendJson(res, 200, { ok: true, status: getRunnerStatus() });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/stop') {
      const stopped = stopRunner();
      sendJson(res, 200, { ok: true, stopped });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/open') {
      const body = await readJsonBody(req);
      const screen = findScreenByUid(body.uid);
      if (!screen) {
        sendJson(res, 404, { error: 'ไม่พบรายการที่ระบุ' });
        return;
      }
      let target = screen.dir;
      if (body.target === 'report' && screen.hasReport) {
        target = path.join(screen.dir, 'report', 'index.html');
      } else if (body.target === 'videoDir') {
        target = path.join(screen.dir, 'report', 'video');
      }
      if (process.platform === 'win32') {
        execFile('explorer', [target], () => {});
      } else if (process.platform === 'darwin') {
        execFile('open', [target], () => {});
      } else {
        execFile('xdg-open', [target], () => {});
      }
      sendJson(res, 200, { ok: true, target });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/shutdown') {
      stopRunner();
      sendJson(res, 200, { ok: true });
      setTimeout(() => process.exit(0), 250);
      return;
    }

    // Serve files: /files/:project/:folderName/...
    if ((req.method === 'GET' || req.method === 'HEAD') && pathname.startsWith('/files/')) {
      const parts = pathname.slice('/files/'.length).split('/');
      if (parts.length < 3) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const projectName = decodeURIComponent(parts[0]);
      const folderName = decodeURIComponent(parts[1]);
      const relPath = parts.slice(2).map(decodeURIComponent).join('/');
      const screen = findScreenByUid(`${projectName}/${folderName}`);
      if (!screen) {
        res.writeHead(404);
        res.end('Screen not found');
        return;
      }
      const resolvedFile = path.resolve(screen.dir, relPath);
      const allowedRoot = path.resolve(screen.dir) + path.sep;
      if (!resolvedFile.startsWith(allowedRoot)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      serveFileWithRange(req, res, resolvedFile);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

function ensureDesktopLauncher() {
  try {
    if (process.platform === 'darwin') {
      const icnsSrc = path.join(__dirname, 'icon.icns');
      const macCmd = path.join(ROOT_DIR, 'E2E-Test-Runner-macOS.command');
      if (!fs.existsSync(icnsSrc) || !fs.existsSync(macCmd)) return;

      const appDir = path.join(ROOT_DIR, 'E2E Test Runner.app');
      const contentsDir = path.join(appDir, 'Contents');
      const macosDir = path.join(contentsDir, 'MacOS');
      const resDir = path.join(contentsDir, 'Resources');
      fs.mkdirSync(macosDir, { recursive: true });
      fs.mkdirSync(resDir, { recursive: true });

      const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>E2E Test Runner</string>
  <key>CFBundleDisplayName</key>
  <string>E2E Test Runner</string>
  <key>CFBundleIdentifier</key>
  <string>com.e2etestrunner.app</string>
  <key>CFBundleVersion</key>
  <string>${getAppVersion()}</string>
  <key>CFBundleShortVersionString</key>
  <string>${getAppVersion()}</string>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundleIconFile</key>
  <string>icon.icns</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
`;
      const launcher = `#!/usr/bin/env bash
APP_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"
CMD_FILE="\${APP_DIR}/E2E-Test-Runner-macOS.command"
if [ ! -d "\${APP_DIR}/node_modules/@playwright" ]; then
  open -a Terminal "$CMD_FILE"
else
  exec "$CMD_FILE" >/tmp/e2e-test-runner-launch.log 2>&1
fi
`;
      fs.writeFileSync(path.join(contentsDir, 'Info.plist'), plist, 'utf8');
      const launchPath = path.join(macosDir, 'launch');
      fs.writeFileSync(launchPath, launcher, 'utf8');
      fs.chmodSync(launchPath, 0o755);
      fs.writeFileSync(path.join(resDir, 'icon.icns'), fs.readFileSync(icnsSrc));
      // Touch .app so Finder refreshes the icon immediately
      const now = new Date();
      fs.utimesSync(appDir, now, now);
    } else if (process.platform === 'win32') {
      const icoSrc = path.join(__dirname, 'icon.ico');
      const winBat = path.join(ROOT_DIR, 'E2E-Test-Runner-Windows.bat');
      const lnkPath = path.join(ROOT_DIR, 'E2E Test Runner.lnk');
      if (!fs.existsSync(icoSrc) || !fs.existsSync(winBat) || fs.existsSync(lnkPath)) return;
      execFile(
        'powershell',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          "$ws = New-Object -ComObject WScript.Shell; $sc = $ws.CreateShortcut($env:LNK_PATH); $sc.TargetPath = $env:BAT_PATH; $sc.WorkingDirectory = $env:APP_ROOT; $sc.IconLocation = $env:ICO_PATH + ',0'; $sc.Description = 'E2E Test Runner'; $sc.Save()",
        ],
        {
          env: { ...process.env, LNK_PATH: lnkPath, BAT_PATH: winBat, APP_ROOT: ROOT_DIR, ICO_PATH: icoSrc },
          windowsHide: true,
        },
        () => {}
      );
    }
  } catch {
    // ignore non-critical launcher icon creation errors
  }
}

server.listen(PORT, HOST, () => {
  ensureDesktopLauncher();
  console.log(`E2E Test Runner GUI listening at http://${HOST}:${PORT}`);
});
