import { createInitialAppData, formatDateDmy, getTodayIsoDate } from '../data/initialData';
import { AppDataState, MonthlySnapshot } from '../types/stock';

const STORAGE_KEY = 'rd_paper_stock_app_v1';

/**
 * Ensures snapshots are keyed by exact date (YYYY-MM-DD) so saving multiple
 * entries within the same month never overwrites earlier dates.
 * Automatically migrates legacy YYYY-MM keys from older saves/backups.
 */
function normalizeSnapshotsByDate(
  rawSnapshots: Record<string, MonthlySnapshot>
): Record<string, MonthlySnapshot> {
  const normalized: Record<string, MonthlySnapshot> = {};
  for (const [key, snap] of Object.entries(rawSnapshots)) {
    if (!snap || typeof snap !== 'object') continue;
    const validAsOf =
      typeof snap.asOfDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(snap.asOfDate)
        ? snap.asOfDate
        : /^\d{4}-\d{2}-\d{2}$/.test(key)
        ? key
        : `${(snap.monthKey || key).slice(0, 7)}-01`;
    const dateKey = validAsOf;
    const existing = normalized[dateKey];
    if (
      !existing ||
      (snap.updatedAt && existing.updatedAt && snap.updatedAt > existing.updatedAt)
    ) {
      normalized[dateKey] = {
        ...snap,
        asOfDate: dateKey,
        monthKey: dateKey.slice(0, 7),
      };
    }
  }
  return normalized;
}

export function loadAppData(): AppDataState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createInitialAppData();
    }
    const parsed = JSON.parse(raw) as Partial<AppDataState>;
    if (
      !parsed ||
      !Array.isArray(parsed.catalog) ||
      typeof parsed.snapshots !== 'object' ||
      !parsed.snapshots
    ) {
      return createInitialAppData();
    }
    return {
      version: 2,
      catalog: parsed.catalog,
      snapshots: normalizeSnapshotsByDate(parsed.snapshots),
    };
  } catch {
    return createInitialAppData();
  }
}

export function saveAppData(data: AppDataState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function downloadJsonBackup(data: AppDataState): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const today = getTodayIsoDate();
  a.href = url;
  a.download = `rd-paper-stock-backup-${formatDateDmy(today)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseJsonBackup(rawText: string): AppDataState | null {
  try {
    const parsed = JSON.parse(rawText) as Partial<AppDataState>;
    if (!parsed || !Array.isArray(parsed.catalog) || !parsed.snapshots || typeof parsed.snapshots !== 'object') {
      return null;
    }
    const validCatalog = parsed.catalog.every(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.category === 'string' &&
        typeof item.skuCode === 'string'
    );
    if (!validCatalog) return null;
    return {
      version: 2,
      catalog: parsed.catalog,
      snapshots: normalizeSnapshotsByDate(parsed.snapshots),
    };
  } catch {
    return null;
  }
}
