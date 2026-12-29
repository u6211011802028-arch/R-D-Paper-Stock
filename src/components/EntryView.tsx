import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Copy,
  Download,
  Eraser,
  FileText,
  Loader2,
  Printer,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatDateDmy,
  formatThaiDate,
  getNextDateKey,
  getPreviousDateKey,
  getSortedMonthKeys,
  getStockStatus,
  getTodayIsoDate,
  groupCatalogByCategory,
  sortCatalogItems,
} from '../data/initialData';
import {
  CatalogItem,
  ConfirmModalConfig,
  MonthlyEntryRow,
  MonthlySnapshot,
  StockStatus,
} from '../types/stock';
import { exportMonthlySnapshotCsv, parseMonthlyStockCsv } from '../utils/csv';
import {
  SavedSheetsConfig,
  SheetsApiError,
  writeMonthToSheet,
  writeMonthViaAppsScript,
} from '../utils/googleSheets';
import { DateInputDmy } from './DateInputDmy';
import { PurchaseFormModal } from './PurchaseFormModal';
import { StatusLabel } from './StatusLabel';

interface EntryViewProps {
  catalog: CatalogItem[];
  snapshots: Record<string, MonthlySnapshot>;
  selectedMonthKey: string;
  onChangeMonthKey: (monthKey: string) => void;
  onSaveSnapshot: (snapshot: MonthlySnapshot, newCatalogItems?: CatalogItem[]) => void;
  onDeleteSnapshot: (monthKey: string) => void;
  onRequestConfirm: (config: ConfirmModalConfig) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
  accessToken?: string | null;
  sheetsConfig?: SavedSheetsConfig | null;
  onUpdateSheetsConfig?: (config: SavedSheetsConfig | null) => void;
  onAuthExpired?: () => void;
  onOpenSheetsView?: () => void;
}

function buildDraftRows(
  catalog: CatalogItem[],
  baseSnapshot: MonthlySnapshot | undefined,
  carryOverMode: 'exact' | 'fromTotal' | 'fromRemaining' | 'zero'
): Record<string, MonthlyEntryRow> {
  const rows: Record<string, MonthlyEntryRow> = {};
  for (const item of catalog) {
    if (!item.active && !baseSnapshot?.rows[item.id]) continue;
    const prev = baseSnapshot?.rows[item.id];
    if (carryOverMode === 'exact' && prev) {
      rows[item.id] = {
        itemId: item.id,
        remaining: Math.max(0, Number(prev.remaining) || 0),
        orderMore: Math.max(0, Number(prev.orderMore) || 0),
        note: prev.note ?? '',
      };
    } else if (carryOverMode === 'fromTotal' && prev) {
      const rem = Math.max(0, Number(prev.remaining) || 0);
      const ord = Math.max(0, Number(prev.orderMore) || 0);
      rows[item.id] = {
        itemId: item.id,
        remaining: rem + ord,
        orderMore: 0,
        note: '',
      };
    } else if (carryOverMode === 'fromRemaining' && prev) {
      rows[item.id] = {
        itemId: item.id,
        remaining: Math.max(0, Number(prev.remaining) || 0),
        orderMore: 0,
        note: '',
      };
    } else {
      rows[item.id] = {
        itemId: item.id,
        remaining: 0,
        orderMore: 0,
        note: '',
      };
    }
  }
  return rows;
}

function normalizeDateKey(input: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
  if (/^\d{4}-\d{2}$/.test(input)) return `${input}-20`;
  return getTodayIsoDate();
}

export const EntryView: React.FC<EntryViewProps> = ({
  catalog,
  snapshots,
  selectedMonthKey,
  onChangeMonthKey,
  onSaveSnapshot,
  onDeleteSnapshot,
  onRequestConfirm,
  onNotify,
  accessToken,
  sheetsConfig,
  onUpdateSheetsConfig,
  onAuthExpired,
}) => {
  const selectedDateKey = normalizeDateKey(selectedMonthKey);
  const sortedDateKeys = useMemo(() => getSortedMonthKeys(snapshots), [snapshots]);
  const existingSnapshot = snapshots[selectedDateKey];

  // Find nearest earlier saved date for carry-over default
  const nearestPrevDateKey = useMemo(() => {
    const earlier = sortedDateKeys.filter((k) => {
      const d = snapshots[k]?.asOfDate || k;
      return d < selectedDateKey;
    });
    return earlier.length > 0 ? earlier[earlier.length - 1] : undefined;
  }, [sortedDateKeys, snapshots, selectedDateKey]);

  const nearestPrevSnapshot = nearestPrevDateKey
    ? snapshots[nearestPrevDateKey]
    : undefined;

  const [asOfDate, setAsOfDate] = useState<string>(selectedDateKey);
  const [draftRows, setDraftRows] = useState<Record<string, MonthlyEntryRow>>(() =>
    existingSnapshot
      ? buildDraftRows(catalog, existingSnapshot, 'exact')
      : buildDraftRows(catalog, nearestPrevSnapshot, nearestPrevSnapshot ? 'fromTotal' : 'zero')
  );
  const [isDirty, setIsDirty] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [isPushingSheet, setIsPushingSheet] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const prevDateKeyRef = useRef<string>(selectedDateKey);

  // Sync draft when switching selectedDateKey or when background Sheets sync updates this date while clean
  useEffect(() => {
    const switchedDate = prevDateKeyRef.current !== selectedDateKey;
    prevDateKeyRef.current = selectedDateKey;
    if (!switchedDate && isDirty) return;

    const snap = snapshots[selectedDateKey];
    if (snap) {
      setAsOfDate(snap.asOfDate || selectedDateKey);
      setDraftRows(buildDraftRows(catalog, snap, 'exact'));
    } else {
      const earlier = getSortedMonthKeys(snapshots).filter((k) => {
        const d = snapshots[k]?.asOfDate || k;
        return d < selectedDateKey;
      });
      const prevKey = earlier.length > 0 ? earlier[earlier.length - 1] : undefined;
      const prevSnap = prevKey ? snapshots[prevKey] : undefined;
      setAsOfDate(selectedDateKey);
      setDraftRows(buildDraftRows(catalog, prevSnap, prevSnap ? 'fromTotal' : 'zero'));
    }
    if (switchedDate) {
      setIsDirty(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDateKey, existingSnapshot?.updatedAt]);

  // Ensure newly added active catalog items exist in draft rows
  useEffect(() => {
    setDraftRows((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const item of catalog) {
        if (item.active && !next[item.id]) {
          next[item.id] = { itemId: item.id, remaining: 0, orderMore: 0, note: '' };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [catalog]);

  const editableCatalog = useMemo(
    () =>
      sortCatalogItems(catalog).filter(
        (item) => item.active || Boolean(existingSnapshot?.rows[item.id])
      ),
    [catalog, existingSnapshot]
  );

  const categories = useMemo(
    () => Array.from(new Set(editableCatalog.map((item) => item.category))),
    [editableCatalog]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = editableCatalog.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      const row = draftRows[item.id] ?? { itemId: item.id, remaining: 0, orderMore: 0, note: '' };
      const status = getStockStatus(row.remaining, item.lowStockThreshold);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (q) {
        const hay = `${item.skuCode} ${item.description} ${item.category} ${row.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return groupCatalogByCategory(filtered);
  }, [editableCatalog, categoryFilter, statusFilter, searchQuery, draftRows]);

  const summary = useMemo(() => {
    let remaining = 0;
    let orderMore = 0;
    let lowCount = 0;
    let outCount = 0;
    for (const item of editableCatalog) {
      const row = draftRows[item.id];
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      remaining += rem;
      orderMore += ord;
      const status = getStockStatus(rem, item.lowStockThreshold);
      if (status === 'out') outCount += 1;
      else if (status === 'low') lowCount += 1;
    }
    return { remaining, orderMore, total: remaining + orderMore, lowCount, outCount };
  }, [editableCatalog, draftRows]);

  const handleRowChange = (
    itemId: string,
    field: 'remaining' | 'orderMore' | 'note',
    rawValue: string
  ) => {
    setDraftRows((prev) => {
      const current = prev[itemId] ?? { itemId, remaining: 0, orderMore: 0, note: '' };
      if (field === 'note') {
        return { ...prev, [itemId]: { ...current, note: rawValue } };
      }
      const parsed = rawValue === '' ? 0 : Math.max(0, Math.floor(Number(rawValue) || 0));
      return { ...prev, [itemId]: { ...current, [field]: parsed } };
    });
    setIsDirty(true);
  };

  const handleDateSwitch = (nextDateKey: string) => {
    if (!nextDateKey || !/^\d{4}-\d{2}-\d{2}$/.test(nextDateKey) || nextDateKey === selectedDateKey) {
      return;
    }
    if (isDirty) {
      onRequestConfirm({
        open: true,
        title: 'เปลี่ยนวันที่โดยไม่บันทึก?',
        description: `คุณมีการแก้ไขที่ยังไม่บันทึกในวันที่ ${formatThaiDate(selectedDateKey)} หากเปลี่ยนวันที่ข้อมูลที่แก้ไขจะหายไป`,
        confirmLabel: 'เปลี่ยนวันที่',
        cancelLabel: 'อยู่หน้านี้ต่อ',
        tone: 'danger',
        onConfirm: () => onChangeMonthKey(nextDateKey),
      });
      return;
    }
    onChangeMonthKey(nextDateKey);
  };

  const handlePullFromPrevious = (mode: 'fromTotal' | 'fromRemaining' | 'zero') => {
    if (mode === 'zero') {
      setDraftRows(buildDraftRows(editableCatalog, undefined, 'zero'));
      setIsDirty(true);
      onNotify('ล้างตัวเลขทุกรายการเป็น 0 แล้ว', 'info');
      return;
    }
    if (!nearestPrevSnapshot || !nearestPrevDateKey) {
      onNotify('ยังไม่มีข้อมูลครั้งก่อนหน้าสำหรับดึงยอด', 'warning');
      return;
    }
    setDraftRows(buildDraftRows(editableCatalog, nearestPrevSnapshot, mode));
    setIsDirty(true);
    onNotify(
      mode === 'fromTotal'
        ? `ดึงยอดรวมจากวันที่ ${formatThaiDate(nearestPrevDateKey)} มาเป็นคงเหลือแล้ว`
        : `ดึงยอดคงเหลือจากวันที่ ${formatThaiDate(nearestPrevDateKey)} แล้ว`,
      'info'
    );
  };

  const buildSnapshotForSave = (): MonthlySnapshot => {
    const saveDate = asOfDate || selectedDateKey;
    const cleanRows: Record<string, MonthlyEntryRow> = {};
    for (const item of editableCatalog) {
      const row = draftRows[item.id];
      cleanRows[item.id] = {
        itemId: item.id,
        remaining: row ? Math.max(0, Math.floor(Number(row.remaining) || 0)) : 0,
        orderMore: row ? Math.max(0, Math.floor(Number(row.orderMore) || 0)) : 0,
        note: (row?.note ?? '').trim(),
      };
    }

    return {
      monthKey: saveDate.slice(0, 7),
      asOfDate: saveDate,
      updatedAt: new Date().toISOString(),
      rows: cleanRows,
    };
  };

  const canUseAppsScript = Boolean(sheetsConfig?.appsScriptUrl);
  const canUseOAuth = Boolean(accessToken && sheetsConfig?.spreadsheetId);
  const isSheetsConnected = Boolean(sheetsConfig && (canUseAppsScript || canUseOAuth));

  const executeUnifiedSave = async () => {
    const snapshot = buildSnapshotForSave();
    const saveDate = snapshot.asOfDate;

    // If Google Sheets isn't connected, just save locally
    if (!sheetsConfig || !isSheetsConnected) {
      onSaveSnapshot(snapshot);
      if (saveDate !== selectedDateKey) {
        onChangeMonthKey(saveDate);
      }
      setIsDirty(false);
      return;
    }

    const useAppsScript =
      canUseAppsScript && (sheetsConfig.mode === 'appsScript' || !canUseOAuth);
    // Always store each saved date in its own DD-MM-YYYY tab so earlier dates are never overwritten
    const tabTitle = formatDateDmy(saveDate);

    setIsPushingSheet(true);
    try {
      const updatedMeta =
        useAppsScript && sheetsConfig.appsScriptUrl
          ? await writeMonthViaAppsScript(
              sheetsConfig.appsScriptUrl,
              tabTitle,
              snapshot,
              catalog
            )
          : await writeMonthToSheet(
              sheetsConfig.spreadsheetId,
              tabTitle,
              snapshot,
              catalog,
              accessToken as string
            );
      onSaveSnapshot(snapshot);
      if (saveDate !== selectedDateKey) {
        onChangeMonthKey(saveDate);
      }
      setIsDirty(false);
      onUpdateSheetsConfig?.({
        ...sheetsConfig,
        spreadsheetId: updatedMeta.spreadsheetId || sheetsConfig.spreadsheetId,
        spreadsheetTitle: updatedMeta.title || sheetsConfig.spreadsheetTitle,
        spreadsheetUrl: updatedMeta.spreadsheetUrl || sheetsConfig.spreadsheetUrl,
        selectedSheetTitle: tabTitle,
        lastSyncedAt: new Date().toISOString(),
      });
      onNotify(
        `บันทึกวันที่ ${formatThaiDate(saveDate)} และส่งเข้า Google Sheets (แท็บ "${tabTitle}") เรียบร้อยแล้ว`,
        'success'
      );
    } catch (err) {
      // Always keep local data safe even if Google Sheets is temporarily unreachable
      onSaveSnapshot(snapshot);
      if (saveDate !== selectedDateKey) {
        onChangeMonthKey(saveDate);
      }
      setIsDirty(false);
      if (err instanceof SheetsApiError && err.status === 401) {
        onAuthExpired?.();
        onNotify(
          'บันทึกในเครื่องแล้ว แต่เซสชัน Google หมดอายุ กรุณาเข้าสู่ระบบใหม่เพื่อส่งเข้า Sheets',
          'warning'
        );
      } else {
        onNotify(
          `บันทึกในเครื่องแล้ว แต่ส่งเข้า Google Sheets ไม่สำเร็จ: ${
            err instanceof Error ? err.message : 'กรุณาลองอีกครั้ง'
          }`,
          'warning'
        );
      }
    } finally {
      setIsPushingSheet(false);
    }
  };

  const handleSaveClick = () => {
    const saveDate = asOfDate || selectedDateKey;
    const tabTitle = formatDateDmy(saveDate);

    if (isSheetsConnected && sheetsConfig) {
      onRequestConfirm({
        open: true,
        title: existingSnapshot
          ? `บันทึกทับวันที่ ${formatThaiDate(saveDate)} และส่งเข้า Google Sheets?`
          : `บันทึกวันที่ ${formatThaiDate(saveDate)} และส่งเข้า Google Sheets?`,
        description: existingSnapshot
          ? `ระบบจะแทนที่ข้อมูลเดิมของวันที่ ${formatThaiDate(saveDate)} ทั้งในแอปและแท็บ "${tabTitle}" ของไฟล์ "${sheetsConfig.spreadsheetTitle}" (ไม่ทับแท็บวันอื่น)`
          : `ระบบจะบันทึกข้อมูลลงในแอปและสร้าง/อัปเดตแท็บ "${tabTitle}" ในไฟล์ "${sheetsConfig.spreadsheetTitle}" แยกตามวันที่โดยไม่ทับวันอื่น`,
        details: [
          `ไฟล์ Sheets: ${sheetsConfig.spreadsheetTitle}`,
          `แท็บปลายทาง: ${tabTitle} (แยกตามวันที่)`,
          `ข้อมูล ณ วันที่: ${formatThaiDate(saveDate)}`,
          `จำนวนรายการ: ${editableCatalog.length} รายการ`,
          `คงเหลือรวม ${summary.remaining} · สั่งเพิ่มรวม ${summary.orderMore} · รวม ${summary.total}`,
        ],
        confirmLabel: existingSnapshot ? 'ยืนยันบันทึกทับและส่ง Sheets' : 'ยืนยันบันทึกและส่ง Sheets',
        onConfirm: executeUnifiedSave,
      });
      return;
    }

    if (existingSnapshot) {
      onRequestConfirm({
        open: true,
        title: `บันทึกทับข้อมูลวันที่ ${formatThaiDate(saveDate)}?`,
        description:
          'วันที่นี้มีข้อมูลบันทึกไว้อยู่แล้ว การบันทึกจะแทนที่ตัวเลขและหมายเหตุเดิมของวันนี้',
        details: [
          `ข้อมูล ณ วันที่: ${formatThaiDate(saveDate)}`,
          `จำนวนรายการ: ${editableCatalog.length} รายการ`,
          `คงเหลือรวม ${summary.remaining} · สั่งเพิ่มรวม ${summary.orderMore} · รวม ${summary.total}`,
        ],
        confirmLabel: 'ยืนยันบันทึกทับ',
        onConfirm: executeUnifiedSave,
      });
    } else {
      void executeUnifiedSave();
    }
  };

  const handleDeleteClick = () => {
    if (!existingSnapshot) return;
    onRequestConfirm({
      open: true,
      title: `ลบข้อมูลวันที่ ${formatThaiDate(selectedDateKey)}?`,
      description: 'การลบจะนำประวัติสต๊อกของวันที่นี้ออกจากเครื่องถาวร และไม่สามารถย้อนกลับได้',
      confirmLabel: 'ลบวันนี้',
      tone: 'danger',
      onConfirm: () => {
        onDeleteSnapshot(selectedDateKey);
        setIsDirty(false);
      },
    });
  };

  const handleExportCurrentCsv = () => {
    const saveDate = asOfDate || selectedDateKey;
    const tempSnapshot: MonthlySnapshot = {
      monthKey: saveDate.slice(0, 7),
      asOfDate: saveDate,
      updatedAt: new Date().toISOString(),
      rows: draftRows,
    };
    exportMonthlySnapshotCsv(tempSnapshot, catalog);
    onNotify(`ส่งออกไฟล์ stock-rd-${formatDateDmy(saveDate)}.csv แล้ว`, 'success');
  };

  const handleCsvFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const text = await file.text();
    const parsed = parseMonthlyStockCsv(text, catalog, selectedDateKey);
    if ('error' in parsed) {
      onNotify(parsed.error, 'error');
      return;
    }

    onRequestConfirm({
      open: true,
      title: `นำเข้าข้อมูลจากไฟล์ ${file.name}?`,
      description: `ระบบพบรายการสต๊อกวันที่ ${formatThaiDate(parsed.asOfDate)} (${formatDateDmy(parsed.asOfDate)})`,
      details: [
        `ข้อมูล ณ วันที่: ${formatThaiDate(parsed.asOfDate)}`,
        `จับคู่รายการเดิมได้ ${parsed.matchedCount} รายการ`,
        parsed.createdCount > 0
          ? `พบรายการใหม่ที่จะเพิ่มเข้าระบบ ${parsed.createdCount} รายการ`
          : 'ไม่มีรายการใหม่เพิ่มเติม',
      ],
      confirmLabel: 'นำเข้าและบันทึก',
      onConfirm: () => {
        onSaveSnapshot(
          {
            monthKey: parsed.asOfDate.slice(0, 7),
            asOfDate: parsed.asOfDate,
            updatedAt: new Date().toISOString(),
            rows: parsed.rows,
          },
          parsed.newCatalogItems
        );
        onChangeMonthKey(parsed.asOfDate);
        setAsOfDate(parsed.asOfDate);
        setDraftRows(parsed.rows);
        setIsDirty(false);
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Print-only header */}
      <div className="print-only mb-4 border-b border-slate-300 pb-3">
        <h1 className="text-xl font-bold text-slate-900">สต๊อกกระดาษ R&amp;D</h1>
        <p className="mt-1 text-sm text-slate-700">
          ข้อมูล ณ วันที่ {formatThaiDate(asOfDate)} ({formatDateDmy(asOfDate)})
        </p>
      </div>

      {/* Header & Primary Action */}
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            กรอกสต๊อกตามวันที่
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {existingSnapshot ? (
              <>
                บันทึกวันที่ {formatThaiDate(selectedDateKey)} ไว้แล้วเมื่อ{' '}
                {new Date(existingSnapshot.updatedAt).toLocaleString('th-TH', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </>
            ) : (
              <>
                วันที่ใหม่ (ยังไม่บันทึก)
                {nearestPrevDateKey && (
                  <>
                    <span className="mx-2 text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    ดึงยอดรวมเริ่มต้นจากวันที่ {formatThaiDate(nearestPrevDateKey)} ให้แล้ว
                  </>
                )}
              </>
            )}
            {isDirty && (
              <>
                <span className="mx-2 text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="font-medium text-amber-700">มีการแก้ไขที่ยังไม่บันทึก</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvFileSelected}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-4 w-4 text-slate-500" />
            <span>นำเข้า CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportCurrentCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4 text-slate-500" />
            <span>ส่งออก CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setIsFormModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81]/30 bg-[#EFF5FB] px-3 py-2 text-sm font-medium text-[#0F4C81] transition-colors hover:bg-[#E1EEF9] whitespace-nowrap shrink-0"
          >
            <FileText className="h-4 w-4" />
            <span>ใบขอซื้อ PDF</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4 text-slate-500" />
            <span>พิมพ์</span>
          </button>
          <button
            type="button"
            disabled={isPushingSheet}
            onClick={handleSaveClick}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isPushingSheet ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isSheetsConnected ? (
              <CloudUpload className="h-4 w-4" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span>
              {isSheetsConnected
                ? existingSnapshot
                  ? 'บันทึกทับและส่ง Sheets'
                  : 'บันทึกและส่ง Sheets'
                : existingSnapshot
                  ? 'บันทึกทับวันที่นี้'
                  : 'บันทึกวันที่นี้'}
            </span>
          </button>
        </div>
      </div>

      {/* Date & Carry-over Controls */}
      <div className="no-print flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleDateSwitch(getPreviousDateKey(selectedDateKey))}
              aria-label="วันก่อนหน้า"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <DateInputDmy
              ariaLabel="เลือกวันที่ที่ต้องการบันทึก"
              value={asOfDate}
              onChange={(next) => {
                if (next) {
                  handleDateSwitch(next);
                }
              }}
            />
            <button
              type="button"
              onClick={() => handleDateSwitch(getNextDateKey(selectedDateKey))}
              aria-label="วันถัดไป"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="ml-1 text-sm font-medium text-slate-700 whitespace-nowrap">
              {formatThaiDate(asOfDate)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleDateSwitch(getTodayIsoDate())}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
          >
            วันนี้
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!nearestPrevSnapshot}
            onClick={() => handlePullFromPrevious('fromTotal')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>ดึงยอดรวมครั้งก่อน</span>
          </button>
          <button
            type="button"
            disabled={!nearestPrevSnapshot}
            onClick={() => handlePullFromPrevious('fromRemaining')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>ดึงคงเหลือครั้งก่อน</span>
          </button>
          <button
            type="button"
            onClick={() => handlePullFromPrevious('zero')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>ล้างเป็น 0</span>
          </button>
          {existingSnapshot && (
            <button
              type="button"
              onClick={handleDeleteClick}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ลบวันนี้</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder="ค้นหารหัสสินค้า หมวด หรือหมายเหตุ..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
            />
          </div>

          <select
            aria-label="กรองตามหมวดหมู่"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
          >
            <option value="all">ทุกหมวดหมู่</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div
          className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto"
          role="group"
          aria-label="กรองตามสถานะสต๊อก"
        >
          {(
            [
              { key: 'all', label: 'ทั้งหมด' },
              { key: 'out', label: `หมด (${summary.outCount})` },
              { key: 'low', label: `ต่ำ (${summary.lowCount})` },
              { key: 'normal', label: 'ปกติ' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setStatusFilter(opt.key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === opt.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grouped Editable Stock Table */}
      <div className="print-table-wrap overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[820px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-3">รหัสสินค้าภายใน</th>
              <th className="w-28 px-3 py-3 text-right">คงเหลือ</th>
              <th className="w-28 px-3 py-3 text-right">สั่งเพิ่ม</th>
              <th className="w-24 px-3 py-3 text-right">รวม</th>
              <th className="w-28 px-3 py-3">สถานะ</th>
              <th className="min-w-[200px] px-4 py-3">หมายเหตุ</th>
            </tr>
          </thead>

          <tbody>
            {filteredGroups.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-500">
                  ไม่พบรายการกระดาษที่ตรงกับเงื่อนไขการค้นหา
                </td>
              </tr>
            ) : (
              filteredGroups.map((group) => {
                const groupRemaining = group.items.reduce(
                  (acc, item) => acc + (draftRows[item.id]?.remaining ?? 0),
                  0
                );
                const groupOrderMore = group.items.reduce(
                  (acc, item) => acc + (draftRows[item.id]?.orderMore ?? 0),
                  0
                );

                return (
                  <React.Fragment key={group.category}>
                    {/* Category Header Row */}
                    <tr className="border-y border-slate-200 bg-slate-50/90">
                      <td className="px-4 py-2 text-xs font-semibold text-slate-800" colSpan={1}>
                        {group.category}
                        <span className="ml-2 font-normal text-slate-500">
                          {group.items.length} รายการ
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-600">
                        {groupRemaining}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-600">
                        {groupOrderMore}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs font-semibold tabular-nums text-slate-700">
                        {groupRemaining + groupOrderMore}
                      </td>
                      <td colSpan={2} />
                    </tr>

                    {/* Item Rows */}
                    {group.items.map((item) => {
                      const row = draftRows[item.id] ?? {
                        itemId: item.id,
                        remaining: 0,
                        orderMore: 0,
                        note: '',
                      };
                      const total = row.remaining + row.orderMore;
                      const status = getStockStatus(row.remaining, item.lowStockThreshold);

                      return (
                        <tr
                          key={item.id}
                          className="border-b border-slate-100 transition-colors hover:bg-slate-50/60"
                        >
                          <td className="px-4 py-2">
                            <div className="font-mono text-xs font-medium text-slate-900">
                              {item.skuCode}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.description}
                              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              หน่วย: {item.unit}
                              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              เตือน ≤ {item.lowStockThreshold}
                            </div>
                          </td>

                          <td className="px-3 py-1.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              aria-label={`คงเหลือ ${item.skuCode} (${item.category})`}
                              value={row.remaining}
                              onChange={(e) =>
                                handleRowChange(item.id, 'remaining', e.target.value)
                              }
                              className="no-print w-20 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-sm tabular-nums text-slate-900 transition-colors focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                            />
                            <span className="print-only font-mono tabular-nums">
                              {row.remaining}
                            </span>
                          </td>

                          <td className="px-3 py-1.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              aria-label={`สั่งเพิ่ม ${item.skuCode} (${item.category})`}
                              value={row.orderMore}
                              onChange={(e) =>
                                handleRowChange(item.id, 'orderMore', e.target.value)
                              }
                              className="no-print w-20 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-sm tabular-nums text-[#0F4C81] transition-colors focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                            />
                            <span className="print-only font-mono tabular-nums">
                              {row.orderMore}
                            </span>
                          </td>

                          <td className="px-3 py-2 text-right font-mono text-sm font-semibold tabular-nums text-slate-900">
                            {total}
                          </td>

                          <td className="px-3 py-2">
                            <StatusLabel status={status} />
                          </td>

                          <td className="px-4 py-1.5">
                            <input
                              type="text"
                              placeholder="เช่น การตลาดคืน 3 แพ็ค"
                              aria-label={`หมายเหตุ ${item.skuCode} (${item.category})`}
                              value={row.note}
                              onChange={(e) =>
                                handleRowChange(item.id, 'note', e.target.value)
                              }
                              className="no-print w-full rounded-md border border-transparent bg-transparent px-2 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 transition-colors hover:border-slate-200 focus:border-[#0F4C81] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                            />
                            <span className="print-only text-xs text-slate-700">{row.note}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })
            )}
          </tbody>

          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
              <td className="px-4 py-3 text-sm">
                รวมทั้งสิ้น ({editableCatalog.length} รายการ)
              </td>
              <td className="px-3 py-3 text-right font-mono text-sm tabular-nums">
                {summary.remaining}
              </td>
              <td className="px-3 py-3 text-right font-mono text-sm tabular-nums text-[#0F4C81]">
                {summary.orderMore}
              </td>
              <td className="px-3 py-3 text-right font-mono text-sm tabular-nums">
                {summary.total}
              </td>
              <td className="px-3 py-3 text-xs font-normal text-slate-600" colSpan={2}>
                หมด {summary.outCount} · สต๊อกต่ำ {summary.lowCount}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <PurchaseFormModal
        open={isFormModalOpen}
        onClose={() => setIsFormModalOpen(false)}
        monthKey={selectedMonthKey}
        asOfDate={asOfDate}
        catalog={catalog}
        rowMap={draftRows}
        onNotify={onNotify}
      />
    </div>
  );
};
