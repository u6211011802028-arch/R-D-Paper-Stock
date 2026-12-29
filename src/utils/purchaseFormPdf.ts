import fontkit from '@pdf-lib/fontkit';
import {
  PDFArray,
  PDFBool,
  PDFDocument,
  PDFFont,
  PDFName,
  PDFNumber,
  PDFString,
} from 'pdf-lib';
import { formatDateDmy } from '../data/initialData';
import { CatalogItem, MonthlyEntryRow } from '../types/stock';

export interface PurchaseFormRow {
  itemId: string;
  rowDate?: string;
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
  requesterSignature: string | null;
  approverSignature: string | null;
  signatureCleanBg: boolean;
  showTotalInNote: boolean;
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
  requesterSignature: null,
  approverSignature: null,
  signatureCleanBg: true,
  showTotalInNote: true,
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
      requesterSignature:
        typeof parsed.requesterSignature === 'string' ? parsed.requesterSignature : null,
      approverSignature:
        typeof parsed.approverSignature === 'string' ? parsed.approverSignature : null,
      signatureCleanBg:
        typeof parsed.signatureCleanBg === 'boolean' ? parsed.signatureCleanBg : true,
      showTotalInNote:
        typeof parsed.showTotalInNote === 'boolean' ? parsed.showTotalInNote : true,
    };
  } catch {
    return { ...DEFAULT_PURCHASE_FORM_SETTINGS };
  }
}

export function savePurchaseFormSettings(settings: PurchaseFormSettings): boolean {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

/**
 * Resizes an uploaded signature image and converts it to a compact PNG data URL.
 */
export async function processSignatureImageFile(
  file: File
): Promise<{ dataUrl: string } | { error: string }> {
  const hasImageMime = file.type.startsWith('image/');
  const hasImageExt = /\.(png|jpe?g|webp|gif|bmp|svg|heic|heif)$/i.test(file.name);
  if (!hasImageMime && !hasImageExt) {
    return { error: 'กรุณาเลือกไฟล์รูปภาพ (PNG, JPG หรือ WebP)' };
  }

  try {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('read_failed'));
      reader.readAsDataURL(file);
    });

    if (!rawDataUrl) {
      return { error: 'ไม่สามารถอ่านไฟล์รูปภาพได้ กรุณาลองอีกครั้ง' };
    }

    const img = await loadImageElement(rawDataUrl);
    if (!img) {
      return { error: 'ไฟล์รูปภาพไม่รองรับหรือไม่สมบูรณ์ กรุณาลองไฟล์ PNG หรือ JPG' };
    }

    const maxW = 700;
    const maxH = 280;
    const scale = Math.min(1, maxW / img.width, maxH / img.height);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { error: 'เบราว์เซอร์ไม่รองรับการประมวลผลรูปภาพ' };

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    return { dataUrl: canvas.toDataURL('image/png') };
  } catch {
    return { error: 'ไม่สามารถประมวลผลรูปภาพได้ กรุณาลองไฟล์อื่น' };
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawSignatureImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  lineStartX: number,
  lineEndX: number,
  lineY: number,
  cleanWhiteBg: boolean
) {
  const maxW = Math.max(160, lineEndX - lineStartX - 30);
  const maxH = 98;
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  const drawX = lineStartX + (lineEndX - lineStartX - drawW) / 2;
  const drawY = lineY - drawH + 4;

  ctx.save();
  if (cleanWhiteBg) {
    // Offscreen gently boosts light paper background to pure white so multiply hides it cleanly
    const tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(drawW));
    tmp.height = Math.max(1, Math.round(drawH));
    const tctx = tmp.getContext('2d');
    if (tctx) {
      tctx.drawImage(img, 0, 0, tmp.width, tmp.height);
      const imageData = tctx.getImageData(0, 0, tmp.width, tmp.height);
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a < 15) continue;
        // Calculate perceived luminance
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (lum > 215) {
          d[i + 3] = 0;
        }
      }
      tctx.putImageData(imageData, 0, 0);
      ctx.drawImage(tmp, drawX, drawY, drawW, drawH);
      ctx.restore();
      return;
    }
  }
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();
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

/**
 * Formats the PDF note cell, optionally including the auto-calculated post-order total
 * (คงเหลือ + สั่งเพิ่ม) so the calculation is clearly visible on the official 6-column form.
 */
export function formatPurchaseRowNote(
  row: Pick<PurchaseFormRow, 'remainingQty' | 'orderQty' | 'unit' | 'note'>,
  showTotalInNote: boolean
): string {
  const baseNote = (row.note ?? '').trim();
  if (!showTotalInNote || row.orderQty <= 0) {
    return baseNote;
  }
  const total = row.remainingQty + row.orderQty;
  const totalText = `รวมหลังสั่ง ${total} ${row.unit || 'แพ็ค'}`;
  if (!baseNote) return totalText;
  if (baseNote.includes('รวมหลังสั่ง')) return baseNote;
  return `${baseNote} (${totalText})`;
}

// High-resolution A4 Landscape canvas dimensions (~212 DPI)
const CANVAS_W = 2480;
const CANVAS_H = 1754;
const FONT_FAMILY = '"TH Sarabun New", "IBM Plex Sans Thai", sans-serif';

let cachedSarabunBytes: Uint8Array | null = null;
let sarabunFaceRegistered = false;

function getFontCandidateUrls(filename: string): string[] {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return Array.from(
    new Set([
      `${normalizedBase}fonts/${filename}`,
      `./fonts/${filename}`,
      `fonts/${filename}`,
      `/fonts/${filename}`,
    ])
  );
}

async function fetchFontBytesWithFallback(filename: string): Promise<Uint8Array | null> {
  for (const url of getFontCandidateUrls(filename)) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html')) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      // Guard against SPA HTML fallbacks; real THSarabunNew TTFs are >100KB
      if (bytes.byteLength > 10000) {
        return bytes;
      }
    } catch {
      // Try next candidate URL
    }
  }
  return null;
}

async function ensureSarabunLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  if (!sarabunFaceRegistered && typeof FontFace !== 'undefined') {
    sarabunFaceRegistered = true;
    try {
      const baseUrl = import.meta.env.BASE_URL || '/';
      const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
      const regularFace = new FontFace(
        'TH Sarabun New',
        `url("${normalizedBase}fonts/THSarabunNew.ttf") format("truetype")`,
        { weight: '400', style: 'normal' }
      );
      const boldFace = new FontFace(
        'TH Sarabun New',
        `url("${normalizedBase}fonts/THSarabunNew-Bold.ttf") format("truetype")`,
        { weight: '700', style: 'normal' }
      );
      const loaded = await Promise.allSettled([regularFace.load(), boldFace.load()]);
      for (const item of loaded) {
        if (item.status === 'fulfilled') {
          document.fonts.add(item.value);
        }
      }
    } catch {
      // Ignore if CSS @font-face already registered the font
    }
  }
  try {
    await Promise.all([
      document.fonts.load('400 46px "TH Sarabun New"'),
      document.fonts.load('700 56px "TH Sarabun New"'),
    ]);
  } catch {
    // Fallback gracefully if fonts API rejects
  }
  await document.fonts.ready;
}

async function fetchSarabunFontBytes(): Promise<Uint8Array | null> {
  if (cachedSarabunBytes) return cachedSarabunBytes;
  const bytes = await fetchFontBytesWithFallback('THSarabunNew.ttf');
  if (bytes) {
    cachedSarabunBytes = bytes;
  }
  return cachedSarabunBytes;
}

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

interface CanvasRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface RowFieldRects {
  dateRect: CanvasRect;
  itemRect: CanvasRect;
  qtyRect: CanvasRect;
  unitRect: CanvasRect;
  remainRect: CanvasRect;
  noteRect: CanvasRect;
  initialDate: string;
  initialItem: string;
  initialQty: string;
  initialUnit: string;
  initialRemain: string;
  initialNote: string;
}

interface RenderedPageResult {
  canvas: HTMLCanvasElement;
  requesterSigRect: CanvasRect;
  approverSigRect: CanvasRect;
  stockAsOfDateRect: CanvasRect;
  requesterDateRect: CanvasRect;
  approverDateRect: CanvasRect;
  departmentRect: CanvasRect;
  rowFields: RowFieldRects[];
  rowFontSizePt: number;
}

function renderSinglePageCanvas(
  payload: PurchaseFormPayload,
  pageRows: PurchaseFormRow[],
  pageIndex: number,
  totalPages: number,
  minRows: number,
  rowHeight: number,
  requesterSigImg: HTMLImageElement | null,
  approverSigImg: HTMLImageElement | null,
  interactiveMode = false
): RenderedPageResult {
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
  const hasAnySigOrName =
    Boolean(requesterSigImg && payload.settings.requester.trim()) ||
    Boolean(approverSigImg && payload.settings.approver.trim());
  const footerH = hasAnySigOrName ? 336 : 300;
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

  // Draw Title Text (TH Sarabun New optical size calibrated to match official Thai forms)
  ctx.fillStyle = '#000000';
  ctx.font = `700 60px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleText =
    totalPages > 1
      ? `${payload.title} (หน้า ${pageIndex + 1}/${totalPages})`
      : payload.title;
  ctx.fillText(titleText, tableX + tableW / 2, titleY + titleH / 2 + 2);

  // Header Labels
  ctx.font = `700 46px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const headerMidY = headerY + headerH / 2;
  ctx.fillText('วัน /เดือน/ปี', colX[0] + colWidths[0] / 2, headerMidY);
  ctx.fillText('รายการสินค้า', colX[1] + colWidths[1] / 2, headerMidY);
  ctx.fillText('จำนวน', colX[2] + colWidths[2] / 2, headerMidY);
  ctx.fillText('หน่วย', colX[3] + colWidths[3] / 2, headerMidY);
  ctx.fillText('หมายเหตุ', colX[5] + colWidths[5] / 2, headerMidY);

  // Column 5 two-line header with underlined stock date
  ctx.fillText('จำนวนสินค้าคงเหลือ', colX[4] + colWidths[4] / 2, headerY + 46);
  ctx.font = `400 42px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const asOfLabel = 'ณ วันที่';
  const labelW = ctx.measureText(asOfLabel).width;
  const lineW = 196;
  const groupStartX = colX[4] + (colWidths[4] - (labelW + 16 + lineW)) / 2;
  ctx.fillText(asOfLabel, groupStartX, headerY + 104);

  const dateLineStart = groupStartX + labelW + 16;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(dateLineStart, headerY + 122);
  ctx.lineTo(dateLineStart + lineW, headerY + 122);
  ctx.stroke();

  ctx.font = `700 48px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  if (!interactiveMode) {
    ctx.fillText(stockDateShort, dateLineStart + lineW / 2, headerY + 98);
  }

  // Draw Data Rows
  const dataFontSize = rowHeight >= 66 ? 48 : 38;
  ctx.font = `400 ${dataFontSize}px ${FONT_FAMILY}`;
  ctx.textBaseline = 'middle';

  const rowFields: RowFieldRects[] = [];

  for (let i = 0; i < displayRowCount; i += 1) {
    const r = pageRows[i];
    const ry = bodyY + i * rowHeight;
    const midY = ry + rowHeight / 2 + 1;

    const effectiveNote = r
      ? formatPurchaseRowNote(r, payload.settings.showTotalInNote)
      : '';
    const initialDate = r
      ? r.rowDate !== undefined
        ? r.rowDate
        : i === 0
          ? requestDateShort
          : ''
      : '';
    const initialItem = r ? r.name : '';
    const initialQty = r ? String(r.orderQty) : '';
    const initialUnit = r ? r.unit : '';
    const initialRemain = r ? String(r.remainingQty) : '';
    const initialNote = effectiveNote;

    // Save exact field coordinates for every row (including empty rows so users can type extra items in PDF)
    const padY = 3;
    rowFields.push({
      dateRect: {
        left: colX[0] + 6,
        top: ry + padY,
        right: colX[1] - 6,
        bottom: ry + rowHeight - padY,
      },
      itemRect: {
        left: colX[1] + 8,
        top: ry + padY,
        right: colX[2] - 6,
        bottom: ry + rowHeight - padY,
      },
      qtyRect: {
        left: colX[2] + 8,
        top: ry + padY,
        right: colX[3] - 6,
        bottom: ry + rowHeight - padY,
      },
      unitRect: {
        left: colX[3] + 8,
        top: ry + padY,
        right: colX[4] - 6,
        bottom: ry + rowHeight - padY,
      },
      remainRect: {
        left: colX[4] + 8,
        top: ry + padY,
        right: colX[5] - 6,
        bottom: ry + rowHeight - padY,
      },
      noteRect: {
        left: colX[5] + 8,
        top: ry + padY,
        right: colX[6] - 6,
        bottom: ry + rowHeight - padY,
      },
      initialDate,
      initialItem,
      initialQty,
      initialUnit,
      initialRemain,
      initialNote,
    });

    if (r && !interactiveMode) {
      if (initialDate) {
        ctx.textAlign = 'center';
        drawTruncatedText(ctx, initialDate, colX[0] + colWidths[0] / 2, midY, colWidths[0] - 18, 'center');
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
      if (effectiveNote) {
        ctx.font = `400 ${Math.max(32, dataFontSize - 6)}px ${FONT_FAMILY}`;
        drawTruncatedText(ctx, effectiveNote, colX[5] + 18, midY, colWidths[5] - 32, 'left');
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
  const deptY = footerY + (hasAnySigOrName ? 60 : 72);
  ctx.font = `400 42px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const deptLabelX = tableX + 350;
  ctx.fillText('แผนก :', deptLabelX, deptY);
  const deptLineStart = deptLabelX + 96;
  const deptLineEnd = deptLineStart + 410;
  drawDottedLine(ctx, deptLineStart, deptLineEnd, deptY + 14);
  if (payload.settings.department.trim() && !interactiveMode) {
    ctx.font = `700 48px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      payload.settings.department.trim(),
      (deptLineStart + deptLineEnd) / 2,
      deptY - 8
    );
  }

  // Requester (Left) & Approver (Right)
  const sigY = footerY + 190;
  const sigDateY = footerY + (hasAnySigOrName ? 286 : 244);
  const sigLineY = sigY + 12;

  ctx.font = `400 42px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const reqLabelX = tableX + 330;
  ctx.fillText('ผู้ร้องขอ :', reqLabelX, sigY);
  const reqLineStart = reqLabelX + 122;
  const reqLineEnd = reqLineStart + 420;
  drawDottedLine(ctx, reqLineStart, reqLineEnd, sigLineY);
  if (requesterSigImg) {
    drawSignatureImage(
      ctx,
      requesterSigImg,
      reqLineStart,
      reqLineEnd,
      sigLineY,
      payload.settings.signatureCleanBg
    );
    if (payload.settings.requester.trim()) {
      ctx.font = `400 36px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `(${payload.settings.requester.trim()})`,
        (reqLineStart + reqLineEnd) / 2,
        sigLineY + 26
      );
    }
  } else if (payload.settings.requester.trim()) {
    ctx.font = `400 46px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      payload.settings.requester.trim(),
      (reqLineStart + reqLineEnd) / 2,
      sigY - 8
    );
  }

  ctx.font = `400 42px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const reqDateLabelX = tableX + 425;
  ctx.fillText('วันที่ :', reqDateLabelX, sigDateY);
  const reqDateLineStart = reqDateLabelX + 78;
  const reqDateLineEnd = reqDateLineStart + 280;
  drawDottedLine(ctx, reqDateLineStart, reqDateLineEnd, sigDateY + 12);
  if (requestDateShort && !interactiveMode) {
    ctx.font = `400 46px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(requestDateShort, (reqDateLineStart + reqDateLineEnd) / 2, sigDateY - 8);
  }

  // Approver (Right)
  ctx.font = `400 42px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const appLabelX = tableX + 1580;
  ctx.fillText('ผู้อนุมัติ :', appLabelX, sigY);
  const appLineStart = appLabelX + 124;
  const appLineEnd = appLineStart + 420;
  drawDottedLine(ctx, appLineStart, appLineEnd, sigLineY);
  if (approverSigImg) {
    drawSignatureImage(
      ctx,
      approverSigImg,
      appLineStart,
      appLineEnd,
      sigLineY,
      payload.settings.signatureCleanBg
    );
    if (payload.settings.approver.trim()) {
      ctx.font = `400 36px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `(${payload.settings.approver.trim()})`,
        (appLineStart + appLineEnd) / 2,
        sigLineY + 26
      );
    }
  } else if (payload.settings.approver.trim()) {
    ctx.font = `400 46px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      payload.settings.approver.trim(),
      (appLineStart + appLineEnd) / 2,
      sigY - 8
    );
  }

  ctx.font = `400 42px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  const appDateLabelX = tableX + 1675;
  ctx.fillText('วันที่ :', appDateLabelX, sigDateY);
  const appDateLineStart = appDateLabelX + 78;
  const appDateLineEnd = appDateLineStart + 280;
  drawDottedLine(ctx, appDateLineStart, appDateLineEnd, sigDateY + 12);
  if (approverDateShort && !interactiveMode) {
    ctx.font = `400 46px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(approverDateShort, (appDateLineStart + appDateLineEnd) / 2, sigDateY - 8);
  }

  return {
    canvas,
    requesterSigRect: {
      left: reqLineStart,
      top: sigLineY - 102,
      right: reqLineEnd,
      bottom: sigLineY + 2,
    },
    approverSigRect: {
      left: appLineStart,
      top: sigLineY - 102,
      right: appLineEnd,
      bottom: sigLineY + 2,
    },
    stockAsOfDateRect: {
      left: dateLineStart,
      top: headerY + 62,
      right: dateLineStart + lineW,
      bottom: headerY + 120,
    },
    requesterDateRect: {
      left: reqDateLineStart,
      top: sigDateY - 34,
      right: reqDateLineEnd,
      bottom: sigDateY + 10,
    },
    approverDateRect: {
      left: appDateLineStart,
      top: sigDateY - 34,
      right: appDateLineEnd,
      bottom: sigDateY + 10,
    },
    departmentRect: {
      left: deptLineStart,
      top: deptY - 46,
      right: deptLineEnd,
      bottom: deptY + 12,
    },
    rowFields,
    rowFontSizePt: rowHeight >= 66 ? 15 : 12,
  };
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

export async function renderPurchaseFormPages(
  payload: PurchaseFormPayload,
  options?: { interactiveMode?: boolean }
): Promise<RenderedPageResult[]> {
  await ensureSarabunLoaded();
  const [requesterSigImg, approverSigImg] = await Promise.all([
    payload.settings.requesterSignature
      ? loadImageElement(payload.settings.requesterSignature)
      : Promise.resolve(null),
    payload.settings.approverSignature
      ? loadImageElement(payload.settings.approverSignature)
      : Promise.resolve(null),
  ]);
  const { pages, minRows, rowHeight } = paginateRows(payload.rows);
  return pages.map((pageRows, idx) =>
    renderSinglePageCanvas(
      payload,
      pageRows,
      idx,
      pages.length,
      minRows,
      rowHeight,
      requesterSigImg,
      approverSigImg,
      Boolean(options?.interactiveMode)
    )
  );
}

export async function renderPurchaseFormCanvases(
  payload: PurchaseFormPayload
): Promise<HTMLCanvasElement[]> {
  const results = await renderPurchaseFormPages(payload);
  return results.map((r) => r.canvas);
}

const A4_LANDSCAPE_W_PT = 841.89;
const A4_LANDSCAPE_H_PT = 595.28;

function canvasRectToPdfRect(rect: CanvasRect) {
  const sx = A4_LANDSCAPE_W_PT / CANVAS_W;
  const sy = A4_LANDSCAPE_H_PT / CANVAS_H;
  return {
    x: rect.left * sx,
    y: A4_LANDSCAPE_H_PT - rect.bottom * sy,
    width: (rect.right - rect.left) * sx,
    height: (rect.bottom - rect.top) * sy,
  };
}

/**
 * Adds an Adobe Acrobat-compatible clickable image button field (_af_image)
 * identical to the user's original PDF so users can click directly inside Acrobat/Foxit
 * to insert a signature image.
 */
function addInteractiveImageField(
  pdfDoc: PDFDocument,
  page: ReturnType<PDFDocument['addPage']>,
  fieldName: string,
  rect: CanvasRect
) {
  const form = pdfDoc.getForm();
  const button = form.createButton(fieldName);
  const pdfRect = canvasRectToPdfRect(rect);

  button.addToPage('', page, {
    x: pdfRect.x,
    y: pdfRect.y,
    width: pdfRect.width,
    height: pdfRect.height,
    borderWidth: 0,
  });

  const ctx = pdfDoc.context;
  const fieldDict = button.acroField.dict;

  const alignArr = PDFArray.withContext(ctx);
  alignArr.push(PDFNumber.of(0.5));
  alignArr.push(PDFNumber.of(0.5));

  const iconFit = ctx.obj({
    SW: PDFName.of('A'), // Always scale icon
    S: PDFName.of('P'), // Proportional
    A: alignArr, // Centered
    FB: PDFBool.False,
  });

  const mkDict = ctx.obj({
    TP: PDFNumber.of(1), // Icon only (no caption)
    IF: iconFit,
  });

  const jsAction = ctx.obj({
    S: PDFName.of('JavaScript'),
    JS: PDFString.of('event.target.buttonImportIcon();'),
  });

  const tooltip = PDFString.of('Click to attach signature image (PNG / JPG)');

  // Create a clean transparent Form XObject as normal appearance (/AP /N)
  // so every desktop PDF viewer (Acrobat / Foxit) keeps full click hit-testing
  // without rendering pdf-lib's default gray pushbutton box.
  const bboxArr = PDFArray.withContext(ctx);
  bboxArr.push(PDFNumber.of(0));
  bboxArr.push(PDFNumber.of(0));
  bboxArr.push(PDFNumber.of(pdfRect.width));
  bboxArr.push(PDFNumber.of(pdfRect.height));

  const transparentApStream = ctx.flateStream('', {
    Type: PDFName.of('XObject'),
    Subtype: PDFName.of('Form'),
    FormType: PDFNumber.of(1),
    BBox: bboxArr,
    Resources: ctx.obj({}),
  });
  const transparentApRef = ctx.register(transparentApStream);
  const apDict = ctx.obj({ N: transparentApRef });

  // Match the original PDF's Acrobat Image Field dictionary:
  // /FT /Btn, /Ff 65536 (Pushbutton), /F 4 (Print), /H /P (Push highlight), /MK << /TP 1 /IF ... >>
  fieldDict.set(PDFName.of('Ff'), PDFNumber.of(65536));
  fieldDict.set(PDFName.of('F'), PDFNumber.of(4));
  fieldDict.set(PDFName.of('H'), PDFName.of('P'));
  fieldDict.set(PDFName.of('MK'), mkDict);
  fieldDict.set(PDFName.of('BS'), ctx.obj({ W: PDFNumber.of(0) }));
  fieldDict.set(PDFName.of('TU'), tooltip);
  fieldDict.delete(PDFName.of('A'));
  fieldDict.delete(PDFName.of('AP'));

  // Attach /A (Activate) strictly on the Widget annotation per ISO 32000-1 Table 188
  // so Acrobat/Foxit fire buttonImportIcon() once per click.
  for (const widget of button.acroField.getWidgets()) {
    const wDict = widget.dict;
    wDict.set(PDFName.of('F'), PDFNumber.of(4));
    wDict.set(PDFName.of('H'), PDFName.of('P'));
    wDict.set(PDFName.of('MK'), mkDict);
    wDict.set(PDFName.of('BS'), ctx.obj({ W: PDFNumber.of(0) }));
    wDict.set(PDFName.of('A'), jsAction);
    wDict.set(PDFName.of('TU'), tooltip);
    wDict.set(PDFName.of('AP'), apDict);
  }
}

/**
 * Ensures the embedded font is registered inside AcroForm /DR /Font so Adobe Acrobat,
 * Foxit, and other PDF editors always locate THSarabunNew when displaying or editing fields.
 */
function registerAcroFormDefaultFont(pdfDoc: PDFDocument, font: PDFFont) {
  const ctx = pdfDoc.context;
  const acroForm = pdfDoc.catalog.lookup(PDFName.of('AcroForm')) as
    | { get: (k: PDFName) => unknown; set: (k: PDFName, v: unknown) => void }
    | undefined;
  if (!acroForm) return;

  let drDict = pdfDoc.catalog.lookup(PDFName.of('AcroForm')) as unknown as {
    get: (k: PDFName) => unknown;
    set: (k: PDFName, v: unknown) => void;
    lookupMaybe?: (k: PDFName) => unknown;
  };
  let dr = ctx.lookup(drDict.get(PDFName.of('DR')) as never) as
    | { get: (k: PDFName) => unknown; set: (k: PDFName, v: unknown) => void }
    | undefined;
  if (!dr || typeof dr.set !== 'function') {
    dr = ctx.obj({}) as unknown as {
      get: (k: PDFName) => unknown;
      set: (k: PDFName, v: unknown) => void;
    };
    acroForm.set(PDFName.of('DR'), dr);
  }
  let fontDict = ctx.lookup(dr.get(PDFName.of('Font')) as never) as
    | { set: (k: PDFName, v: unknown) => void }
    | undefined;
  if (!fontDict || typeof fontDict.set !== 'function') {
    fontDict = ctx.obj({}) as unknown as { set: (k: PDFName, v: unknown) => void };
    dr.set(PDFName.of('Font'), fontDict);
  }
  fontDict.set(PDFName.of(font.name), font.ref);
  acroForm.set(PDFName.of('DA'), PDFString.of(`0 0 0 rg /${font.name} 14 Tf`));
}

/**
 * Computes a safe font size so TH Sarabun New (which has tall Thai vowel ascent/descent)
 * never clips vertically inside its PDF widget bounding box.
 */
function fitFontSizeToRect(font: PDFFont, desiredSize: number, rectHeightPt: number): number {
  let size = desiredSize;
  const minSize = 9;
  const maxHeight = Math.max(8, rectHeightPt - 1);
  while (size > minSize && font.heightAtSize(size) > maxHeight) {
    size -= 0.5;
  }
  return size;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] ?? '';
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Adds a clean transparent borderless editable text field using the embedded font.
 */
function addEditableTextField(
  pdfDoc: PDFDocument,
  page: ReturnType<PDFDocument['addPage']>,
  font: PDFFont,
  fieldName: string,
  rect: CanvasRect,
  initialValue: string,
  fontSize: number,
  alignment: 'left' | 'center' = 'left'
) {
  const form = pdfDoc.getForm();
  const field = form.createTextField(fieldName);
  const pdfRect = canvasRectToPdfRect(rect);
  const safeFontSize = fitFontSizeToRect(font, fontSize, pdfRect.height);

  field.addToPage(page, {
    x: pdfRect.x,
    y: pdfRect.y,
    width: pdfRect.width,
    height: pdfRect.height,
    borderWidth: 0,
    font,
  });

  field.setFontSize(safeFontSize);
  if (initialValue) {
    field.setText(initialValue);
  }

  const ctx = pdfDoc.context;
  const transparentMk = ctx.obj({});
  field.acroField.dict.set(PDFName.of('Q'), PDFNumber.of(alignment === 'center' ? 1 : 0));
  field.acroField.dict.set(PDFName.of('F'), PDFNumber.of(4)); // Print
  field.acroField.dict.set(
    PDFName.of('DA'),
    PDFString.of(`0 0 0 rg /${font.name} ${safeFontSize} Tf`)
  );
  field.acroField.dict.set(PDFName.of('BS'), ctx.obj({ W: PDFNumber.of(0) }));
  field.acroField.dict.set(PDFName.of('MK'), transparentMk);

  for (const widget of field.acroField.getWidgets()) {
    widget.dict.set(PDFName.of('F'), PDFNumber.of(4)); // Print
    widget.dict.set(PDFName.of('BS'), ctx.obj({ W: PDFNumber.of(0) }));
    widget.dict.set(PDFName.of('MK'), transparentMk);
  }

  field.defaultUpdateAppearances(font);
}

export async function downloadPurchaseFormPdf(payload: PurchaseFormPayload): Promise<string> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(payload.title);
  pdfDoc.setCreator('R&D Paper Stock');

  // Embed real TH Sarabun New TTF for all interactive PDF text & date fields
  const sarabunBytes = await fetchSarabunFontBytes();
  let fieldFont: PDFFont;
  let useSarabun = false;
  if (sarabunBytes) {
    pdfDoc.registerFontkit(fontkit);
    fieldFont = await pdfDoc.embedFont(sarabunBytes, { subset: false });
    useSarabun = true;
  } else {
    throw new Error('ไม่พบไฟล์ฟอนต์ THSarabunNew.ttf สำหรับสร้างช่องแก้ไขใน PDF');
  }

  const renderedPages = await renderPurchaseFormPages(payload, {
    interactiveMode: useSarabun,
  });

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

  for (let idx = 0; idx < renderedPages.length; idx += 1) {
    const rendered = renderedPages[idx];
    const page = pdfDoc.addPage([A4_LANDSCAPE_W_PT, A4_LANDSCAPE_H_PT]);

    const pngUrl = rendered.canvas.toDataURL('image/png');
    const pngBytes = dataUrlToUint8Array(pngUrl);
    const pngImage = await pdfDoc.embedPng(pngBytes);

    page.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: A4_LANDSCAPE_W_PT,
      height: A4_LANDSCAPE_H_PT,
    });

    const suffix = idx === 0 ? '' : `_P${idx + 1}`;
    const baseFontPt = useSarabun ? rendered.rowFontSizePt : 11;
    const noteFontPt = useSarabun ? Math.max(11, rendered.rowFontSizePt - 2) : 10;

    if (useSarabun) {
      // 1. Every table row: date (free-form editable text), item, qty, unit, remaining, note (all editable!)
      rendered.rowFields.forEach((rf, rowIdx) => {
        const rNum = rowIdx + 1;
        addEditableTextField(
          pdfDoc,
          page,
          fieldFont,
          `Date_Row${rNum}${suffix}`,
          rf.dateRect,
          rf.initialDate,
          baseFontPt,
          'center'
        );
        addEditableTextField(
          pdfDoc,
          page,
          fieldFont,
          `Item_${rNum}${suffix}`,
          rf.itemRect,
          rf.initialItem,
          baseFontPt,
          'left'
        );
        addEditableTextField(
          pdfDoc,
          page,
          fieldFont,
          `Qty_${rNum}${suffix}`,
          rf.qtyRect,
          rf.initialQty,
          baseFontPt,
          'left'
        );
        addEditableTextField(
          pdfDoc,
          page,
          fieldFont,
          `Unit_${rNum}${suffix}`,
          rf.unitRect,
          rf.initialUnit,
          baseFontPt,
          'left'
        );
        addEditableTextField(
          pdfDoc,
          page,
          fieldFont,
          `Remain_${rNum}${suffix}`,
          rf.remainRect,
          rf.initialRemain,
          baseFontPt,
          'left'
        );
        addEditableTextField(
          pdfDoc,
          page,
          fieldFont,
          `Note_${rNum}${suffix}`,
          rf.noteRect,
          rf.initialNote,
          noteFontPt,
          'left'
        );
      });

      // 2. Editable Department field
      addEditableTextField(
        pdfDoc,
        page,
        fieldFont,
        `Department${suffix}`,
        rendered.departmentRect,
        payload.settings.department.trim(),
        15,
        'center'
      );

      // 3. Free-form editable date fields for header & signature dates
      addEditableTextField(
        pdfDoc,
        page,
        fieldFont,
        `Date_StockAsOf${suffix}`,
        rendered.stockAsOfDateRect,
        stockDateShort,
        15,
        'center'
      );
      addEditableTextField(
        pdfDoc,
        page,
        fieldFont,
        `Date_Requester${suffix}`,
        rendered.requesterDateRect,
        requestDateShort,
        15,
        'center'
      );
      addEditableTextField(
        pdfDoc,
        page,
        fieldFont,
        `Date_Approver${suffix}`,
        rendered.approverDateRect,
        approverDateShort,
        15,
        'center'
      );
    }

    // 4. Clickable signature image fields matching the original Acrobat _af_image fields
    addInteractiveImageField(
      pdfDoc,
      page,
      `Image_Requester${suffix}_af_image`,
      rendered.requesterSigRect
    );
    addInteractiveImageField(
      pdfDoc,
      page,
      `Image_Approver${suffix}_af_image`,
      rendered.approverSigRect
    );
  }

  // Register embedded TH Sarabun New in AcroForm /DR /Font so editors locate it cleanly
  if (useSarabun) {
    registerAcroFormDefaultFont(pdfDoc, fieldFont);
  }

  // Explicitly ensure /Ff is writable (0) and /NeedAppearances is not forcing blank overrides
  const acroFormDict = pdfDoc.catalog.lookup(PDFName.of('AcroForm')) as
    | { set: (k: PDFName, v: unknown) => void }
    | undefined;
  if (acroFormDict && typeof acroFormDict.set === 'function') {
    acroFormDict.set(PDFName.of('NeedAppearances'), PDFBool.False);
  }

  // Keep updateFieldAppearances: false so pdf-lib does not overwrite our transparent image buttons
  const pdfBytes = await pdfDoc.save({ updateFieldAppearances: false });
  const safeBytes = new Uint8Array(pdfBytes);
  const blob = new Blob([safeBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const filename = `แบบฟอร์มขออนุมัติซื้อของใช้สำนักงาน-${formatDateDmy(payload.stockAsOfDateIso || payload.monthKey)}.pdf`;
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export async function downloadPurchaseFormPng(payload: PurchaseFormPayload): Promise<string> {
  const canvases = await renderPurchaseFormCanvases(payload);
  const first = canvases[0];
  const filename = `แบบฟอร์มขออนุมัติซื้อของใช้สำนักงาน-${formatDateDmy(payload.stockAsOfDateIso || payload.monthKey)}.png`;
  const link = document.createElement('a');
  link.download = filename;
  link.href = first.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return filename;
}
