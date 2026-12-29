import {
  formatDateDmy,
  generateItemId,
  groupCatalogByCategory,
  parseDateToIso,
  sortCatalogItems,
} from '../data/initialData';
import { CatalogItem, MonthlyEntryRow, MonthlySnapshot } from '../types/stock';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(filename: string, lines: string[]): void {
  // Prepend UTF-8 BOM so Excel opens Thai text cleanly without garbled encoding
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Exports a single month snapshot matching the user's original R&D CSV layout.
 */
export function exportMonthlySnapshotCsv(snapshot: MonthlySnapshot, catalog: CatalogItem[]): void {
  const relevantItems = sortCatalogItems(catalog).filter(
    (item) => item.active || Boolean(snapshot.rows[item.id])
  );
  const groups = groupCatalogByCategory(relevantItems);

  const lines: string[] = [
    ['สต๊อกกระดาษ R&D', '', '', '', ''].map(escapeCsvCell).join(','),
    ['รหัสสินค้าภายใน', 'คงเหลือ', 'สั่งเพิ่ม', 'รวม', 'หมายเหตุ'].map(escapeCsvCell).join(','),
  ];

  let grandRemaining = 0;
  let grandOrderMore = 0;

  for (const group of groups) {
    lines.push([group.category, '', '', '', ''].map(escapeCsvCell).join(','));
    for (const item of group.items) {
      const row = snapshot.rows[item.id];
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      const total = rem + ord;
      const note = row?.note ?? '';
      grandRemaining += rem;
      grandOrderMore += ord;
      lines.push([item.skuCode, rem, ord, total, note].map(escapeCsvCell).join(','));
    }
  }

  lines.push(
    ['รวมทั้งสิ้น', grandRemaining, grandOrderMore, grandRemaining + grandOrderMore, '']
      .map(escapeCsvCell)
      .join(',')
  );
  lines.push(['', '', '', '', ''].join(','));
  const dateLabel = formatDateDmy(snapshot.asOfDate) || snapshot.monthKey;
  lines.push(['ข้อมูล ณ วันที่', dateLabel, '', '', ''].map(escapeCsvCell).join(','));

  triggerCsvDownload(`stock-rd-${dateLabel}.csv`, lines);
}

/**
 * Exports all recorded months flattened into one analysis-ready CSV table.
 */
export function exportAllMonthsCsv(
  snapshots: Record<string, MonthlySnapshot>,
  catalog: CatalogItem[]
): void {
  const sortedMonths = Object.keys(snapshots).sort((a, b) => a.localeCompare(b));
  const sortedCatalog = sortCatalogItems(catalog);

  const lines: string[] = [
    [
      'เดือน',
      'ข้อมูล ณ วันที่',
      'หมวดหมู่',
      'รหัสสินค้าภายใน',
      'รายละเอียด',
      'หน่วย',
      'คงเหลือ',
      'สั่งเพิ่ม',
      'รวม',
      'หมายเหตุ',
    ]
      .map(escapeCsvCell)
      .join(','),
  ];

  for (const monthKey of sortedMonths) {
    const snap = snapshots[monthKey];
    for (const item of sortedCatalog) {
      const row = snap.rows[item.id];
      if (!item.active && !row) continue;
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      lines.push(
        [
          snap.monthKey || monthKey.slice(0, 7),
          formatDateDmy(snap.asOfDate),
          item.category,
          item.skuCode,
          item.description,
          item.unit,
          rem,
          ord,
          rem + ord,
          row?.note ?? '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  triggerCsvDownload('stock-rd-all-months.csv', lines);
}

function parseCsvLines(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      if (ch === '\r') i += 1;
    } else if (ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows;
}

function normalizeCategoryName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed === 'กระดาอาร์ตมัน A4') return 'กระดาษอาร์ตมัน A4';
  if (trimmed === 'กระดาษอาร์ตการ์ด13 x 25 นิ้ว') return 'กระดาษอาร์ตการ์ด 13 x 25 นิ้ว';
  return trimmed;
}

export interface CsvImportResult {
  monthKey: string;
  asOfDate: string;
  rows: Record<string, MonthlyEntryRow>;
  newCatalogItems: CatalogItem[];
  matchedCount: number;
  createdCount: number;
}

function parseCellNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  if (cleaned === '') return 0;
  return Number(cleaned);
}

/**
 * Parses a CSV file matching the user's "สต๊อกกระดาษ R&D" format.
 */
export function parseMonthlyStockCsv(
  rawText: string,
  currentCatalog: CatalogItem[],
  fallbackMonthKey: string
): CsvImportResult | { error: string } {
  const table = parseCsvLines(rawText);
  if (table.length < 2) {
    return { error: 'ไฟล์ CSV มีข้อมูลไม่เพียงพอ กรุณาตรวจสอบรูปแบบไฟล์' };
  }

  let asOfDate = /^\d{4}-\d{2}-\d{2}$/.test(fallbackMonthKey)
    ? fallbackMonthKey
    : `${fallbackMonthKey.slice(0, 7)}-01`;
  let currentCategory = 'ทั่วไป';
  const rows: Record<string, MonthlyEntryRow> = {};
  const newCatalogItems: CatalogItem[] = [];
  const allIds = new Set(currentCatalog.map((c) => c.id));
  let maxOrder = currentCatalog.reduce((max, c) => Math.max(max, c.sortOrder), 0);
  let matchedCount = 0;
  let createdCount = 0;

  for (const cells of table) {
    const col0 = (cells[0] ?? '').trim();
    const col1 = (cells[1] ?? '').trim();
    const col2 = (cells[2] ?? '').trim();
    const col4 = (cells[4] ?? '').trim();

    if (!col0 && !col1 && !col2 && !col4) continue;

    // Header, title, or total rows
    if (
      col0.includes('สต๊อกกระดาษ') ||
      col0.includes('รหัสสินค้า') ||
      col0.includes('รวมทั้งสิ้น') ||
      col0 === 'รวมทั้งหมด' ||
      col0 === 'รวม'
    ) {
      continue;
    }

    // Snapshot date row (supports YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, CE or BE)
    if (col0.includes('ข้อมูล ณ วันที่') || col0.startsWith('วันที่')) {
      for (let idx = 1; idx < cells.length; idx += 1) {
        const parsedDate = parseDateToIso(cells[idx] ?? '');
        if (parsedDate) {
          asOfDate = parsedDate;
          break;
        }
      }
      continue;
    }

    // Category header row (only first column has text, remaining/orderMore empty)
    if (col0 && col1 === '' && col2 === '') {
      currentCategory = normalizeCategoryName(col0);
      continue;
    }

    // Item data row
    const remainingNum = parseCellNumber(col1);
    const orderMoreNum = parseCellNumber(col2);
    if (!col0 || Number.isNaN(remainingNum) || Number.isNaN(orderMoreNum)) {
      continue;
    }

    const skuNorm = col0.toLowerCase();
    const catNorm = currentCategory.toLowerCase();

    // Match existing item by category + sku first, then sku alone if unique
    const combinedPool = [...currentCatalog, ...newCatalogItems];
    let matched = combinedPool.find(
      (item) =>
        item.category.toLowerCase() === catNorm && item.skuCode.toLowerCase() === skuNorm
    );
    if (!matched) {
      const skuMatches = combinedPool.filter((item) => item.skuCode.toLowerCase() === skuNorm);
      if (skuMatches.length === 1) {
        matched = skuMatches[0];
      }
    }

    if (!matched) {
      maxOrder += 1;
      const newId = generateItemId(currentCategory, col0, allIds);
      allIds.add(newId);
      matched = {
        id: newId,
        category: currentCategory,
        skuCode: col0,
        description: `${currentCategory} ${col0}`,
        unit: 'แพ็ค',
        lowStockThreshold: 2,
        sortOrder: maxOrder,
        active: true,
      };
      newCatalogItems.push(matched);
      createdCount += 1;
    } else {
      matchedCount += 1;
    }

    rows[matched.id] = {
      itemId: matched.id,
      remaining: Math.max(0, Math.round(remainingNum)),
      orderMore: Math.max(0, Math.round(orderMoreNum)),
      note: col4,
    };
  }

  if (matchedCount === 0 && createdCount === 0) {
    return {
      error:
        'ไม่พบรายการสต๊อกในไฟล์ CSV กรุณาใช้รูปแบบเดียวกับตาราง สต๊อกกระดาษ R&D (รหัสสินค้าภายใน, คงเหลือ, สั่งเพิ่ม, รวม, หมายเหตุ)',
    };
  }

  const parsedMonthKey = asOfDate.match(/^\d{4}-\d{2}/)?.[0] ?? fallbackMonthKey;

  return {
    monthKey: parsedMonthKey,
    asOfDate,
    rows,
    newCatalogItems,
    matchedCount,
    createdCount,
  };
}
