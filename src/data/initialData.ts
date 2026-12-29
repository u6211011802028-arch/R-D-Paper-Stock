import { AppDataState, CatalogItem, MonthlySnapshot, StockStatus } from '../types/stock';

export const INITIAL_CATEGORIES_ORDER = [
  'กระดาษอาร์ตมัน A4',
  'กระดาษอาร์ตการ์ด A3',
  'กระดาษอาร์ตการ์ด 13 x 19 นิ้ว',
  'กระดาษอาร์ตการ์ด 13 x 25 นิ้ว',
  'สติ๊กเกอร์',
  'พลาสติกเคลือบ',
  'กระดาษธรรมดา',
];

export const INITIAL_CATALOG: CatalogItem[] = [
  {
    id: 'artpaper-a4-115g',
    category: 'กระดาษอาร์ตมัน A4',
    skuCode: 'ARTPAPER-A4-115G',
    description: 'กระดาษอาร์ตมัน A4 115 แกรม',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 1,
    active: true,
  },
  {
    id: 'artcard-a4-230g',
    category: 'กระดาษอาร์ตมัน A4',
    skuCode: 'ARTCARD-A4-230G',
    description: 'กระดาษอาร์ตการ์ด A4 230 แกรม',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 2,
    active: true,
  },
  {
    id: 'artpaper-a3-115g',
    category: 'กระดาษอาร์ตการ์ด A3',
    skuCode: 'ARTPAPER-A3-115G',
    description: 'กระดาษอาร์ตมัน A3 115 แกรม',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 3,
    active: true,
  },
  {
    id: 'artcard-a3-230g',
    category: 'กระดาษอาร์ตการ์ด A3',
    skuCode: 'ARTCARD-A3-230G',
    description: 'กระดาษอาร์ตการ์ด A3 230 แกรม',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 4,
    active: true,
  },
  {
    id: 'artcard-13x19',
    category: 'กระดาษอาร์ตการ์ด 13 x 19 นิ้ว',
    skuCode: 'ARTCARD-13X19',
    description: 'กระดาษอาร์ตการ์ด 13 x 19 นิ้ว',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 5,
    active: true,
  },
  {
    id: 'artcard-13x25-230g',
    category: 'กระดาษอาร์ตการ์ด 13 x 25 นิ้ว',
    skuCode: 'ARTCARD-13X25-230G',
    description: 'กระดาษอาร์ตการ์ด 13 x 25 นิ้ว 230 แกรม',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 6,
    active: true,
  },
  {
    id: 'glossy-sticker-13x19',
    category: 'สติ๊กเกอร์',
    skuCode: 'GLOSSY STICKER-13X19',
    description: 'สติ๊กเกอร์ผิวมัน 13 x 19 นิ้ว',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 7,
    active: true,
  },
  {
    id: 'sticker-pp-13x19',
    category: 'สติ๊กเกอร์',
    skuCode: 'STICKER PP 13X19',
    description: 'สติ๊กเกอร์ PP 13 x 19 นิ้ว',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 8,
    active: true,
  },
  {
    id: 'lamination-a4',
    category: 'พลาสติกเคลือบ',
    skuCode: 'A4',
    description: 'พลาสติกเคลือบขนาด A4',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 9,
    active: true,
  },
  {
    id: 'lamination-a3',
    category: 'พลาสติกเคลือบ',
    skuCode: 'A3',
    description: 'พลาสติกเคลือบขนาด A3',
    unit: 'แพ็ค',
    lowStockThreshold: 2,
    sortOrder: 10,
    active: true,
  },
  {
    id: 'plain-a3',
    category: 'กระดาษธรรมดา',
    skuCode: 'A3',
    description: 'กระดาษธรรมดาขนาด A3',
    unit: 'รีม',
    lowStockThreshold: 2,
    sortOrder: 11,
    active: true,
  },
];

// Baseline data exactly matching the user's attached CSV (สต๊อกกระดาษ R&D, dated 2026-01-20)
export const INITIAL_SNAPSHOT_2026_01: MonthlySnapshot = {
  monthKey: '2026-01',
  asOfDate: '2026-01-20',
  updatedAt: '2026-01-20T09:00:00.000Z',
  rows: {
    'artpaper-a4-115g': { itemId: 'artpaper-a4-115g', remaining: 1, orderMore: 2, note: '' },
    'artcard-a4-230g': {
      itemId: 'artcard-a4-230g',
      remaining: 0,
      orderMore: 2,
      note: 'การตลาดคืน 3 แพ็ค',
    },
    'artpaper-a3-115g': { itemId: 'artpaper-a3-115g', remaining: 5, orderMore: 0, note: '' },
    'artcard-a3-230g': { itemId: 'artcard-a3-230g', remaining: 7, orderMore: 0, note: '' },
    'artcard-13x19': { itemId: 'artcard-13x19', remaining: 3, orderMore: 2, note: '' },
    'artcard-13x25-230g': { itemId: 'artcard-13x25-230g', remaining: 5, orderMore: 0, note: '' },
    'glossy-sticker-13x19': {
      itemId: 'glossy-sticker-13x19',
      remaining: 2,
      orderMore: 1,
      note: '',
    },
    'sticker-pp-13x19': { itemId: 'sticker-pp-13x19', remaining: 2, orderMore: 1, note: '' },
    'lamination-a4': { itemId: 'lamination-a4', remaining: 2, orderMore: 1, note: '' },
    'lamination-a3': { itemId: 'lamination-a3', remaining: 1, orderMore: 1, note: '' },
    'plain-a3': { itemId: 'plain-a3', remaining: 1, orderMore: 0, note: '' },
  },
};

export function createInitialAppData(): AppDataState {
  return {
    version: 2,
    catalog: INITIAL_CATALOG.map((item) => ({ ...item })),
    snapshots: {
      '2026-01-20': {
        ...INITIAL_SNAPSHOT_2026_01,
        rows: Object.fromEntries(
          Object.entries(INITIAL_SNAPSHOT_2026_01.rows).map(([k, v]) => [k, { ...v }])
        ),
      },
    },
  };
}

export function getStockStatus(remaining: number, threshold: number): StockStatus {
  if (remaining <= 0) return 'out';
  if (remaining <= threshold) return 'low';
  return 'normal';
}

export function getStockStatusLabel(status: StockStatus): string {
  switch (status) {
    case 'out':
      return 'หมด';
    case 'low':
      return 'สต๊อกต่ำ';
    default:
      return 'ปกติ';
  }
}

export function sortCatalogItems(items: CatalogItem[]): CatalogItem[] {
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.category.localeCompare(b.category, 'th'));
}

export function groupCatalogByCategory(items: CatalogItem[]): Array<{ category: string; items: CatalogItem[] }> {
  const sorted = sortCatalogItems(items);
  const map = new Map<string, CatalogItem[]>();
  for (const item of sorted) {
    const existing = map.get(item.category);
    if (existing) {
      existing.push(item);
    } else {
      map.set(item.category, [item]);
    }
  }
  return Array.from(map.entries()).map(([category, groupItems]) => ({
    category,
    items: groupItems,
  }));
}

export function getSortedMonthKeys(snapshots: Record<string, MonthlySnapshot>): string[] {
  return Object.keys(snapshots).sort((a, b) => {
    const dateA = snapshots[a]?.asOfDate || a;
    const dateB = snapshots[b]?.asOfDate || b;
    return dateA.localeCompare(dateB) || a.localeCompare(b);
  });
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d - 1));
  return date.toISOString().slice(0, 10);
}

export function getNextDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d + 1));
  return date.toISOString().slice(0, 10);
}

export function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const date = new Date(Date.UTC(y, m - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getNextMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const date = new Date(Date.UTC(y, m, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

export function formatThaiMonth(monthKey: string, style: 'short' | 'full' = 'full'): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  if (!year || monthIdx < 0 || monthIdx > 11) return monthKey;
  const beYear = year + 543;
  const name = style === 'short' ? THAI_MONTHS_SHORT[monthIdx] : THAI_MONTHS_FULL[monthIdx];
  return `${name} ${beYear}`;
}

export function formatThaiDate(dateStr: string): string {
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  const day = Number(dayStr);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return dateStr;
  return `${day} ${THAI_MONTHS_SHORT[monthIdx]} ${year + 543}`;
}

export function formatThaiDateShort(dateStr: string): string {
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  const day = Number(dayStr);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return dateStr;
  return `${day} ${THAI_MONTHS_SHORT[monthIdx]} ${String(year + 543).slice(-2)}`;
}

/**
 * Formats canonical YYYY-MM-DD as DD-MM-YYYY for display across the app.
 */
export function formatDateDmy(dateStr: string): string {
  if (!dateStr) return '';
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const [, y, m, d] = match;
  return `${d}-${m}-${y}`;
}

/**
 * Parses YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, DD-MM-YY, or DD/MM/YY (CE or BE) to canonical YYYY-MM-DD.
 */
export function parseDateToIso(input: string): string | null {
  const trimmed = input.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    let y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y > 2400) y -= 543;
    if (y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (dmyMatch[3].length === 2) {
      // 2-digit Thai BE (e.g. 69 -> 2569 -> 2026) vs 2-digit CE (e.g. 26 -> 2026)
      y = y >= 50 ? 2500 + y - 543 : 2000 + y;
    } else if (y > 2400) {
      y -= 543;
    }
    if (y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }
  return null;
}

export function getSnapshotTotals(
  snapshot: MonthlySnapshot | undefined,
  catalog: CatalogItem[],
  options?: { includeInactiveWithData?: boolean }
) {
  let remaining = 0;
  let orderMore = 0;
  let total = 0;
  let lowCount = 0;
  let outCount = 0;
  let normalCount = 0;
  let itemCount = 0;

  if (!snapshot) {
    return { remaining, orderMore, total, lowCount, outCount, normalCount, itemCount };
  }

  for (const item of catalog) {
    const row = snapshot.rows[item.id];
    const shouldInclude = item.active || (options?.includeInactiveWithData && Boolean(row));
    if (!shouldInclude) continue;
    const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
    const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
    remaining += rem;
    orderMore += ord;
    total += rem + ord;
    itemCount += 1;
    const status = getStockStatus(rem, item.lowStockThreshold);
    if (status === 'out') outCount += 1;
    else if (status === 'low') lowCount += 1;
    else normalCount += 1;
  }

  return { remaining, orderMore, total, lowCount, outCount, normalCount, itemCount };
}

export function generateItemId(category: string, skuCode: string, existingIds: Set<string>): string {
  const slugify = (s: string) =>
    s
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9ก-๙]+/gi, '-')
      .replace(/^-+|-+$/g, '') || 'item';
  const base = `${slugify(category)}-${slugify(skuCode)}`.slice(0, 48);
  let candidate = base;
  let counter = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  return candidate;
}
