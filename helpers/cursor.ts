import { Locator, Page, test as base, expect } from '@playwright/test';
import {
  describeLocatorLabel,
  isPresentationActionActive,
  isPresentationMode,
  moveCursorTo,
  performSmoothFill,
  PRESENTATION_CURSOR_CONFIG,
  PRESENTATION_MODE,
  presentStep,
  runWithPresentationGuard,
  setStepAction,
  setStepHud,
  smoothClick,
  smoothFill,
  syncStepHud,
} from './primefaces';

const cursorEnabledPages = new WeakSet<Page>();
const LOCATOR_PATCHED = Symbol('__pw_cursor_moveto_patched');
const WRAPPED_ACTIONS = [
  'click',
  'dblclick',
  'fill',
  'hover',
  'check',
  'uncheck',
  'selectOption',
  'pressSequentially',
] as const;

function ensureLocatorCursorPatch(sampleLocator: Locator): void {
  const proto = Object.getPrototypeOf(sampleLocator) as Record<string | symbol, unknown> | null;
  if (!proto || proto[LOCATOR_PATCHED]) {
    return;
  }
  proto[LOCATOR_PATCHED] = true;

  const rawFill = proto.fill as (value: string, options?: Parameters<Locator['fill']>[1]) => Promise<void>;
  const rawPressSequentially = proto.pressSequentially as (
    text: string,
    options?: Parameters<Locator['pressSequentially']>[1]
  ) => Promise<void>;

  for (const methodName of WRAPPED_ACTIONS) {
    const original = proto[methodName];
    if (typeof original !== 'function') {
      continue;
    }

    proto[methodName] = async function wrappedAction(this: Locator, ...args: unknown[]) {
      const page = this.page();
      if (!cursorEnabledPages.has(page) || isPresentationActionActive(page)) {
        return (original as (...a: unknown[]) => Promise<unknown>).apply(this, args);
      }

      const presentMode = isPresentationMode();
      if (!presentMode && methodName !== 'fill') {
        return (original as (...a: unknown[]) => Promise<unknown>).apply(this, args);
      }

      const optArgIndex =
        methodName === 'fill' || methodName === 'selectOption' || methodName === 'pressSequentially' ? 1 : 0;
      const opt = args[optArgIndex] as
        | { trial?: boolean; force?: boolean; timeout?: number; position?: { x: number; y: number } }
        | undefined;
      if (opt?.trial) {
        return (original as (...a: unknown[]) => Promise<unknown>).apply(this, args);
      }

      return runWithPresentationGuard(page, async () => {
        if (presentMode) {
          await moveCursorTo(page, this, {
            position: opt?.position,
            timeout: opt?.timeout,
          });
        }

        const label = await describeLocatorLabel(this);
        const actionVerb =
          methodName === 'fill' || methodName === 'pressSequentially'
            ? 'กำลังพิมพ์'
            : methodName === 'hover'
              ? 'กำลังชี้'
              : 'กำลังคลิก';
        if (label) {
          const textPreview =
            methodName === 'fill' ? ` (${String(args[0] ?? '').slice(0, 18)}${String(args[0] ?? '').length > 18 ? '…' : ''})` : '';
          await setStepAction(page, `${actionVerb}: ${label}${textPreview}`);
        } else {
          await setStepAction(page, `${actionVerb}...`);
        }

        const result =
          methodName === 'fill'
            ? await performSmoothFill(
                this,
                String(args[0] ?? ''),
                (v, fillOpts) => rawFill.call(this, v, fillOpts),
                (v, seqOpts) => rawPressSequentially.call(this, v, seqOpts),
                opt
              )
            : await (original as (...a: unknown[]) => Promise<unknown>).apply(this, args);

        if (presentMode) {
          await page.waitForTimeout(PRESENTATION_CURSOR_CONFIG.pauseAfterActionMs);
        }
        return result;
      });
    };
  }
}

/**
 * Playwright test fixture ที่แทรก visual mouse cursor + click ripple ลงในหน้าเว็บ
 * ค่อยๆ พิมพ์ในทั้ง 2 โหมด และหากเปิด Presentation Mode จะเลื่อนเมาส์ไปยัง target ก่อนทุก action อัตโนมัติ
 */
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    cursorEnabledPages.add(page);
    ensureLocatorCursorPatch(page.locator('body'));

    if (isPresentationMode()) {
      testInfo.setTimeout(Math.max(testInfo.timeout, 180_000));
    }

    await setStepHud(page, testInfo.title, '');
    page.on('load', () => {
      void syncStepHud(page);
    });

    await page.addInitScript(() => {
      const installCursor = () => {
        if (!document.body || document.getElementById('__pw-visual-cursor')) {
          return;
        }

        const style = document.createElement('style');
        style.id = '__pw-visual-cursor-style';
        style.textContent = `
          #__pw-visual-cursor {
            position: fixed;
            top: 0;
            left: 0;
            width: 24px;
            height: 24px;
            pointer-events: none;
            z-index: 2147483647;
            transform: translate(-2px, -2px);
            display: none;
          }
          #__pw-step-hud {
            position: fixed;
            left: 16px;
            bottom: 16px;
            width: 254px;
            padding: 10px 12px;
            border-radius: 10px;
            background: rgba(15, 23, 42, 0.9);
            border: 1px solid rgba(56, 189, 248, 0.45);
            box-shadow: 0 8px 24px rgba(15, 23, 42, 0.25);
            color: #f8fafc;
            font-family: 'Sarabun', 'Segoe UI', sans-serif;
            pointer-events: none;
            z-index: 2147483645;
            display: none;
          }
          #__pw-step-hud .__pw-hud-header {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 11px;
            font-weight: 600;
            letter-spacing: 0.2px;
            color: #38bdf8;
            margin-bottom: 4px;
          }
          #__pw-step-hud .__pw-hud-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: #22c55e;
            box-shadow: 0 0 6px #22c55e;
            flex-shrink: 0;
          }
          #__pw-step-hud .__pw-hud-title {
            font-size: 13px;
            font-weight: 600;
            line-height: 1.35;
            color: #ffffff;
            word-break: break-word;
          }
          #__pw-step-hud .__pw-hud-detail {
            margin-top: 5px;
            padding-top: 5px;
            border-top: 1px solid rgba(148, 163, 184, 0.25);
            font-size: 11.5px;
            line-height: 1.3;
            color: #cbd5e1;
            word-break: break-word;
            display: none;
          }
          .__pw-click-ripple {
            position: fixed;
            width: 28px;
            height: 28px;
            margin-left: -14px;
            margin-top: -14px;
            border-radius: 50%;
            border: 3px solid rgba(25, 118, 210, 0.85);
            background: rgba(25, 118, 210, 0.18);
            pointer-events: none;
            z-index: 2147483646;
            animation: __pw-ripple 0.35s ease-out forwards;
          }
          @keyframes __pw-ripple {
            0% { transform: scale(0.4); opacity: 1; }
            100% { transform: scale(1.5); opacity: 0; }
          }
        `;
        document.head.appendChild(style);

        const cursor = document.createElement('div');
        cursor.id = '__pw-visual-cursor';
        cursor.innerHTML =
          '<svg viewBox="0 0 24 24" width="24" height="24" xmlns="http://www.w3.org/2000/svg">' +
          '<path d="M3 2 L3 20 L8.2 15.2 L12.2 22 L15 20.6 L11 13.8 L18 13.8 Z" ' +
          'fill="#111111" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round" />' +
          '</svg>';
        document.body.appendChild(cursor);

        const hud = document.createElement('div');
        hud.id = '__pw-step-hud';
        hud.innerHTML =
          '<div class="__pw-hud-header"><span class="__pw-hud-dot"></span><span>E2E TEST STEP</span></div>' +
          '<div class="__pw-hud-title"></div>' +
          '<div class="__pw-hud-detail"></div>';
        document.body.appendChild(hud);

        const hudTitleEl = hud.querySelector('.__pw-hud-title') as HTMLElement;
        const hudDetailEl = hud.querySelector('.__pw-hud-detail') as HTMLElement;

        (window as unknown as Record<string, unknown>).__pwUpdateStepHud = (
          stepTitle: string,
          actionDetail?: string
        ) => {
          if (!stepTitle && !actionDetail) {
            hud.style.display = 'none';
            return;
          }
          hud.style.display = 'block';
          hudTitleEl.textContent = stepTitle || '';
          if (actionDetail) {
            hudDetailEl.style.display = 'block';
            hudDetailEl.textContent = actionDetail;
          } else {
            hudDetailEl.style.display = 'none';
            hudDetailEl.textContent = '';
          }
        };

        let currentX: number | null = null;
        let currentY: number | null = null;
        let activeRafId = 0;

        const moveCursor = (x: number, y: number) => {
          currentX = x;
          currentY = y;
          cursor.style.display = 'block';
          cursor.style.left = `${x}px`;
          cursor.style.top = `${y}px`;
        };

        const easeInOutCubic = (t: number): number =>
          t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

        (window as unknown as Record<string, unknown>).__pwAnimateCursorTo = (
          toX: number,
          toY: number,
          durationMs = 450,
          fromX?: number,
          fromY?: number
        ): Promise<void> => {
          if (activeRafId) {
            window.cancelAnimationFrame(activeRafId);
            activeRafId = 0;
          }
          const startX = currentX ?? fromX ?? toX;
          const startY = currentY ?? fromY ?? toY;

          if (durationMs <= 0 || (Math.abs(toX - startX) < 0.5 && Math.abs(toY - startY) < 0.5)) {
            moveCursor(toX, toY);
            return Promise.resolve();
          }

          return new Promise<void>((resolve) => {
            const startTime = performance.now();
            const step = (now: number) => {
              const elapsed = now - startTime;
              const progress = Math.min(elapsed / durationMs, 1);
              const eased = easeInOutCubic(progress);
              moveCursor(startX + (toX - startX) * eased, startY + (toY - startY) * eased);
              if (progress < 1) {
                activeRafId = window.requestAnimationFrame(step);
              } else {
                activeRafId = 0;
                resolve();
              }
            };
            activeRafId = window.requestAnimationFrame(step);
          });
        };

        document.addEventListener(
          'mousemove',
          (e) => moveCursor(e.clientX, e.clientY),
          true
        );

        document.addEventListener(
          'mousedown',
          (e) => {
            moveCursor(e.clientX, e.clientY);
            const ripple = document.createElement('div');
            ripple.className = '__pw-click-ripple';
            ripple.style.left = `${e.clientX}px`;
            ripple.style.top = `${e.clientY}px`;
            document.body.appendChild(ripple);
            window.setTimeout(() => ripple.remove(), 380);
          },
          true
        );
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', installCursor, { once: true });
      } else {
        installCursor();
      }
    });

    await use(page);
  },
});

export {
  expect,
  isPresentationMode,
  moveCursorTo,
  PRESENTATION_MODE,
  presentStep,
  setStepHud,
  smoothClick,
  smoothFill,
};
