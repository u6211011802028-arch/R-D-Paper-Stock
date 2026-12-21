import { jsPDF } from 'jspdf';
import { CatalogItem, MonthlyEntryRow } from '../types/stock';

export interface PurchaseFormRow {
  itemId: string;
  name: string;
  orderQty: number;
  unit: string;
  remainingQty: number;
  note: string;
}

export interface PurchaseFormSettings {
  department: string;
  requester: string;
  approver: string;
  useBuddhistYear: boolean;
}

export interface PurchaseFormPayload {
  title: string;
  requestDateIso: string; // YYYY-MM-DD
  stockAsOfDateIso: string; // YYYY-MM-DD
  approverDateIso: string; // '' or YYYY-MM-DD
  settings: PurchaseFormSettings;
  rows: PurchaseFormRow[];
  monthKey: string;
}

const SETTINGS_STORAGE_KEY = 'rd_paper_stock_form_settings_v1';

export const DEFAULT_PURCHASE_FORM_SETTINGS: PurchaseFormSettings = {
  department: 'ออกแบบ',
  requester: '',
  approver: '',
  useBuddhistYear: false,
};

export function loadPurchaseFormSettings(): PurchaseFormSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PURCHASE_FORM_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PurchaseFormSettings>;
    return {
      department:
        typeof parsed.department === 'string'
          ? parsed.department
          : DEFAULT_PURCHASE_FORM_SETTINGS.department,
      requester: typeof parsed.requester === 'string' ? parsed.requester : '',
      approver: typeof parsed.approver === 'string' ? parsed.approver : '',
      useBuddhistYear: Boolean(parsed.useBuddhistYear),
    };
  } catch {
    return { ...DEFAULT_PURCHASE_FORM_SETTINGS };
  }
}

export function savePurchaseFormSettings(settings: PurchaseFormSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Formats YYYY-MM-DD as DD/MM/YY matching the user's attached form (e.g. 30/10/26).
 */
export function formatShortFormDate(isoDate: string, useBuddhistYear = false): string {
  if (!isoDate) return '';
  const [yStr, mStr, dStr] = isoDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!y || !m || !d) return isoDate;
  const yearVal = useBuddhistYear ? y + 543 : y;
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${String(yearVal).slice(-2)}`;
}

/**
 * Maps catalog items to readable names matching the attached purchase request form.
 */
export function getPurchaseFormItemName(item: CatalogItem): string {
  const cat = item.category.trim();
  const sku = item.skuCode.trim();

  if (cat.includes('พลาสติกเคลือบ')) {
    return `แผ่นเคลือบ${sku}`;
  }
  if (cat.includes('กระดาษธรรมดา')) {
    return `กระดาษธรรมดา ${sku}`;
  }
  if (sku.length <= 4) {
    return `${cat} ${sku}`;
  }
  return sku;
}

export function buildPurchaseFormRows(
  catalog: CatalogItem[],
  rowMap: Record<string, MonthlyEntryRow>,
  onlyOrdered: boolean
): PurchaseFormRow[] {
  const activeOrPresent = [...catalog]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .filter((item) => item.active || Boolean(rowMap[item.id]));

  const rows: PurchaseFormRow[] = [];
  for (const item of activeOrPresent) {
    const entry = rowMap[item.id];
    const orderQty = entry ? Math.max(0, Math.floor(Number(entry.orderMore) || 0)) : 0;
    const remainingQty = entry ? Math.max(0, Math.floor(Number(entry.remaining) || 0)) : 0;
    if (onlyOrdered && orderQty <= 0) continue;
    rows.push({
      itemId: item.id,
      name: getPurchaseFormItemName(item),
      orderQty,
      unit: item.unit || 'แพ็ค',
      remainingQty,
      note: entry?.note ?? '',
    });
  }
  return rows;
}

// High-resolution A4 Landscape canvas dimensions (~212 DPI)
const CANVAS_W = 2480;
const CANVAS_H = 1754;
const FONT_FAMILY = '"IBM Plex Sans Thai", "Plus Jakarta Sans", sans-serif';

function drawDottedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number
) {
  ctx.save();
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  align: CanvasTextAlign = 'left'
) {
  ctx.save();
  ctx.textAlign = align;
  let output = text;
  if (ctx.measureText(output).width > maxWidth) {
    while (output.length > 1 && ctx.measureText(`${output}…`).width > maxWidth) {
      output = output.slice(0, -1);
    }
    output = `${output}…`;
  }
  ctx.fillText(output, x, y);
  ctx.restore();
}

function renderSinglePageCanvas(
  payload: PurchaseFormPayload,
  pageRows: PurchaseFormRow[],
  pageIndex: number,
  totalPages: number,
  minRows: number,
  rowHeight: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d')!;

  // White paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Outer geometry matching the attached PDF proportions
  const tableX = 95;
  const tableW = 2290;
  const colWidths = [220, 760, 210, 210, 420, 470];
  const colX: number[] = [tableX];
  for (let i = 0; i < colWidths.length; i += 1) {
    colX.push(colX[i] + colWidths[i]);
  }

  const titleH = 98;
  const headerH = 148;
  const displayRowCount = Math.max(minRows, pageRows.length);
  const bodyH = displayRowCount * rowHeight;
  const footerH = 300;
  const totalH = titleH + headerH + bodyH + footerH;

  // Center vertically on the A4 landscape sheet
  const startY = Math.max(64, Math.round((CANVAS_H - totalH) / 2));
  const titleY = startY;
  const headerY = titleY + titleH;
  const bodyY = headerY + headerH;
  const footerY = bodyY + bodyH;

  const requestDateShort = formatShortFormDate(
    payload.requestDateIso,
    payload.settings.useBuddhistYear
  );
  const stockDateShort = formatShortFormDate(
    payload.stockAsOfDateIso,
    payload.settings.useBuddhistYear
  );
  const approverDateShort = formatShortFormDate(
    payload.approverDateIso,
    payload.settings.useBuddhistYear
  );

  // Draw Title Text
  ctx.fillStyle = '#000000';
  ctx.font = `600 40px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleText =
    totalPages > 1
      ? `${payload.title} (หน้า ${pageIndex + 1}/${totalPages})`
      : payload.title;
  ctx.fillText(titleText, tableX + tableW / 2, titleY + titleH / 2 + 2);

  // Header Labels
  ctx.font = `500 32px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const headerMidY = headerY + headerH / 2;
  ctx.fillText('วัน /เดือน/ปี', colX[0] + colWidths[0] / 2, headerMidY);
  ctx.fillText('รายการสินค้า', colX[1] + colWidths[1] / 2, headerMidY);
  ctx.fillText('จำนวน', colX[2] + colWidths[2] / 2, headerMidY);
  ctx.fillText('หน่วย', colX[3] + colWidths[3] / 2, headerMidY);
  ctx.fillText('หมายเหตุ', colX[5] + colWidths[5] / 2, headerMidY);

  // Column 5 two-line header with underlined stock date
  ctx.fillText('จำนวนสินค้าคงเหลือ', colX[4] + colWidths[4] / 2, headerY + 48);
  ctx.font = `500 28px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const asOfLabel = 'ณ วันที่';
  const labelW = ctx.measureText(asOfLabel).width;
  const lineW = 190;
  const groupStartX = colX[4] + (colWidths[4] - (labelW + 16 + lineW)) / 2;
  ctx.fillText(asOfLabel, groupStartX, headerY + 104);

  const dateLineStart = groupStartX + labelW + 16;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(dateLineStart, headerY + 122);
  ctx.lineTo(dateLineStart + lineW, headerY + 122);
  ctx.stroke();

  ctx.font = `500 34px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.fillText(stockDateShort, dateLineStart + lineW / 2, headerY + 96);

  // Draw Data Rows
  const dataFontSize = rowHeight >= 66 ? 33 : 27;
  ctx.font = `400 ${dataFontSize}px ${FONT_FAMILY}`;
  ctx.textBaseline = 'middle';

  for (let i = 0; i < displayRowCount; i += 1) {
    const r = pageRows[i];
    const ry = bodyY + i * rowHeight;
    const midY = ry + rowHeight / 2 + 1;

    if (r) {
      // Only show request date on first data row (matching the reference PDF)
      if (i === 0) {
        ctx.textAlign = 'center';
        ctx.fillText(requestDateShort, colX[0] + colWidths[0] / 2, midY);
      }

      drawTruncatedText(ctx, r.name, colX[1] + 20, midY, colWidths[1] - 36, 'left');
      drawTruncatedText(
        ctx,
        String(r.orderQty),
        colX[2] + 22,
        midY,
        colWidths[2] - 40,
        'left'
      );
      drawTruncatedText(ctx, r.unit, colX[3] + 22, midY, colWidths[3] - 40, 'left');
      drawTruncatedText(
        ctx,
        String(r.remainingQty),
        colX[4] + 22,
        midY,
        colWidths[4] - 40,
        'left'
      );
      if (r.note) {
        ctx.font = `400 ${Math.max(22, dataFontSize - 4)}px ${FONT_FAMILY}`;
        drawTruncatedText(ctx, r.note, colX[5] + 18, midY, colWidths[5] - 32, 'left');
        ctx.font = `400 ${dataFontSize}px ${FONT_FAMILY}`;
      }
    }

    // Horizontal row border
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tableX, ry + rowHeight);
    ctx.lineTo(tableX + tableW, ry + rowHeight);
    ctx.stroke();
  }

  // Draw Grid Lines (Title separator, Header separator, Vertical dividers in Header+Body)
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(tableX, headerY);
  ctx.lineTo(tableX + tableW, headerY);
  ctx.moveTo(tableX, bodyY);
  ctx.lineTo(tableX + tableW, bodyY);
  ctx.stroke();

  ctx.lineWidth = 3.5;
  for (let c = 1; c < colX.length - 1; c += 1) {
    ctx.beginPath();
    ctx.moveTo(colX[c], headerY);
    ctx.lineTo(colX[c], footerY);
    ctx.stroke();
  }

  // Outer thick black rectangle around the entire form
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 5;
  ctx.strokeRect(tableX, titleY, tableW, totalH);

  // Footer signature section
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'middle';

  // Department row
  const deptY = footerY + 72;
  ctx.font = `400 28px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const deptLabelX = tableX + 350;
  ctx.fillText('แผนก :', deptLabelX, deptY);
  const deptLineStart = deptLabelX + 98;
  const deptLineEnd = deptLineStart + 410;
  drawDottedLine(ctx, deptLineStart, deptLineEnd, deptY + 12);
  if (payload.settings.department.trim()) {
    ctx.font = `500 32px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      payload.settings.department.trim(),
      (deptLineStart + deptLineEnd) / 2,
      deptY - 8
    );
  }

  // Requester (Left)
  const sigY = footerY + 190;
  const sigDateY = footerY + 244;

  ctx.font = `400 28px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const reqLabelX = tableX + 330;
  ctx.fillText('ผู้ร้องขอ :', reqLabelX, sigY);
  const reqLineStart = reqLabelX + 120;
  const reqLineEnd = reqLineStart + 420;
  drawDottedLine(ctx, reqLineStart, reqLineEnd, sigY + 12);
  if (payload.settings.requester.trim()) {
    ctx.font = `400 30px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      payload.settings.requester.trim(),
      (reqLineStart + reqLineEnd) / 2,
      sigY - 8
    );
  }

  ctx.font = `400 28px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const reqDateLabelX = tableX + 425;
  ctx.fillText('วันที่ :', reqDateLabelX, sigDateY);
  const reqDateLineStart = reqDateLabelX + 82;
  const reqDateLineEnd = reqDateLineStart + 280;
  drawDottedLine(ctx, reqDateLineStart, reqDateLineEnd, sigDateY + 12);
  if (requestDateShort) {
    ctx.font = `400 32px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(requestDateShort, (reqDateLineStart + reqDateLineEnd) / 2, sigDateY - 8);
  }

  // Approver (Right)
  ctx.font = `400 28px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const appLabelX = tableX + 1580;
  ctx.fillText('ผู้อนุมัติ :', appLabelX, sigY);
  const appLineStart = appLabelX + 122;
  const appLineEnd = appLineStart + 420;
  drawDottedLine(ctx, appLineStart, appLineEnd, sigY + 12);
  if (payload.settings.approver.trim()) {
    ctx.font = `400 30px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      payload.settings.approver.trim(),
      (appLineStart + appLineEnd) / 2,
      sigY - 8
    );
  }

  ctx.font = `400 28px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const appDateLabelX = tableX + 1675;
  ctx.fillText('วันที่ :', appDateLabelX, sigDateY);
  const appDateLineStart = appDateLabelX + 82;
  const appDateLineEnd = appDateLineStart + 280;
  drawDottedLine(ctx, appDateLineStart, appDateLineEnd, sigDateY + 12);
  if (approverDateShort) {
    ctx.font = `400 32px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(approverDateShort, (appDateLineStart + appDateLineEnd) / 2, sigDateY - 8);
  }

  return canvas;
}

function paginateRows(rows: PurchaseFormRow[]): {
  pages: PurchaseFormRow[][];
  minRows: number;
  rowHeight: number;
} {
  if (rows.length <= 12) {
    return {
      pages: [rows],
      minRows: 10,
      rowHeight: 70,
    };
  }
  if (rows.length <= 16) {
    return {
      pages: [rows],
      minRows: rows.length,
      rowHeight: 58,
    };
  }
  // Paginate cleanly for very large catalogs
  const perPage = 14;
  const pages: PurchaseFormRow[][] = [];
  for (let i = 0; i < rows.length; i += perPage) {
    pages.push(rows.slice(i, i + perPage));
  }
  return {
    pages,
    minRows: 10,
    rowHeight: 62,
  };
}

export async function renderPurchaseFormCanvases(
  payload: PurchaseFormPayload
): Promise<HTMLCanvasElement[]> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  const { pages, minRows, rowHeight } = paginateRows(payload.rows);
  return pages.map((pageRows, idx) =>
    renderSinglePageCanvas(payload, pageRows, idx, pages.length, minRows, rowHeight)
  );
}

export async function downloadPurchaseFormPdf(payload: PurchaseFormPayload): Promise<string> {
  const canvases = await renderPurchaseFormCanvases(payload);
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  canvases.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage('a4', 'landscape');
    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, 297, 210, undefined, 'FAST');
  });

  const filename = `แบบฟอร์มขออนุมัติซื้อของใช้สำนักงาน-${payload.monthKey}.pdf`;
  pdf.save(filename);
  return filename;
}

export async function downloadPurchaseFormPng(payload: PurchaseFormPayload): Promise<string> {
  const canvases = await renderPurchaseFormCanvases(payload);
  const first = canvases[0];
  const filename = `แบบฟอร์มขออนุมัติซื้อของใช้สำนักงาน-${payload.monthKey}.png`;
  const link = document.createElement('a');
  link.download = filename;
  link.href = first.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return filename;
}
