import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
  TestStep,
} from '@playwright/test/reporter';
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';

export interface ThaiHtmlReporterOptions {
  projectName?: string;
  reportSubdir?: string;
}

interface StepEntry {
  title: string;
  durationMs: number;
  failed: boolean;
  error?: string;
}

interface MediaEntry {
  name: string;
  relPath: string;
  contentType: string;
}

interface TestEntry {
  id: string;
  specFile: string;
  suiteTitle: string;
  title: string;
  status: 'passed' | 'failed' | 'skipped' | 'timedOut' | 'interrupted';
  durationMs: number;
  steps: StepEntry[];
  notes: string[];
  errors: string[];
  screenshots: MediaEntry[];
  videos: MediaEntry[];
}

interface ScreenSummary {
  projectName: string;
  screenId: string;
  screenTitle: string;
  baseUrl: string;
  testUser: string;
  generatedAtIso: string;
  generatedAtThai: string;
  totalDurationMs: number;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
}

const SCREEN_TITLES: Record<string, string> = {
  rvp01001: 'RVP01001 : บันทึกรายได้ฯ ในประเทศ',
  rvp01002: 'RVP01002 : บันทึกรายได้ฯ ในต่างประเทศ',
  rvp01003: 'RVP01003 : คำนวณรายได้ฯ ต่างประเทศเป็นเงินบาท',
  rvp01004: 'RVP01004 : คำนวณหักเก็บรายได้ฯ ตามข้อบังคับกระทรวงการคลัง',
  rvp01005: 'RVP01005 : ใบนำส่งเงินฝากคลัง / ใบนำส่งรายได้แผ่นดิน',
  rvp01006: 'RVP01006 : ตรวจสอบข้อมูลบันทึกรายได้ฯ',
  rvr01001: 'RVR01001 : รายงานสรุปการจัดเก็บรายได้ฯ ในประเทศ',
  rvr01002: 'RVR01002 : รายงานสรุปรายได้ค้างนำส่งของสำนักงานในต่างประเทศ',
  'rvp-flow': 'RVP Flow : ทดสอบเส้นทางรายได้ฯ ครบวงจร',
  bgp01001: 'BGP01001 : บันทึกแผนงานประจำปี',
  bgp01002: 'BGP01002 : บันทึกโครงการ',
  bgp01003: 'BGP01003 : บันทึกกิจกรรม',
  bgp01004: 'BGP01004 : บันทึกงบประมาณที่ได้รับจัดสรร',
  bgp01005: 'BGP01005 : บันทึกเงินประจำงวด',
  bgp01006: 'BGP01006 : บันทึกรหัสงบประมาณ',
  'bgp-flow': 'BGP Flow : ทดสอบเส้นทางงบประมาณครบวงจร',
  arp01001: 'ARP01001 : ทะเบียนคุมลูกหนี้',
  arp01002: 'ARP01002 : บันทึกส่งใช้เงินยืม',
  arr01001: 'ARR01001 : รายงานรายละเอียดลูกหนี้รายบุคคล',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms} ms`;
  }
  const sec = ms / 1000;
  if (sec < 60) {
    return `${sec.toFixed(1)} วินาที`;
  }
  const mins = Math.floor(sec / 60);
  const remSec = (sec % 60).toFixed(0).padStart(2, '0');
  return `${mins} นาที ${remSec} วินาที`;
}

function formatThaiDateTime(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getFullYear() + 543);
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss}`;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'file';
}

function collectTestSteps(steps: TestStep[]): StepEntry[] {
  const out: StepEntry[] = [];
  const visit = (list: TestStep[]) => {
    for (const s of list) {
      if (s.category === 'test.step') {
        out.push({
          title: s.title,
          durationMs: s.duration,
          failed: Boolean(s.error),
          error: s.error?.message ? stripAnsi(s.error.message) : undefined,
        });
      }
      if (s.steps && s.steps.length > 0) {
        visit(s.steps);
      }
    }
  };
  visit(steps);
  return out;
}

function statusBadgeHtml(status: TestEntry['status']): string {
  switch (status) {
    case 'passed':
      return '<span class="badge badge-pass">ผ่าน (PASS)</span>';
    case 'skipped':
      return '<span class="badge badge-skip">ข้าม (SKIP)</span>';
    default:
      return '<span class="badge badge-fail">ไม่ผ่าน (FAIL)</span>';
  }
}

export default class ThaiHtmlReporter implements Reporter {
  private projectName: string;
  private reportSubdir: string;
  private rootDir = '';
  private baseUrl = '';
  private screenBuckets = new Map<string, Array<{ test: TestCase; result: TestResult }>>();

  constructor(options: ThaiHtmlReporterOptions = {}) {
    this.projectName = options.projectName || 'Cashier';
    this.reportSubdir = options.reportSubdir || 'report';
  }

  onBegin(config: FullConfig, _suite: Suite): void {
    this.rootDir = config.rootDir;
    const firstProject = config.projects.find((p) => p.use?.baseURL);
    this.baseUrl = (process.env.BASE_URL || firstProject?.use?.baseURL || '').replace(/\/$/, '');
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const relPath = path.relative(this.rootDir, test.location.file).split(path.sep).join('/');
    if (relPath.endsWith('.setup.ts')) {
      return;
    }

    const segments = relPath.split('/').filter(Boolean);
    const screenId = segments.length >= 2 ? segments[0] : 'general';
    const list = this.screenBuckets.get(screenId) ?? [];
    list.push({ test, result });
    this.screenBuckets.set(screenId, list);
  }

  onEnd(_result: FullResult): void {
    if (this.screenBuckets.size === 0 || !this.rootDir) {
      return;
    }

    const now = new Date();
    for (const [screenId, items] of this.screenBuckets.entries()) {
      this.writeScreenReport(screenId, items, now);
    }

    this.writeProjectDashboard(now);
  }

  private writeScreenReport(
    screenId: string,
    items: Array<{ test: TestCase; result: TestResult }>,
    now: Date
  ): void {
    const screenDir = path.join(this.rootDir, screenId);
    const reportDir = path.join(screenDir, this.reportSubdir);
    const imagesDir = path.join(reportDir, 'images');
    const videoDir = path.join(reportDir, 'video');

    // ล้างเฉพาะโฟลเดอร์ report/ ของหน้าจอนั้นแล้วสร้างใหม่ (เขียนทับรอบเดิมทันที)
    fs.rmSync(reportDir, { recursive: true, force: true });
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.mkdirSync(videoDir, { recursive: true });

    const entries: TestEntry[] = [];
    let totalDurationMs = 0;

    items.forEach(({ test, result }, idx) => {
      const prefix = `tc${String(idx + 1).padStart(2, '0')}`;
      const relSpec = path.relative(this.rootDir, test.location.file).split(path.sep).join('/');
      const specBase = sanitizeFilename(path.basename(relSpec, '.spec.ts'));
      const screenshots: MediaEntry[] = [];
      const videos: MediaEntry[] = [];

      result.attachments.forEach((att, attIdx) => {
        if (!att.path || !fs.existsSync(att.path)) {
          return;
        }
        const isImage = att.contentType.startsWith('image/');
        const isVideo = att.contentType.startsWith('video/');
        if (!isImage && !isVideo) {
          return;
        }

        const ext = path.extname(att.path) || (isImage ? '.png' : '.webm');
        const safeName = `${prefix}_${specBase}_${attIdx + 1}${ext}`;
        const destDir = isImage ? imagesDir : videoDir;
        const relFolder = isImage ? 'images' : 'video';
        const destPath = path.join(destDir, safeName);

        try {
          fs.copyFileSync(att.path, destPath);
          const entry: MediaEntry = {
            name: att.name,
            relPath: `./${relFolder}/${safeName}`,
            contentType: att.contentType,
          };
          if (isImage) {
            screenshots.push(entry);
          } else {
            videos.push(entry);
          }
        } catch {
          // ข้ามไฟล์ที่คัดลอกไม่ได้
        }
      });

      const suiteTitle = test.parent?.title || screenId;
      const notes = test.annotations
        .filter((a) => a.description)
        .map((a) => `${a.type === 'skip' ? 'ข้าม: ' : ''}${a.description}`);
      const errors = result.errors
        .map((e) => stripAnsi(e.message || e.stack || ''))
        .filter(Boolean);

      totalDurationMs += result.duration;
      entries.push({
        id: prefix,
        specFile: path.basename(relSpec),
        suiteTitle,
        title: test.title,
        status: result.status,
        durationMs: result.duration,
        steps: collectTestSteps(result.steps),
        notes,
        errors,
        screenshots,
        videos,
      });
    });

    const passed = entries.filter((e) => e.status === 'passed').length;
    const skipped = entries.filter((e) => e.status === 'skipped').length;
    const failed = entries.length - passed - skipped;

    this.mergeScreenVideos(videoDir, screenId);

    const roundMatch = screenId.match(/^(.+?)__r(\d+)$/i);
    const baseWithMode = roundMatch ? roundMatch[1] : screenId;
    const roundSuffix = roundMatch ? ` (รอบที่ ${roundMatch[2]})` : '';
    const modeMatch = baseWithMode.match(/^(.+?)-(keep|delete|report|process|update)$/i);
    const baseScreenId = modeMatch ? modeMatch[1] : baseWithMode;
    const modeLabels: Record<string, string> = {
      keep: ' [ไม่ลบข้อมูล]',
      delete: ' [ลบข้อมูล]',
      report: ' [รายงาน]',
      process: ' [ประมวลผล]',
      update: ' [อัปเดต]',
    };
    const modeSuffix = modeMatch ? modeLabels[modeMatch[2].toLowerCase()] || '' : '';
    const baseTitle = SCREEN_TITLES[baseScreenId] || baseScreenId.toUpperCase();

    const summary: ScreenSummary = {
      projectName: this.projectName,
      screenId,
      screenTitle: `${baseTitle}${modeSuffix}${roundSuffix}`,
      baseUrl: this.baseUrl,
      testUser: process.env.TEST_USER || '-',
      generatedAtIso: now.toISOString(),
      generatedAtThai: formatThaiDateTime(now),
      totalDurationMs,
      total: entries.length,
      passed,
      failed,
      skipped,
    };

    fs.writeFileSync(path.join(reportDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf-8');
    fs.writeFileSync(
      path.join(reportDir, 'index.html'),
      this.renderScreenHtml(summary, entries),
      'utf-8'
    );
  }

  private mergeScreenVideos(videoDir: string, screenId: string): void {
    try {
      const mergedName = `${screenId}-all.webm`;
      const clips = fs
        .readdirSync(videoDir)
        .filter((f) => /\.webm$/i.test(f) && f !== mergedName)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      if (clips.length === 0) return;

      const mergedPath = path.join(videoDir, mergedName);
      if (clips.length === 1) {
        fs.copyFileSync(path.join(videoDir, clips[0]), mergedPath);
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ffmpegPath: string | null = require('ffmpeg-static');
      if (!ffmpegPath || !fs.existsSync(ffmpegPath)) return;

      const listFile = path.join(videoDir, '.concat-list.txt');
      const listContent = clips
        .map((c) => `file '${path.join(videoDir, c).replace(/'/g, "'\\''")}'`)
        .join('\n');
      fs.writeFileSync(listFile, listContent, 'utf-8');
      try {
        execFileSync(
          ffmpegPath,
          ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', mergedPath],
          { stdio: 'ignore' }
        );
      } finally {
        fs.rmSync(listFile, { force: true });
      }
    } catch {
      // หากรวมวิดีโอไม่สำเร็จ ให้คงไฟล์แยกตามเดิมโดยไม่ให้รายงานล้มเหลว
    }
  }

  private renderScreenHtml(summary: ScreenSummary, entries: TestEntry[]): string {
    const passRate = summary.total > 0 ? Math.round((summary.passed / summary.total) * 100) : 0;

    const cardsHtml = entries
      .map((tc, i) => {
        const filterStatus =
          tc.status === 'passed' ? 'passed' : tc.status === 'skipped' ? 'skipped' : 'failed';
        const stepsHtml =
          tc.steps.length > 0
            ? `<ol class="steps-list">${tc.steps
                .map(
                  (st) =>
                    `<li class="${st.failed ? 'step-fail' : 'step-pass'}">
                      <span class="step-dot">${st.failed ? '✕' : '✓'}</span>
                      <span class="step-title">${escapeHtml(st.title)}</span>
                      <span class="step-time">${escapeHtml(formatDuration(st.durationMs))}</span>
                    </li>`
                )
                .join('')}</ol>`
            : '<div class="muted">ไม่มีขั้นตอนย่อย (test.step)</div>';

        const notesHtml =
          tc.notes.length > 0
            ? `<div class="note-box">${tc.notes.map((n) => `<div>• ${escapeHtml(n)}</div>`).join('')}</div>`
            : '';

        const errorsHtml =
          tc.errors.length > 0
            ? `<pre class="error-box">${escapeHtml(tc.errors.join('\n\n'))}</pre>`
            : '';

        const shotsHtml =
          tc.screenshots.length > 0
            ? `<div class="media-section">
                <div class="media-label">ภาพหน้าจอ (${tc.screenshots.length}) — คลิกเพื่อขยาย</div>
                <div class="shots-grid">
                  ${tc.screenshots
                    .map(
                      (s) =>
                        `<a href="${escapeHtml(s.relPath)}" class="shot-thumb" onclick="openLightbox('${escapeHtml(s.relPath)}'); return false;">
                          <img src="${escapeHtml(s.relPath)}" alt="${escapeHtml(s.name)}" loading="lazy" />
                        </a>`
                    )
                    .join('')}
                </div>
              </div>`
            : '';

        const videosHtml =
          tc.videos.length > 0
            ? `<div class="media-section">
                <div class="media-label">วิดีโอบันทึกการทดสอบ (${tc.videos.length})</div>
                ${tc.videos
                  .map(
                    (v) =>
                      `<div class="video-wrap">
                        <video controls preload="metadata" src="${escapeHtml(v.relPath)}"></video>
                        <div class="video-actions">
                          <a href="${escapeHtml(v.relPath)}" download>เปิด/ดาวน์โหลดไฟล์วิดีโอ (${escapeHtml(path.basename(v.relPath))})</a>
                        </div>
                      </div>`
                  )
                  .join('')}
              </div>`
            : '';

        return `
        <details class="tc-card tc-${filterStatus}" data-status="${filterStatus}" data-search="${escapeHtml(
          `${tc.title} ${tc.specFile} ${tc.suiteTitle}`.toLowerCase()
        )}" ${filterStatus === 'failed' || entries.length <= 6 ? 'open' : ''}>
          <summary class="tc-header">
            <div class="tc-left">
              <span class="tc-num">#${i + 1}</span>
              ${statusBadgeHtml(tc.status)}
              <div class="tc-title-wrap">
                <div class="tc-title">${escapeHtml(tc.title)}</div>
                <div class="tc-meta">${escapeHtml(tc.specFile)} · ${escapeHtml(tc.suiteTitle)}</div>
              </div>
            </div>
            <div class="tc-duration">${escapeHtml(formatDuration(tc.durationMs))}</div>
          </summary>
          <div class="tc-body">
            <div class="section-heading">ขั้นตอนการทดสอบ</div>
            ${stepsHtml}
            ${notesHtml}
            ${errorsHtml}
            ${shotsHtml}
            ${videosHtml}
          </div>
        </details>`;
      })
      .join('\n');

    return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>รายงานผลทดสอบ E2E — ${escapeHtml(summary.screenTitle)}</title>
  <style>
    :root {
      --bg: #f4f6f9;
      --card: #ffffff;
      --text: #1e293b;
      --muted: #64748b;
      --border: #e2e8f0;
      --primary: #0f4c81;
      --pass: #15803d;
      --pass-bg: #dcfce7;
      --fail: #b91c1c;
      --fail-bg: #fee2e2;
      --skip: #a16207;
      --skip-bg: #fef9c3;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Sarabun', 'Segoe UI', sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .container { max-width: 1180px; margin: 0 auto; padding: 24px 20px 48px; }
    .topbar {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      margin-bottom: 16px; flex-wrap: wrap;
    }
    .back-link {
      text-decoration: none; color: var(--primary); font-weight: 600; font-size: 14px;
    }
    .back-link:hover { text-decoration: underline; }
    .btn-print {
      background: var(--primary); color: #fff; border: none; border-radius: 8px;
      padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .btn-print:hover { opacity: 0.92; }
    .hero {
      background: linear-gradient(135deg, #0f4c81 0%, #1e3a5f 100%);
      color: #fff; border-radius: 14px; padding: 22px 24px; margin-bottom: 20px;
      box-shadow: 0 8px 20px rgba(15, 76, 129, 0.16);
    }
    .hero-sub { font-size: 13px; opacity: 0.85; margin-bottom: 4px; }
    .hero h1 { margin: 0 0 12px; font-size: 22px; font-weight: 700; }
    .hero-meta {
      display: flex; flex-wrap: wrap; gap: 16px; font-size: 13px; opacity: 0.92;
    }
    .kpi-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px; margin-bottom: 18px;
    }
    .kpi {
      background: var(--card); border: 1px solid var(--border); border-radius: 12px;
      padding: 14px 16px;
    }
    .kpi-label { font-size: 12.5px; color: var(--muted); }
    .kpi-val { font-size: 26px; font-weight: 700; margin-top: 2px; }
    .kpi-pass .kpi-val { color: var(--pass); }
    .kpi-fail .kpi-val { color: var(--fail); }
    .kpi-skip .kpi-val { color: var(--skip); }
    .progress-wrap {
      background: #e2e8f0; border-radius: 999px; height: 10px; overflow: hidden; margin-bottom: 18px;
    }
    .progress-bar {
      height: 100%; background: linear-gradient(90deg, #16a34a, #22c55e);
      width: ${passRate}%; transition: width 0.3s ease;
    }
    .toolbar {
      display: flex; justify-content: space-between; align-items: center;
      gap: 12px; flex-wrap: wrap; margin-bottom: 16px;
    }
    .filter-group { display: flex; gap: 6px; flex-wrap: wrap; }
    .filter-btn {
      border: 1px solid var(--border); background: var(--card); color: var(--text);
      padding: 6px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; font-weight: 600;
    }
    .filter-btn.active { background: var(--primary); color: #fff; border-color: var(--primary); }
    .search-box {
      padding: 7px 12px; border: 1px solid var(--border); border-radius: 8px;
      min-width: 240px; font-size: 13px; background: var(--card);
    }
    .tc-card {
      background: var(--card); border: 1px solid var(--border); border-radius: 12px;
      margin-bottom: 12px; overflow: hidden;
    }
    .tc-card.tc-failed { border-left: 4px solid var(--fail); }
    .tc-card.tc-passed { border-left: 4px solid var(--pass); }
    .tc-card.tc-skipped { border-left: 4px solid var(--skip); }
    .tc-header {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 14px 16px; cursor: pointer; list-style: none;
    }
    .tc-header::-webkit-details-marker { display: none; }
    .tc-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .tc-num { font-size: 13px; font-weight: 700; color: var(--muted); }
    .tc-title { font-weight: 700; font-size: 15px; color: var(--text); }
    .tc-meta { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .tc-duration { font-size: 13px; color: var(--muted); white-space: nowrap; font-weight: 600; }
    .badge {
      display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px;
      font-weight: 700; white-space: nowrap;
    }
    .badge-pass { background: var(--pass-bg); color: var(--pass); }
    .badge-fail { background: var(--fail-bg); color: var(--fail); }
    .badge-skip { background: var(--skip-bg); color: var(--skip); }
    .tc-body { padding: 0 18px 18px; border-top: 1px solid var(--border); }
    .section-heading {
      font-size: 13px; font-weight: 700; color: var(--primary); margin: 14px 0 8px;
    }
    .steps-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
    .steps-list li {
      display: flex; align-items: center; gap: 8px; padding: 7px 10px;
      border-radius: 8px; background: #f8fafc; font-size: 13.5px;
    }
    .step-pass .step-dot { color: var(--pass); font-weight: 700; }
    .step-fail .step-dot { color: var(--fail); font-weight: 700; }
    .step-title { flex: 1; }
    .step-time { font-size: 12px; color: var(--muted); }
    .note-box {
      margin-top: 12px; padding: 10px 12px; border-radius: 8px;
      background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; font-size: 13px;
    }
    .error-box {
      margin-top: 12px; padding: 12px; border-radius: 8px;
      background: #fef2f2; border: 1px solid #fecaca; color: #991b1b;
      font-size: 12.5px; overflow-x: auto; white-space: pre-wrap;
    }
    .media-section { margin-top: 14px; }
    .media-label { font-size: 13px; font-weight: 700; color: var(--text); margin-bottom: 8px; }
    .shots-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px;
    }
    .shot-thumb {
      display: block; border: 1px solid var(--border); border-radius: 8px; overflow: hidden;
      background: #0f172a;
    }
    .shot-thumb img { width: 100%; height: 140px; object-fit: cover; display: block; }
    .video-wrap { margin-bottom: 10px; }
    .video-wrap video {
      width: 100%; max-width: 780px; border-radius: 10px; border: 1px solid var(--border);
      background: #000; display: block;
    }
    .video-actions { margin-top: 4px; font-size: 12.5px; }
    .video-actions a { color: var(--primary); text-decoration: none; }
    .muted { color: var(--muted); font-size: 13px; }
    #lightbox {
      position: fixed; inset: 0; background: rgba(15, 23, 42, 0.88);
      display: none; align-items: center; justify-content: center; z-index: 9999; padding: 24px;
    }
    #lightbox.open { display: flex; }
    #lightbox img { max-width: 95vw; max-height: 92vh; border-radius: 8px; box-shadow: 0 12px 40px #000; }
    @media print {
      .topbar, .toolbar, .video-wrap { display: none !important; }
      body { background: #fff; }
      .tc-card { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="topbar">
      <a class="back-link" href="../../report-dashboard.html">← กลับหน้า Dashboard รวมทุกหน้าจอ (${escapeHtml(summary.projectName)})</a>
      <button class="btn-print" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
    </div>

    <div class="hero">
      <div class="hero-sub">รายงานผลการทดสอบอัตโนมัติ (Playwright E2E) · ระบบ ${escapeHtml(summary.projectName)}</div>
      <h1>${escapeHtml(summary.screenTitle)}</h1>
      <div class="hero-meta">
        <span><strong>วันเวลาที่รัน:</strong> ${escapeHtml(summary.generatedAtThai)}</span>
        <span><strong>URL ปลายทาง:</strong> ${escapeHtml(summary.baseUrl || '-')}</span>
        <span><strong>บัญชีผู้ใช้:</strong> ${escapeHtml(summary.testUser)}</span>
        <span><strong>เวลารวม:</strong> ${escapeHtml(formatDuration(summary.totalDurationMs))}</span>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">ทั้งหมด (Total)</div><div class="kpi-val">${summary.total}</div></div>
      <div class="kpi kpi-pass"><div class="kpi-label">ผ่าน (Passed)</div><div class="kpi-val">${summary.passed}</div></div>
      <div class="kpi kpi-fail"><div class="kpi-label">ไม่ผ่าน (Failed)</div><div class="kpi-val">${summary.failed}</div></div>
      <div class="kpi kpi-skip"><div class="kpi-label">ข้าม (Skipped)</div><div class="kpi-val">${summary.skipped}</div></div>
      <div class="kpi"><div class="kpi-label">อัตราผ่าน</div><div class="kpi-val">${passRate}%</div></div>
    </div>

    <div class="progress-wrap"><div class="progress-bar"></div></div>

    <div class="toolbar">
      <div class="filter-group">
        <button class="filter-btn active" onclick="setFilter('all', this)">ทั้งหมด (${summary.total})</button>
        <button class="filter-btn" onclick="setFilter('passed', this)">ผ่าน (${summary.passed})</button>
        <button class="filter-btn" onclick="setFilter('failed', this)">ไม่ผ่าน (${summary.failed})</button>
        <button class="filter-btn" onclick="setFilter('skipped', this)">ข้าม (${summary.skipped})</button>
      </div>
      <input id="searchInput" class="search-box" type="search" placeholder="ค้นหาชื่อเคสทดสอบ..." oninput="applyFilters()" />
    </div>

    <div id="tcList">
      ${cardsHtml}
    </div>
  </div>

  <div id="lightbox" onclick="this.classList.remove('open')">
    <img id="lightboxImg" src="" alt="Screenshot" />
  </div>

  <script>
    let currentFilter = 'all';
    function setFilter(status, btn) {
      currentFilter = status;
      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      applyFilters();
    }
    function applyFilters() {
      const q = (document.getElementById('searchInput').value || '').trim().toLowerCase();
      document.querySelectorAll('.tc-card').forEach(card => {
        const st = card.getAttribute('data-status');
        const txt = card.getAttribute('data-search') || '';
        const matchStatus = currentFilter === 'all' || st === currentFilter;
        const matchText = !q || txt.includes(q);
        card.style.display = matchStatus && matchText ? '' : 'none';
      });
    }
    function openLightbox(src) {
      document.getElementById('lightboxImg').src = src;
      document.getElementById('lightbox').classList.add('open');
    }
  </script>
</body>
</html>`;
  }

  private writeProjectDashboard(now: Date): void {
    const summaries: ScreenSummary[] = [];
    const entries = fs.readdirSync(this.rootDir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) {
        continue;
      }
      const sumFile = path.join(this.rootDir, ent.name, this.reportSubdir, 'summary.json');
      if (!fs.existsSync(sumFile)) {
        continue;
      }
      try {
        summaries.push(JSON.parse(fs.readFileSync(sumFile, 'utf-8')) as ScreenSummary);
      } catch {
        // ข้ามไฟล์ที่อ่านไม่ได้
      }
    }

    summaries.sort((a, b) => a.screenId.localeCompare(b.screenId));

    const totalCases = summaries.reduce((acc, s) => acc + s.total, 0);
    const totalPassed = summaries.reduce((acc, s) => acc + s.passed, 0);
    const totalFailed = summaries.reduce((acc, s) => acc + s.failed, 0);
    const totalSkipped = summaries.reduce((acc, s) => acc + s.skipped, 0);
    const passRate = totalCases > 0 ? Math.round((totalPassed / totalCases) * 100) : 0;

    const rowsHtml = summaries
      .map((s) => {
        const badge =
          s.failed > 0
            ? '<span class="badge badge-fail">มีเคสไม่ผ่าน</span>'
            : s.passed > 0
              ? '<span class="badge badge-pass">ผ่านทั้งหมด</span>'
              : '<span class="badge badge-skip">ข้ามทั้งหมด</span>';
        return `
        <tr>
          <td><a class="screen-link" href="./${escapeHtml(s.screenId)}/${escapeHtml(this.reportSubdir)}/index.html">${escapeHtml(s.screenTitle)}</a></td>
          <td>${badge}</td>
          <td class="num">${s.total}</td>
          <td class="num pass">${s.passed}</td>
          <td class="num fail">${s.failed}</td>
          <td class="num skip">${s.skipped}</td>
          <td>${escapeHtml(formatDuration(s.totalDurationMs))}</td>
          <td>${escapeHtml(s.generatedAtThai)}</td>
        </tr>`;
      })
      .join('\n');

    const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>E2E Test Dashboard — ระบบ ${escapeHtml(this.projectName)}</title>
  <style>
    :root {
      --bg: #f4f6f9; --card: #ffffff; --text: #1e293b; --muted: #64748b;
      --border: #e2e8f0; --primary: #0f4c81;
      --pass: #15803d; --pass-bg: #dcfce7;
      --fail: #b91c1c; --fail-bg: #fee2e2;
      --skip: #a16207; --skip-bg: #fef9c3;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Sarabun', 'Segoe UI', sans-serif;
      background: var(--bg); color: var(--text);
    }
    .container { max-width: 1180px; margin: 0 auto; padding: 28px 20px 48px; }
    .hero {
      background: linear-gradient(135deg, #0f4c81 0%, #1e3a5f 100%);
      color: #fff; border-radius: 14px; padding: 24px 26px; margin-bottom: 20px;
      box-shadow: 0 8px 20px rgba(15, 76, 129, 0.16);
    }
    .hero h1 { margin: 0 0 6px; font-size: 24px; }
    .hero-sub { font-size: 13.5px; opacity: 0.9; }
    .kpi-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px; margin-bottom: 20px;
    }
    .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
    .kpi-label { font-size: 12.5px; color: var(--muted); }
    .kpi-val { font-size: 26px; font-weight: 700; margin-top: 2px; }
    .pass { color: var(--pass); } .fail { color: var(--fail); } .skip { color: var(--skip); }
    .table-card {
      background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden;
    }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th {
      background: #f8fafc; text-align: left; padding: 12px 14px;
      border-bottom: 1px solid var(--border); font-size: 13px; color: var(--muted);
    }
    td { padding: 12px 14px; border-bottom: 1px solid var(--border); }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: #f8fafc; }
    .num { text-align: center; font-weight: 700; }
    .screen-link { color: var(--primary); font-weight: 700; text-decoration: none; }
    .screen-link:hover { text-decoration: underline; }
    .badge {
      display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700;
    }
    .badge-pass { background: var(--pass-bg); color: var(--pass); }
    .badge-fail { background: var(--fail-bg); color: var(--fail); }
    .badge-skip { background: var(--skip-bg); color: var(--skip); }
  </style>
</head>
<body>
  <div class="container">
    <div class="hero">
      <h1>Dashboard รายงานผลการทดสอบ E2E — ระบบ ${escapeHtml(this.projectName)}</h1>
      <div class="hero-sub">อัปเดตล่าสุด: ${escapeHtml(formatThaiDateTime(now))} · คลิกที่ชื่อหน้าจอเพื่อเปิดดูรายละเอียด ขั้นตอน รูปภาพ และวิดีโอ</div>
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">หน้าจอที่รันแล้ว</div><div class="kpi-val">${summaries.length}</div></div>
      <div class="kpi"><div class="kpi-label">เคสทดสอบทั้งหมด</div><div class="kpi-val">${totalCases}</div></div>
      <div class="kpi"><div class="kpi-label">ผ่าน (Passed)</div><div class="kpi-val pass">${totalPassed}</div></div>
      <div class="kpi"><div class="kpi-label">ไม่ผ่าน (Failed)</div><div class="kpi-val fail">${totalFailed}</div></div>
      <div class="kpi"><div class="kpi-label">ข้าม (Skipped)</div><div class="kpi-val skip">${totalSkipped}</div></div>
      <div class="kpi"><div class="kpi-label">อัตราผ่านรวม</div><div class="kpi-val">${passRate}%</div></div>
    </div>

    <div class="table-card">
      <table>
        <thead>
          <tr>
            <th>หน้าจอ / ชุดทดสอบ</th>
            <th>สถานะล่าสุด</th>
            <th class="num">ทั้งหมด</th>
            <th class="num">ผ่าน</th>
            <th class="num">ไม่ผ่าน</th>
            <th class="num">ข้าม</th>
            <th>เวลารวม</th>
            <th>รันล่าสุดเมื่อ</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  </div>
</body>
</html>`;

    fs.writeFileSync(path.join(this.rootDir, 'report-dashboard.html'), html, 'utf-8');
  }
}
