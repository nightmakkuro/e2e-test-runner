import { Locator, Page, expect, test } from '@playwright/test';

/**
 * ค่า const สำหรับเปิด/ปิดโหมดนำเสนอ (Presentation Mode)
 * - ค่าเริ่มต้นเปิดไว้เป็น true เพื่อให้เห็นเมาส์ลากและจังหวะชัดเจน สามารถปรับเป็น false หรือส่ง env flag ตอนรันเทสต์ เช่น
 *   `PRESENTATION_MODE=false npx playwright test ... --headed`
 */
export const PRESENTATION_MODE = true;

/**
 * ตั้งค่าความเร็วของการเลื่อนเมาส์และการเว้นจังหวะในโหมดนำเสนอ
 */
export const PRESENTATION_CURSOR_CONFIG = {
  durationMs: 450,
  pauseBeforeActionMs: 80,
  pauseAfterActionMs: 140,
  fastFillThreshold: 80,
} as const;

export interface CursorMoveOptions {
  durationMs?: number;
  pauseAfterMs?: number;
  typeDelayMs?: number;
  position?: { x: number; y: number };
  timeout?: number;
  force?: boolean;
}

const activeMovePages = new WeakSet<Page>();
const activeActionPages = new WeakSet<Page>();
const lastCursorPos = new WeakMap<Page, { x: number; y: number }>();
const stepHudStates = new WeakMap<Page, { stepTitle: string; actionDetail: string }>();

function truncateLabel(text: string, maxLen = 34): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) {
    return cleaned;
  }
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

/**
 * ส่งข้อความล่าสุดไปแสดงบน Step HUD มุมหน้าจอ
 */
export async function syncStepHud(page: Page): Promise<void> {
  const state = stepHudStates.get(page);
  if (!state || page.isClosed()) {
    return;
  }
  try {
    await page.evaluate(
      ({ stepTitle, actionDetail }) => {
        const w = window as unknown as {
          __pwUpdateStepHud?: (title: string, detail?: string) => void;
        };
        w.__pwUpdateStepHud?.(stepTitle, actionDetail);
      },
      state
    );
  } catch {
    // ข้ามหากหน้ากำลัง navigate หรือ reload อยู่
  }
}

/**
 * อัปเดตชื่อขั้นตอนหลักและรายละเอียดย่อยบน HUD มุมจอ
 */
export async function setStepHud(
  page: Page,
  stepTitle: string,
  actionDetail = ''
): Promise<void> {
  stepHudStates.set(page, { stepTitle, actionDetail });
  await syncStepHud(page);
}

/**
 * อัปเดตเฉพาะบรรทัดการกระทำย่อยบน HUD มุมจอ โดยคงชื่อขั้นตอนหลักเดิมไว้
 */
export async function setStepAction(page: Page, actionDetail: string): Promise<void> {
  const prev = stepHudStates.get(page) ?? { stepTitle: '', actionDetail: '' };
  stepHudStates.set(page, { stepTitle: prev.stepTitle, actionDetail });
  await syncStepHud(page);
}

/**
 * แบ่งช่วงการทำงานของเทสต์ พร้อมแสดงชื่อขั้นตอนบน HUD มุมจอและบันทึกเข้า Playwright HTML Report
 */
export async function presentStep<T>(
  page: Page,
  stepTitle: string,
  body: () => Promise<T>
): Promise<T> {
  await setStepHud(page, stepTitle, '');
  return test.step(stepTitle, body);
}

/**
 * อ่านป้ายชื่อสั้นๆ ของปุ่มหรือช่องกรอกเพื่อนำไปแสดงใน HUD มุมจอ
 */
export async function describeLocatorLabel(locator: Locator): Promise<string> {
  try {
    if ((await locator.count()) === 0) {
      return '';
    }
    const raw = await locator.first().evaluate((el) => {
      const htmlEl = el as HTMLElement;
      const aria = htmlEl.getAttribute('aria-label');
      if (aria) {
        return aria;
      }
      if (htmlEl.id) {
        const lbl = document.querySelector(`label[for="${CSS.escape(htmlEl.id)}"]`);
        if (lbl?.textContent) {
          return lbl.textContent.replace(/\*/g, '');
        }
        if (htmlEl.id.endsWith('_input')) {
          const baseId = htmlEl.id.slice(0, -6);
          const baseLbl = document.querySelector(`label[for="${CSS.escape(baseId)}"]`);
          if (baseLbl?.textContent) {
            return baseLbl.textContent.replace(/\*/g, '');
          }
        }
      }
      const title = htmlEl.getAttribute('title');
      if (title) {
        return title;
      }
      if (htmlEl instanceof HTMLInputElement || htmlEl instanceof HTMLTextAreaElement) {
        return htmlEl.placeholder || htmlEl.id.split(':').pop() || '';
      }
      const text = htmlEl.innerText || htmlEl.textContent || '';
      if (text.trim()) {
        return text;
      }
      return htmlEl.id ? htmlEl.id.split(':').pop() || '' : '';
    });
    return truncateLabel(raw);
  } catch {
    return '';
  }
}

/**
 * ตรวจสอบว่าเปิดโหมดนำเสนออยู่หรือไม่ (ค่า flag จาก env `PRESENTATION_MODE` จะ override const)
 */
export function isPresentationMode(): boolean {
  const envFlag = process.env.PRESENTATION_MODE?.trim().toLowerCase();
  if (envFlag === 'true' || envFlag === '1') {
    return true;
  }
  if (envFlag === 'false' || envFlag === '0') {
    return false;
  }
  return PRESENTATION_MODE;
}

export function isPresentationActionActive(page: Page): boolean {
  return activeActionPages.has(page);
}

/**
 * รัน action ภายใต้ guard เพื่อป้องกันการเลื่อนเมาส์/หน่วงเวลาซ้ำซ้อน
 */
export async function runWithPresentationGuard<T>(page: Page, action: () => Promise<T>): Promise<T> {
  activeActionPages.add(page);
  try {
    return await action();
  } finally {
    activeActionPages.delete(page);
  }
}

async function resolveTargetPoint(
  target: Locator | { x: number; y: number },
  options?: CursorMoveOptions
): Promise<{ x: number; y: number } | null> {
  if ('x' in target && 'y' in target) {
    return { x: target.x, y: target.y };
  }

  try {
    await target.waitFor({ state: 'visible', timeout: options?.timeout ?? 8000 });
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) {
      return null;
    }
    return {
      x: box.x + (options?.position?.x ?? box.width / 2),
      y: box.y + (options?.position?.y ?? box.height / 2),
    };
  } catch {
    return null;
  }
}

/**
 * เลื่อน visual cursor ไปยัง Locator หรือพิกัด (x, y) ด้วย requestAnimationFrame + easeInOutCubic
 * ออกตัวนุ่ม -> เร็วกลางทาง -> ชะลอจอดนุ่มๆ ภายในเวลา durationMs (ค่าเริ่มต้น 450 ms)
 * โดยค่าเริ่มต้นจะทำงานเฉพาะเมื่อเปิด Presentation Mode (หรือระบุ `force: true`)
 */
export async function moveCursorTo(
  page: Page,
  target: Locator | { x: number; y: number },
  options?: CursorMoveOptions
): Promise<void> {
  if (!options?.force && !isPresentationMode()) {
    return;
  }
  if (activeMovePages.has(page)) {
    return;
  }

  activeMovePages.add(page);
  try {
    const point = await resolveTargetPoint(target, options);
    if (!point) {
      return;
    }

    const durationMs = options?.durationMs ?? PRESENTATION_CURSOR_CONFIG.durationMs;
    const prevPos = lastCursorPos.get(page) ?? {
      x: Math.max(24, point.x - 240),
      y: Math.max(24, point.y - 120),
    };

    let animatedInPage = false;
    try {
      animatedInPage = await page.evaluate(
        async ({ toX, toY, duration, fromX, fromY }) => {
          const w = window as unknown as {
            __pwAnimateCursorTo?: (
              x: number,
              y: number,
              ms?: number,
              startX?: number,
              startY?: number
            ) => Promise<void>;
          };
          if (typeof w.__pwAnimateCursorTo !== 'function') {
            return false;
          }
          await w.__pwAnimateCursorTo(toX, toY, duration, fromX, fromY);
          return true;
        },
        { toX: point.x, toY: point.y, duration: durationMs, fromX: prevPos.x, fromY: prevPos.y }
      );
    } catch {
      animatedInPage = false;
    }

    if (animatedInPage) {
      await page.mouse.move(point.x, point.y);
    } else {
      await page.mouse.move(point.x, point.y, { steps: 16 });
    }
    lastCursorPos.set(page, point);

    const pauseMs = options?.pauseAfterMs ?? PRESENTATION_CURSOR_CONFIG.pauseBeforeActionMs;
    if (pauseMs > 0) {
      await page.waitForTimeout(pauseMs);
    }
  } finally {
    activeMovePages.delete(page);
  }
}

/**
 * เลื่อนเมาส์ไปจอดตรงกลาง target ด้วย moveCursorTo แล้วสั่ง locator.click() ของ Playwright ให้ทำงานจริง
 */
export async function smoothClick(
  page: Page,
  locator: Locator,
  options?: Parameters<Locator['click']>[0] & CursorMoveOptions
): Promise<void> {
  if (!options?.force && !isPresentationMode()) {
    await locator.click(options);
    return;
  }

  await runWithPresentationGuard(page, async () => {
    await moveCursorTo(page, locator, options);
    await locator.click(options);
    await page.waitForTimeout(PRESENTATION_CURSOR_CONFIG.pauseAfterActionMs);
  });
}

type RawFillFn = (value: string, options?: Parameters<Locator['fill']>[1]) => Promise<void>;
type RawPressSequentiallyFn = (
  text: string,
  options?: Parameters<Locator['pressSequentially']>[1]
) => Promise<void>;

/**
 * คำนวณความเร็วการพิมพ์ต่อตัวอักษรตามความยาวข้อความ (ข้อความยาวขึ้นจะพิมพ์เร็วขึ้นอัตโนมัติ)
 */
export function resolveTypeDelayMs(
  length: number,
  presentationMode: boolean,
  explicitDelayMs?: number
): number {
  if (explicitDelayMs !== undefined) {
    return Math.max(0, explicitDelayMs);
  }
  if (length <= 15) {
    return presentationMode ? 35 : 15;
  }
  if (length <= 40) {
    return presentationMode ? 14 : 6;
  }
  return presentationMode ? 4 : 1;
}

/**
 * ค่อยๆ พิมพ์ข้อความทีละตัวอักษรทั้ง 2 โหมด แต่ถ้าข้อความยาวเกิน fastFillThreshold จะเติมเร็วทันที
 */
export async function performSmoothFill(
  locator: Locator,
  value: string,
  rawFill: RawFillFn,
  rawPressSequentially: RawPressSequentiallyFn,
  options?: Parameters<Locator['fill']>[1] & Pick<CursorMoveOptions, 'typeDelayMs'>
): Promise<void> {
  const { typeDelayMs, ...fillOptions } = options ?? {};
  const nativeFillOpts = Object.keys(fillOptions).length > 0 ? fillOptions : undefined;

  if (
    fillOptions.force ||
    value.length === 0 ||
    (typeDelayMs === undefined && value.length > PRESENTATION_CURSOR_CONFIG.fastFillThreshold)
  ) {
    await rawFill(value, nativeFillOpts);
    return;
  }

  let isTextInput = false;
  try {
    isTextInput = await locator.evaluate((el) => {
      if (el instanceof HTMLTextAreaElement) {
        return !el.readOnly && !el.disabled;
      }
      if (el instanceof HTMLInputElement) {
        const blockedTypes = new Set(['file', 'date', 'datetime-local', 'month', 'time', 'week', 'color', 'range']);
        const isPrimeDatePicker =
          el.classList.contains('hasDatepicker') || Boolean(el.closest('.p-datepicker, .ui-calendar'));
        return !el.readOnly && !el.disabled && !blockedTypes.has(el.type) && !isPrimeDatePicker;
      }
      return false;
    });
  } catch {
    isTextInput = false;
  }

  if (!isTextInput) {
    await rawFill(value, nativeFillOpts);
    return;
  }

  await locator.focus({ timeout: fillOptions.timeout });
  const existing = await locator.inputValue();
  if (existing.length > 0) {
    await locator.press('ControlOrMeta+a', { timeout: fillOptions.timeout });
    await locator.press('Backspace', { timeout: fillOptions.timeout });
  }

  const delay = resolveTypeDelayMs(value.length, isPresentationMode(), typeDelayMs);
  await rawPressSequentially(value, { delay, timeout: fillOptions.timeout });
}

/**
 * เลื่อนเมาส์ไปจอดตรงกลางช่องกรอกข้อมูลด้วย moveCursorTo (ในโหมดนำเสนอ) แล้วค่อยๆ พิมพ์ทีละตัวอักษร
 */
export async function smoothFill(
  page: Page,
  locator: Locator,
  value: string,
  options?: Parameters<Locator['fill']>[1] & CursorMoveOptions
): Promise<void> {
  await runWithPresentationGuard(page, async () => {
    const presentMode = options?.force || isPresentationMode();
    if (presentMode) {
      await moveCursorTo(page, locator, options);
    }
    await performSmoothFill(
      locator,
      value,
      (v, opts) => locator.fill(v, opts),
      (v, opts) => locator.pressSequentially(v, opts),
      options
    );
    if (presentMode) {
      await page.waitForTimeout(PRESENTATION_CURSOR_CONFIG.pauseAfterActionMs);
    }
  });
}

/**
 * รอให้ PrimeFaces AJAX Queue ทำงานเสร็จ (ป้องกัน DOM ถูก re-render ทับระหว่างกรอก)
 */
export async function waitForPrimeFacesAjax(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const pf = (window as unknown as { PrimeFaces?: { ajax?: { Queue?: { isEmpty?: () => boolean } } } }).PrimeFaces;
    if (!pf?.ajax?.Queue?.isEmpty) {
      return true;
    }
    return pf.ajax.Queue.isEmpty();
  });
}

/**
 * Login เข้าระบบ MFA Cashier
 */
export async function login(page: Page, userId: string, password: string): Promise<void> {
  await page.goto('login.xhtml');
  await page.locator('[id$=":userId"]').fill(userId);
  await page.locator('[id$=":password"]').fill(password);
  await page.locator('[id$=":login"]').click();
  await expect(page).not.toHaveURL(/login\.xhtml/);
}
