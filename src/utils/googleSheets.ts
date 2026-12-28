import { formatDateDmy, groupCatalogByCategory, sortCatalogItems } from '../data/initialData';
import { CatalogItem, MonthlySnapshot } from '../types/stock';
import { CsvImportResult, parseMonthlyStockCsv } from './csv';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const SHEETS_CONFIG_STORAGE_KEY = 'rd_paper_stock_sheets_config_v1';

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SheetTabMeta[];
}

export interface SavedSheetsConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  selectedSheetTitle: string;
  lastSyncedAt?: string;
}

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

export function loadSheetsConfig(): SavedSheetsConfig | null {
  try {
    const raw = window.localStorage.getItem(SHEETS_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSheetsConfig>;
    if (!parsed.spreadsheetId || typeof parsed.spreadsheetId !== 'string') {
      return null;
    }
    return {
      spreadsheetId: parsed.spreadsheetId,
      spreadsheetTitle: parsed.spreadsheetTitle || 'Google Sheets',
      spreadsheetUrl:
        parsed.spreadsheetUrl ||
        `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId}/edit`,
      selectedSheetTitle: parsed.selectedSheetTitle || '',
      lastSyncedAt: parsed.lastSyncedAt,
    };
  } catch {
    return null;
  }
}

export function saveSheetsConfig(config: SavedSheetsConfig | null): void {
  try {
    if (!config) {
      window.localStorage.removeItem(SHEETS_CONFIG_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SHEETS_CONFIG_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Accepts either a full Google Sheets URL or a bare spreadsheet ID.
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

function escapeSheetTitleForRange(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `ไม่สามารถเชื่อมต่อ Google Sheets ได้ (HTTP ${res.status})`;
    try {
      const errBody = (await res.json()) as {
        error?: { message?: string; status?: string };
      };
      if (res.status === 401) {
        message = 'เซสชันการเชื่อมต่อหมดอายุ กรุณาเข้าสู่ระบบ Google อีกครั้ง';
      } else if (res.status === 403) {
        message =
          'บัญชีนี้ไม่มีสิทธิ์เข้าถึงหรือแก้ไขไฟล์ Google Sheets นี้ กรุณาตรวจสอบสิทธิ์การแชร์ไฟล์';
      } else if (res.status === 404) {
        message = 'ไม่พบไฟล์ Google Sheets นี้ กรุณาตรวจสอบลิงก์หรือรหัสไฟล์';
      } else if (errBody?.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // Keep fallback message
    }
    throw new SheetsApiError(message, res.status);
  }

  return (await res.json()) as T;
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const fields = 'spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title,gridProperties))';
  const data = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=${encodeURIComponent(fields)}`, accessToken);

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Google Sheets',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: (data.sheets ?? []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title ?? 'Sheet1',
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties?.gridProperties?.columnCount ?? 26,
    })),
  };
}

/**
 * Converts a single month snapshot into rows matching the exact R&D CSV layout,
 * with live Google Sheets formulas in the "รวม" column.
 */
export function buildMonthlySheetValues(
  snapshot: MonthlySnapshot,
  catalog: CatalogItem[]
): Array<Array<string | number>> {
  const relevantItems = sortCatalogItems(catalog).filter(
    (item) => item.active || Boolean(snapshot.rows[item.id])
  );
  const groups = groupCatalogByCategory(relevantItems);

  const values: Array<Array<string | number>> = [
    ['สต๊อกกระดาษ R&D', '', '', '', ''],
    ['รหัสสินค้าภายใน', 'คงเหลือ', 'สั่งเพิ่ม', 'รวม', 'หมายเหตุ'],
  ];

  const dataRowIndices: number[] = [];

  for (const group of groups) {
    values.push([group.category, '', '', '', '']);
    for (const item of group.items) {
      const row = snapshot.rows[item.id];
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      const note = row?.note ?? '';
      const rowNum = values.length + 1;
      dataRowIndices.push(rowNum);
      values.push([item.skuCode, rem, ord, `=B${rowNum}+C${rowNum}`, note]);
    }
  }

  if (dataRowIndices.length > 0) {
    const sumFormula = (col: string) =>
      `=${dataRowIndices.map((n) => `${col}${n}`).join('+')}`;
    values.push([
      'รวมทั้งสิ้น',
      sumFormula('B'),
      sumFormula('C'),
      sumFormula('D'),
      '',
    ]);
  } else {
    values.push(['รวมทั้งสิ้น', 0, 0, 0, '']);
  }

  values.push(['', '', '', '', '']);
  values.push(['ข้อมูล ณ วันที่', formatDateDmy(snapshot.asOfDate), '', '', '']);

  return values;
}

/**
 * Builds a flattened multi-month table for the "ประวัติรายเดือน" tab.
 */
export function buildAllMonthsSheetValues(
  snapshots: Record<string, MonthlySnapshot>,
  catalog: CatalogItem[]
): Array<Array<string | number>> {
  const sortedKeys = Object.keys(snapshots).sort((a, b) => {
    const dateA = snapshots[a]?.asOfDate || a;
    const dateB = snapshots[b]?.asOfDate || b;
    return dateA.localeCompare(dateB) || a.localeCompare(b);
  });
  const sortedCatalog = sortCatalogItems(catalog);

  const values: Array<Array<string | number>> = [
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
    ],
  ];

  for (const dateKey of sortedKeys) {
    const snap = snapshots[dateKey];
    for (const item of sortedCatalog) {
      const row = snap.rows[item.id];
      if (!item.active && !row) continue;
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      const rowNum = values.length + 1;
      values.push([
        snap.monthKey || dateKey.slice(0, 7),
        formatDateDmy(snap.asOfDate || dateKey),
        item.category,
        item.skuCode,
        item.description,
        item.unit,
        rem,
        ord,
        `=G${rowNum}+H${rowNum}`,
        row?.note ?? '',
      ]);
    }
  }

  return values;
}

async function ensureSheetTabExists(
  spreadsheetId: string,
  tabTitle: string,
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const meta = await fetchSpreadsheetMetadata(spreadsheetId, accessToken);
  if (meta.sheets.some((s) => s.title === tabTitle)) {
    return meta;
  }

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: tabTitle,
              },
            },
          },
        ],
      }),
    }
  );

  return fetchSpreadsheetMetadata(spreadsheetId, accessToken);
}

async function clearAndWriteValues(
  spreadsheetId: string,
  tabTitle: string,
  values: Array<Array<string | number>>,
  lastCol: string,
  accessToken: string
): Promise<void> {
  const clearRange = `${escapeSheetTitleForRange(tabTitle)}!A1:${lastCol}500`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(clearRange)}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );

  const writeRange = `${escapeSheetTitleForRange(tabTitle)}!A1:${lastCol}${values.length}`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: writeRange,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );
}

/**
 * Creates a brand-new "สต๊อกกระดาษ R&D" Google Sheet and populates both the
 * latest-month formatted sheet and the flattened multi-month history tab.
 */
export async function createStockSpreadsheet(
  title: string,
  latestSnapshot: MonthlySnapshot | undefined,
  allSnapshots: Record<string, MonthlySnapshot>,
  catalog: CatalogItem[],
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const latestTabName = 'สต๊อกล่าสุด';
  const historyTabName = 'ประวัติรายเดือน';

  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: latestTabName } },
        { properties: { title: historyTabName } },
      ],
    }),
  });

  if (latestSnapshot) {
    const latestValues = buildMonthlySheetValues(latestSnapshot, catalog);
    await clearAndWriteValues(
      created.spreadsheetId,
      latestTabName,
      latestValues,
      'E',
      accessToken
    );
  }

  const historyValues = buildAllMonthsSheetValues(allSnapshots, catalog);
  await clearAndWriteValues(
    created.spreadsheetId,
    historyTabName,
    historyValues,
    'J',
    accessToken
  );

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || title,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    sheets: (created.sheets ?? []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title ?? latestTabName,
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties?.gridProperties?.columnCount ?? 26,
    })),
  };
}

export async function writeMonthToSheet(
  spreadsheetId: string,
  tabTitle: string,
  snapshot: MonthlySnapshot,
  catalog: CatalogItem[],
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const meta = await ensureSheetTabExists(spreadsheetId, tabTitle, accessToken);
  const values = buildMonthlySheetValues(snapshot, catalog);
  await clearAndWriteValues(spreadsheetId, tabTitle, values, 'E', accessToken);
  return meta;
}

export async function writeAllMonthsToSheet(
  spreadsheetId: string,
  tabTitle: string,
  snapshots: Record<string, MonthlySnapshot>,
  catalog: CatalogItem[],
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const meta = await ensureSheetTabExists(spreadsheetId, tabTitle, accessToken);
  const values = buildAllMonthsSheetValues(snapshots, catalog);
  await clearAndWriteValues(spreadsheetId, tabTitle, values, 'J', accessToken);
  return meta;
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export async function readMonthFromSheet(
  spreadsheetId: string,
  tabTitle: string,
  catalog: CatalogItem[],
  fallbackMonthKey: string,
  accessToken: string
): Promise<CsvImportResult | { error: string }> {
  const range = `${escapeSheetTitleForRange(tabTitle)}!A1:F300`;
  const data = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
    accessToken
  );

  const rows = data.values ?? [];
  if (rows.length < 2) {
    return {
      error: `แท็บ "${tabTitle}" ยังไม่มีข้อมูลสต๊อกในรูปแบบที่อ่านได้`,
    };
  }

  const csvText = rows
    .map((r) => [0, 1, 2, 3, 4].map((i) => escapeCsvCell(String(r[i] ?? ''))).join(','))
    .join('\r\n');

  return parseMonthlyStockCsv(csvText, catalog, fallbackMonthKey);
}
