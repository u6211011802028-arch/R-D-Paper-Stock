import { createInitialAppData } from '../data/initialData';
import { AppDataState } from '../types/stock';

const STORAGE_KEY = 'rd_paper_stock_app_v1';

export function loadAppData(): AppDataState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createInitialAppData();
    }
    const parsed = JSON.parse(raw) as Partial<AppDataState>;
    if (!parsed || !Array.isArray(parsed.catalog) || typeof parsed.snapshots !== 'object' || !parsed.snapshots) {
      return createInitialAppData();
    }
    return {
      version: 1,
      catalog: parsed.catalog,
      snapshots: parsed.snapshots,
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
  const today = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `rd-paper-stock-backup-${today}.json`;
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
      version: 1,
      catalog: parsed.catalog,
      snapshots: parsed.snapshots,
    };
  } catch {
    return null;
  }
}
