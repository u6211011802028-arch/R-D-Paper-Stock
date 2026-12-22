export type StockStatus = 'normal' | 'low' | 'out';

export type ViewKey = 'overview' | 'entry' | 'history' | 'catalog' | 'sheets';

export interface CatalogItem {
  id: string;
  category: string;
  skuCode: string;
  description: string;
  unit: string;
  lowStockThreshold: number;
  sortOrder: number;
  active: boolean;
}

export interface MonthlyEntryRow {
  itemId: string;
  remaining: number;
  orderMore: number;
  note: string;
}

export interface MonthlySnapshot {
  monthKey: string; // Format: YYYY-MM
  asOfDate: string; // Format: YYYY-MM-DD
  updatedAt: string; // ISO timestamp
  rows: Record<string, MonthlyEntryRow>;
}

export interface AppDataState {
  version: number;
  catalog: CatalogItem[];
  snapshots: Record<string, MonthlySnapshot>;
}

export interface ConfirmModalConfig {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}
