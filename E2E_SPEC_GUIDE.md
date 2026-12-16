# คู่มือและมาตรฐานการสร้างไฟล์ทดสอบ `.spec.ts` สำหรับ E2E Test Runner

ใช้ไฟล์นี้เป็น **กติกาและแม่แบบ (Spec Guide / AI Skill)** เมื่อเขียนหรือสั่ง AI สร้างไฟล์ทดสอบ Playwright (`*.spec.ts`) เพื่อให้สามารถนำไปกด **`นำเข้าไฟล์`** (หรือลากวาง) บนแอพ **E2E Test Runner** แล้วจัดกลุ่มแสดงผล + รันทดสอบ + ออก Report ภาษาไทย + รวมวิดีโอ ได้ทันที 100% ทั้ง **macOS** และ **Windows**

---

## 0. ขั้นตอนเริ่มต้นสำหรับ AI / Skill (บังคับถามผู้ใช้ก่อนเสมอ!)

> [!IMPORTANT]
> **เมื่อผู้ใช้เรียกใช้ไฟล์คู่มือ/สกิลนี้:**
> 1. หากผู้ใช้ **ยังไม่ได้ระบุรหัสหน้าจอ** มาในคำสั่ง ให้ **หยุดถามผู้ใช้ก่อนลงมือเขียนโค้ดเสมอ** ด้วยข้อความ:
>    > **"ต้องการสร้างไฟล์ทดสอบ `.spec.ts` ของหน้าจอไหนครับ? กรุณาพิมพ์รหัสหน้าจอ (เช่น `RVP01001`, `ARP01002`, `ARR01001`)"**
> 2. ห้ามเดาหรือสุ่มเลือกหน้าจอเอง ให้รอผู้ใช้พิมพ์รหัสหน้าจอกลับมาก่อน แล้วจึงเริ่มสแกนหน้าจอ/DOM จริงและสร้างไฟล์ `.spec.ts` ตามกติกาด้านล่าง
> 3. หากผู้ใช้พิมพ์รหัสหน้าจอมาในคำสั่งแล้ว ให้เริ่มดำเนินการทันที

---

## 1. กติกาตั้งชื่อไฟล์ (เพื่อให้แอพจัดกลุ่มและแยกฝั่งซ้าย–ขวาอัตโนมัติ)

แอพ **E2E Test Runner** จะอ่าน **รหัสหน้าจอ** และ **โหมดการทดสอบ** จากชื่อไฟล์โดยอัตโนมัติ:

| รูปแบบชื่อไฟล์ | การ์ดหน้าจอ (ชั้นนอก) | ตำแหน่งในหน้าจอ (ชั้นใน) | เหมาะกับหน้าจอแบบใด |
| :--- | :--- | :--- | :--- |
| **`<รหัส>-crud-keep.spec.ts`**<br>*(เช่น `arp01002-crud-keep.spec.ts`)* | **`ARP01002`** | **ฝั่งซ้าย** — `ทดสอบแบบไม่ลบข้อมูล` | หน้าจอ CRUD (ค้นหา / เพิ่ม / แก้ไข) ที่เก็บข้อมูลไว้ในระบบ |
| **`<รหัส>-crud-delete.spec.ts`**<br>*(เช่น `arp01002-crud-delete.spec.ts`)* | **`ARP01002`** | **ฝั่งขวา** — `ทดสอบแบบลบข้อมูล` | หน้าจอ CRUD ที่สร้าง ➔ แก้ไข ➔ ลบข้อมูลทดสอบจนสะอาด |
| **`<รหัส>-report.spec.ts`**<br>*(เช่น `arr01001-report.spec.ts`)* | **`ARR01001`** | **เต็ม 1 คอลัมน์** — `ทดสอบรายงาน` | หน้าจอรายงาน / ค้นหา / Export PDF-Excel (ไม่มีปุ่มลบ) |
| **`<รหัส>-update.spec.ts`**<br>*(เช่น `chp01001-update.spec.ts`)* | **`CHP01001`** | **เต็ม 1 คอลัมน์** — `ทดสอบค้นหา / แก้ไขข้อมูล` | หน้าจอตั้งค่า / ค้นหา-แก้ไขอย่างเดียว (ไม่มีปุ่มลบ) |
| **`<รหัส>-process.spec.ts`**<br>*(เช่น `rvp01003-process.spec.ts`)* | **`RVP01003`** | **เต็ม 1 คอลัมน์** — `ทดสอบประมวลผล` | หน้าจอคำนวณ / อนุมัติ / ส่งต่อ Flow |

> **ข้อสำคัญ:**
> - **หน้าจอ CRUD ที่ลบได้:** ต้องแยกสร้าง **2 ไฟล์เสมอ** (`<รหัส>-crud-keep.spec.ts` และ `<รหัส>-crud-delete.spec.ts`)
> - **หน้าจอที่ไม่มีปุ่มลบ:** สร้างแค่ **1 ไฟล์** ตามโหมดจริง แอพจะแสดงเต็ม 1 คอลัมน์สวยๆ โดยไม่ขึ้นฝั่งลบให้รก
> - **นำเข้าไฟล์เดิมซ้ำ:** แอพจะสร้างเป็น `รอบที่ 2`, `รอบที่ 3` แยกฝั่งให้อัตโนมัติ ไม่ทับของเดิม
> - **ไม่ต้องสร้าง** `*-smoke.spec.ts` หรือ `run-all.command`

---

## 2. กฎเหล็ก 5 ข้อ (ห้ามละเมิด ไม่งั้นนำเข้าแล้วจะรัน Error!)

1. **ไฟล์เดียวจบ (100% Self-Contained) — ห้าม import helper นอกมาตรฐานเด็ดขาด**
   - อนุญาตให้ `import` จาก **3 แหล่งนี้เท่านั้น**:
     ```ts
     import { Locator, Page } from '@playwright/test';
     import { test, expect, isPresentationMode, presentStep } from '../../helpers/cursor';
     import { waitForPrimeFacesAjax } from '../../helpers/primefaces';
     ```
   - *(ฟังก์ชันทั้งหมดที่มีจริงใน `../../helpers/primefaces` มีเฉพาะ: `waitForPrimeFacesAjax`, `login`, `moveCursorTo`, `smoothClick`, `smoothFill`, `setStepHud`, `setStepAction`, `describeLocatorLabel` เท่านั้น)*
   - ❌ **ห้าม** `import` helper ที่เขียนเองจากไฟล์อื่น (เช่น `import { fillInputNumber } from './helpers/...'`) เพราะเวลา DD อัปโหลดไฟล์เดียวขึ้นแอพจะพังด้วย `Cannot find module`
   - ✅ ฟังก์ชันช่วยเฉพาะหน้าจอทั้งหมด **ต้องเขียนไว้ในไฟล์ `.spec.ts` เดียวกันทั้งหมด**
2. **Path ของ `import` ต้องใช้ `../../helpers/...` เสมอ**
   - แอพเก็บไฟล์ลึก 2 ชั้นที่ `<Project>/<folder>/<file>.spec.ts`
3. **`SCREEN_URL` ต้องเป็น Relative Path ห้ามมี `/` นำหน้า**
   - ✅ ถูก: `const SCREEN_URL = 'pages/ar/arp01002.xhtml';`
   - ❌ ผิด: `const SCREEN_URL = '/pages/ar/arp01002.xhtml';` *(จะตัด context path ของ `BASE_URL` ทิ้งทำให้ 404)*
4. **ห้าม Hardcode URL / Username / Password**
   - อ่าน `TEST_USER` และ `TEST_PASS` จาก `process.env` เสมอ และใส่ `test.skip(!TEST_USER || !TEST_PASS, ...)`
   - เพื่อให้ใช้ค่าจากการตั้งค่าโปรเจกต์ (`⚙` ในแอพ) ได้ทุก Environment
5. **Marker & Safety Guard + ห้ามใช้ไฟล์แนบจากดิสก์ภายนอก**
   - ข้อมูลที่สร้างตอนทดสอบต้องติด Marker `E2E_AUTO_TEST_${Date.now()}` ในฟิลด์หมายเหตุ / ชื่อเรื่อง / คำอธิบาย
   - ก่อนสั่งลบรายการใดๆ **ต้อง assert ยืนยัน Marker `E2E_AUTO_TEST_` เสมอ** ห้ามเผลอลบข้อมูลจริงในระบบ
   - หากหน้าจอมีช่องอัปโหลดไฟล์แนบ ให้ใช้ **`Buffer` PNG 1×1 แบบ in-memory** ในโค้ด (ดูแม่แบบข้อ 5) เพื่อให้รันได้ทุกเครื่องโดยไม่ต้องพึ่งไฟล์รูปภายนอก

---

## 3. ขอบเขต Test Case มาตรฐาน

### A. ไฟล์ `<รหัส>-crud-keep.spec.ts` (ทดสอบแบบไม่ลบข้อมูล)
- ตั้งชื่อ `test.describe('<CODE> : <ชื่อหน้าจอ> (CRUD แบบไม่ลบข้อมูล)', ...)`
- **TC01:** ค้นหาตามเงื่อนไขหลายฟิลด์ ➔ ตรวจตารางผลลัพธ์ ➔ กดเริ่มใหม่และตรวจค่าถูกรีเซ็ต
- **TC02:** ตรวจสอบ Validation ฟอร์มเพิ่มใหม่ (ไม่กรอกฟิลด์บังคับแล้วกดบันทึก ต้องแสดงข้อความเตือน/ไม่หลุดเข้า DB)
- **TC03:** เพิ่มข้อมูลใหม่ *(ถ้ามีตาราง List ย่อย ให้เพิ่ม **4 แถว ➔ ลบแถวที่ 4 ➔ เหลือ 3 รายการ** + ทดสอบแนบไฟล์หากมี)* ➔ บันทึก ➔ ค้นหาเปิดกลับเข้ามาตรวจ (และเปิด Preview ไฟล์แนบหากมี) ➔ แก้ไขข้อมูล *(อ่านค่าเดิมแล้วบวกเพิ่มแบบไดนามิก ห้าม hardcode ลำดับแถวจาก DB)* ➔ บันทึกแก้ไข ➔ ค้นหาตรวจค่าใหม่ (**จบแค่นี้ ไม่ลบข้อมูลออก**)

### B. ไฟล์ `<รหัส>-crud-delete.spec.ts` (ทดสอบแบบลบข้อมูล)
- ตั้งชื่อ `test.describe('<CODE> : <ชื่อหน้าจอ> (CRUD แบบลบข้อมูล)', ...)`
- **TC01:** เพิ่มข้อมูลใหม่ *(ตาราง List ย่อย = **3 รายการ** + แนบไฟล์หากมี)* ➔ บันทึก ➔ ค้นหาเปิดตรวจ ➔ แก้ไข + ลบไฟล์แนบเดิม (หากมี) ➔ บันทึกแก้ไข ➔ เปิดกลับเข้ามาตรวจยอดใหม่ ➔ **ตรวจ Safety Guard (`E2E_AUTO_TEST_`)** ➔ กดลบและยืนยัน ➔ ค้นหาซ้ำต้องไม่พบ (`toHaveCount(0)` หรือกลับสู่สถานะว่าง)

### C. ไฟล์ `<รหัส>-report.spec.ts` / `-update.spec.ts` / `-process.spec.ts` (1 ไฟล์)
- **Report:** ค้นหาหลายเงื่อนไข + เริ่มใหม่ ➔ Validation (ถ้ามี) ➔ ทดสอบแสดงตัวอย่าง/ดาวน์โหลด PDF หรือ Excel
- **Update:** โหลดข้อมูลเดิม ➔ Validation ➔ แก้ไขและบันทึก ➔ รีเฟรชตรวจค่าใหม่ (และคืนค่าเดิมหากจำเป็น)
- **Process:** ค้นหารายการต้นทาง ➔ ตรวจ Validation ➔ กดประมวลผล/อนุมัติ ➔ ตรวจสถานะเปลี่ยนถูกต้อง

### D. มาตรฐาน Step HUD และ Thai HTML Report
- ครอบทุกขั้นตอนสำคัญด้วย:
  ```ts
  await presentStep(page, 'ขั้นตอน 1/5: <คำอธิบายภาษาไทยสั้นๆ>', async () => {
    // ...
  });
  ```
- ตั้ง timeout สำหรับเคส CRUD ที่ยาว:
  ```ts
  test.setTimeout(isPresentationMode() ? 240_000 : 120_000);
  ```

---

## 4. จุดตายที่ต้องระวัง (PrimeFaces 15 / JSF & Web Apps)

1. **ตรวจสอบ DOM จริงบนเซิร์ฟเวอร์ทดสอบก่อนเขียนเสมอ** อย่าเดา ID จากโค้ด local อย่างเดียว
2. **ห้ามใช้ `button[title="..."]` เด็ดขาด** — ใน Presentation Mode เมื่อเคอร์เซอร์ hover แล้ว PrimeFaces Tooltip จะลบ attribute `title` ออกจาก DOM ทำให้คลิกค้าง ให้ใช้ `[id$=":<id>"]` หรือ class เฉพาะของปุ่มแทน
3. **`<p:datePicker>`:**
   - กรอกด้วย `input.fill(dateStr, { force: true })` ➔ `press('Escape')` ➔ `press('Tab')` ➔ ตรวจปิด `.p-datepicker-panel:visible` ➔ `waitForPrimeFacesAjax(page)`
   - **เรียงลำดับกรอกฟิลด์จากซ้ายไปขวาตามหน้าจอจริง** เพื่อไม่ให้ `Tab` จากช่องก่อนหน้าไปโฟกัสเปิดปฏิทินค้างทับช่อง `<p:inputNumber>`
4. **`<p:inputNumber>`:**
   - ใช้ `[id$=":<id>_input"]` ➔ `click()` ➔ `press('ControlOrMeta+a')` ➔ `fill('100.00')` ➔ `press('Tab')` ➔ `waitForPrimeFacesAjax(page)` ➔ `expect.poll` ตรวจค่าตัวเลข
5. **`<p:autoComplete dropdown="true">`:**
   - กด `wrapper.locator('button.ui-autocomplete-dropdown').click()` ➔ รอ `*_panel` ➔ เลือกรายการที่มีข้อมูลฟิลด์พึ่งพาครบ (เช่น มีภูมิภาค)
6. **`<p:selectOneMenu>`:**
   - เจาะ panel ด้วย `[id="${menuId}_panel"]` เสมอเพื่อป้องกัน Strict Mode Violation
7. **แนบไฟล์ (`<cashier:attachPanel>`):**
   - อัปโหลดผ่าน `.cashier-attach-list input[type="file"]`
   - ตรวจไฟล์ที่การ์ด `.cashier-attach-file`
   - ลบผ่าน `button.cashier-attach-remove` *(ห้ามใช้ `[title="ลบ"]`)*
   - เปิดดู Preview ผ่าน `button.cashier-attach-action` (`เปิด`) ➔ ตรวจ `.cashier-attach-preview-dialog:visible` ➔ ปิดด้วย `.ui-dialog-titlebar-close`

---

## 5. แม่แบบ Local Helpers (Copy ใส่หัวไฟล์ `.spec.ts` ได้เลย)

```ts
import { Locator, Page } from '@playwright/test';
import { test, expect, isPresentationMode, presentStep } from '../../helpers/cursor';
import { waitForPrimeFacesAjax } from '../../helpers/primefaces';

const TEST_USER = process.env.TEST_USER || '';
const TEST_PASS = process.env.TEST_PASS || '';
const SCREEN_URL = 'pages/<module>/<screen>.xhtml'; // ห้ามมี / นำหน้า

// รูป PNG 1x1 แบบ in-memory (รันได้ทุกเครื่องโดยไม่ต้องมีไฟล์ภายนอก)
const SAMPLE_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  'base64'
);

function parseAmount(raw: string): number {
  const num = Number((raw || '0').replace(/,/g, '').trim());
  return Number.isFinite(num) ? num : 0;
}

function formatAmount(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function getTodayThaiDateString(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear() + 543);
  return `${dd}/${mm}/${yyyy}`;
}

async function selectPrimeSelectOneMenuByIndex(
  page: Page,
  menuWrapper: Locator,
  optionIndex: number
): Promise<string> {
  const menuId = await menuWrapper.getAttribute('id');
  await menuWrapper.locator('.ui-selectonemenu-trigger, .ui-selectonemenu-label').first().click();
  const panel = menuId
    ? page.locator(`[id="${menuId}_panel"]`)
    : page.locator('.ui-selectonemenu-panel:visible').last();
  await expect(panel).toBeVisible();
  const item = panel.locator('li.ui-selectonemenu-item').nth(optionIndex);
  await expect(item).toBeVisible();
  const labelText = ((await item.textContent()) || '').trim();
  await item.click();
  await expect(panel).toBeHidden();
  await waitForPrimeFacesAjax(page);
  return labelText;
}

async function selectFromAutoComplete(
  page: Page,
  idSuffix: string,
  preferredText?: string
): Promise<string> {
  const wrapper = page.locator(`[id$=":${idSuffix}"]`);
  const input = page.locator(`[id$=":${idSuffix}_input"]`);
  const panel = page.locator(`[id$=":${idSuffix}_panel"]`);
  await wrapper.locator('button.ui-autocomplete-dropdown').click();
  await expect(panel).toBeVisible({ timeout: 10_000 });
  const items = panel.locator('.ui-autocomplete-item');
  const target = preferredText ? items.filter({ hasText: preferredText }).first() : items.first();
  await expect(target).toBeVisible({ timeout: 10_000 });
  await target.click();
  await expect(panel).toBeHidden();
  await waitForPrimeFacesAjax(page);
  return (await input.inputValue()).trim();
}

async function fillPrimeDatePicker(page: Page, input: Locator, dateStr: string): Promise<void> {
  await input.scrollIntoViewIfNeeded();
  await input.fill(dateStr, { force: true });
  await input.press('Escape');
  await input.press('Tab');
  await page.waitForTimeout(250);
  const openCal = page.locator('.p-datepicker-panel:visible, .ui-datepicker:visible').first();
  if ((await openCal.count()) > 0) {
    await page.keyboard.press('Escape');
    await input.evaluate((el) => (el as HTMLElement).blur());
    await page.waitForTimeout(150);
  }
  await waitForPrimeFacesAjax(page);
  await expect(input).toHaveValue(dateStr);
  await expect(input).not.toHaveClass(/ui-state-error/);
}

async function fillPrimeInputNumber(page: Page, input: Locator, value: string): Promise<void> {
  await input.scrollIntoViewIfNeeded();
  await input.click();
  await input.press('ControlOrMeta+a');
  await input.fill(value);
  await input.press('Tab');
  await waitForPrimeFacesAjax(page);
  await expect
    .poll(async () => parseAmount(await input.inputValue()), { timeout: 5_000 })
    .toBeCloseTo(parseAmount(value), 2);
}

async function confirmAndExpectAlert(
  page: Page,
  expectedConfirmPattern: RegExp,
  expectedAlertPattern: RegExp
): Promise<void> {
  const confirmDialog = page.locator('[id$=":confirm"]');
  await expect(confirmDialog).toBeVisible();
  await expect(confirmDialog.locator('.scc-dialog-title')).toContainText(expectedConfirmPattern);
  await confirmDialog.locator('.ui-confirmdialog-yes').click();
  await waitForPrimeFacesAjax(page);

  const alertDialog = page.locator('[id$=":result:dlg"]');
  await expect(alertDialog).toBeVisible();
  await expect(alertDialog.locator('.scc-dialog-title')).toContainText(expectedAlertPattern);
  await page.locator('[id$=":result:ok"]').click();
  await expect(alertDialog).toBeHidden();
  await waitForPrimeFacesAjax(page);
}

async function uploadAttachmentFile(page: Page, filename: string): Promise<void> {
  const fileInput = page.locator('.cashier-attach-list input[type="file"]').first();
  await expect(fileInput).toBeAttached();
  await fileInput.setInputFiles({
    name: filename,
    mimeType: 'image/png',
    buffer: SAMPLE_PNG_BUFFER,
  });
  await waitForPrimeFacesAjax(page);
  await expect(page.locator('.cashier-attach-file').filter({ hasText: filename }).first()).toBeVisible({
    timeout: 10_000,
  });
}

async function removeAttachmentFile(page: Page, filename: string): Promise<void> {
  const card = page.locator('.cashier-attach-file').filter({ hasText: filename }).first();
  await expect(card).toBeVisible();
  await card.locator('button.cashier-attach-remove').click();
  await waitForPrimeFacesAjax(page);
  await expect(page.locator('.cashier-attach-file').filter({ hasText: filename })).toHaveCount(0);
}
```

---

## 6. ตัวอย่าง Prompt สำหรับสั่ง AI สร้างไฟล์หน้าจอใหม่

> ก๊อปปี้ข้อความด้านล่างไปวางพร้อมแนบไฟล์ `E2E_SPEC_GUIDE.md` นี้ให้ AI ได้เลย:

```text
กรุณาสร้างไฟล์ทดสอบ Playwright E2E สำหรับหน้าจอ [รหัสหน้าจอ เช่น ARP01003]
โดยปฏิบัติตามมาตรฐานในไฟล์ E2E_SPEC_GUIDE.md อย่างเคร่งครัด:
1. ตรวจสอบโครงสร้างหน้าจอและ DOM จริงก่อนเขียน
2. เขียนแบบ Self-Contained 100% (ใช้เฉพาะ import จาก @playwright/test, ../../helpers/cursor, ../../helpers/primefaces)
3. ถ้าเป็นหน้าจอ CRUD ที่ลบได้ ให้แยกสร้าง 2 ไฟล์ (<screen>-crud-keep.spec.ts และ <screen>-crud-delete.spec.ts)
   ถ้าไม่มีปุ่มลบ ให้สร้าง 1 ไฟล์ตามประเภท (-report / -update / -process)
4. ถ้ามีตารางรายการย่อยให้ทดสอบเพิ่ม 4 แถว ลบแถวที่ 4 เหลือ 3 รายการ และถ้ามีแนบไฟล์ให้ทดสอบอัปโหลด/ลบ/เปิดดูด้วย in-memory PNG
5. ทดสอบรันจริงแบบ --headed ให้ผ่านก่อนส่งมอบ (ไฟล์ -delete ต้องลบข้อมูลทดสอบสะอาด)
```

---

## 7. เช็กลิสต์ก่อนอัปโหลดขึ้นแอพ E2E Test Runner

- [ ] ตั้งชื่อไฟล์ตรงตามรูปแบบ (`-crud-keep.spec.ts` / `-crud-delete.spec.ts` / `-report.spec.ts` / `-update.spec.ts` / `-process.spec.ts`)
- [ ] ไม่มี `import` ไฟล์ helper นอกเหนือจาก `../../helpers/cursor` และ `../../helpers/primefaces`
- [ ] `SCREEN_URL` ไม่มี `/` นำหน้า และไม่มีการ hardcode URL / Username / Password
- [ ] มี Marker `E2E_AUTO_TEST_` และ Safety Guard ก่อนลบข้อมูล
- [ ] ทดลองลากไฟล์ `.spec.ts` วางบนแอพ **E2E Test Runner** (หรือกดปุ่ม **`นำเข้าไฟล์`**) ➔ ตรวจสอบว่าเข้ากลุ่มรหัสหน้าจอและฝั่งซ้าย/ขวาถูกต้อง ➔ กด **`▶ รันทดสอบ`** ผ่านครบ
