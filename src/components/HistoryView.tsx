import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Printer,
  Search,
  Upload,
} from 'lucide-react';
import {
  formatDateDmy,
  formatThaiDate,
  getSnapshotTotals,
  getSortedMonthKeys,
  getStockStatus,
  getTodayIsoDate,
  groupCatalogByCategory,
  sortCatalogItems,
} from '../data/initialData';
import {
  CatalogItem,
  ConfirmModalConfig,
  MonthlySnapshot,
  StockStatus,
} from '../types/stock';
import {
  exportAllMonthsCsv,
  exportMonthlySnapshotCsv,
  parseMonthlyStockCsv,
} from '../utils/csv';
import { PurchaseFormModal } from './PurchaseFormModal';
import { StatusLabel } from './StatusLabel';

interface HistoryViewProps {
  catalog: CatalogItem[];
  snapshots: Record<string, MonthlySnapshot>;
  selectedMonthKey: string;
  onSelectMonthKey: (monthKey: string) => void;
  onEditMonth: (monthKey: string) => void;
  onSaveSnapshot: (snapshot: MonthlySnapshot, newCatalogItems?: CatalogItem[]) => void;
  onRequestConfirm: (config: ConfirmModalConfig) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

type HistoryMode = 'single' | 'compare';

export const HistoryView: React.FC<HistoryViewProps> = ({
  catalog,
  snapshots,
  selectedMonthKey,
  onSelectMonthKey,
  onEditMonth,
  onSaveSnapshot,
  onRequestConfirm,
  onNotify,
}) => {
  const sortedAsc = useMemo(() => getSortedMonthKeys(snapshots), [snapshots]);
  const sortedDesc = useMemo(() => [...sortedAsc].reverse(), [sortedAsc]);

  const activeMonthKey = snapshots[selectedMonthKey]
    ? selectedMonthKey
    : sortedDesc[0] ?? '';

  const [mode, setMode] = useState<HistoryMode>('single');
  const [compareBaseKey, setCompareBaseKey] = useState<string>(() => {
    if (sortedAsc.length >= 2) return sortedAsc[sortedAsc.length - 2];
    return sortedAsc[0] ?? '';
  });
  const [compareTargetKey, setCompareTargetKey] = useState<string>(
    () => sortedAsc[sortedAsc.length - 1] ?? ''
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!snapshots[compareTargetKey] && sortedDesc[0]) {
      setCompareTargetKey(sortedDesc[0]);
    }
    if (!snapshots[compareBaseKey] && sortedDesc.length > 0) {
      setCompareBaseKey(sortedDesc[1] ?? sortedDesc[0]);
    }
  }, [snapshots, sortedDesc, compareBaseKey, compareTargetKey]);

  const activeSnapshot = activeMonthKey ? snapshots[activeMonthKey] : undefined;
  const baseSnapshot = compareBaseKey ? snapshots[compareBaseKey] : undefined;
  const targetSnapshot = compareTargetKey ? snapshots[compareTargetKey] : undefined;

  const relevantItems = useMemo(() => {
    return sortCatalogItems(catalog).filter((item) => {
      if (item.active) return true;
      if (mode === 'single') return Boolean(activeSnapshot?.rows[item.id]);
      return Boolean(baseSnapshot?.rows[item.id] || targetSnapshot?.rows[item.id]);
    });
  }, [catalog, mode, activeSnapshot, baseSnapshot, targetSnapshot]);

  const categories = useMemo(
    () => Array.from(new Set(relevantItems.map((item) => item.category))),
    [relevantItems]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = relevantItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      const snap = mode === 'single' ? activeSnapshot : targetSnapshot;
      const row = snap?.rows[item.id];
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const status = getStockStatus(rem, item.lowStockThreshold);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (q) {
        const hay = `${item.skuCode} ${item.description} ${item.category} ${row?.note ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return groupCatalogByCategory(list);
  }, [relevantItems, categoryFilter, statusFilter, searchQuery, mode, activeSnapshot, targetSnapshot]);

  const singleTotals = useMemo(
    () =>
      getSnapshotTotals(activeSnapshot, catalog, { includeInactiveWithData: true }),
    [activeSnapshot, catalog]
  );
  const baseTotals = useMemo(
    () => getSnapshotTotals(baseSnapshot, catalog, { includeInactiveWithData: true }),
    [baseSnapshot, catalog]
  );
  const targetTotals = useMemo(
    () => getSnapshotTotals(targetSnapshot, catalog, { includeInactiveWithData: true }),
    [targetSnapshot, catalog]
  );

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const text = await file.text();
    const fallbackDate = getTodayIsoDate();
    const parsed = parseMonthlyStockCsv(text, catalog, fallbackDate);
    if ('error' in parsed) {
      onNotify(parsed.error, 'error');
      return;
    }

    onRequestConfirm({
      open: true,
      title: `นำเข้าข้อมูลจากไฟล์ ${file.name}?`,
      description: `บันทึกเป็นประวัติวันที่ ${formatThaiDate(parsed.asOfDate)} (${formatDateDmy(parsed.asOfDate)})`,
      details: [
        `ข้อมูล ณ วันที่: ${formatThaiDate(parsed.asOfDate)}`,
        `จับคู่รายการเดิมได้ ${parsed.matchedCount} รายการ`,
        parsed.createdCount > 0
          ? `เพิ่มรายการใหม่ ${parsed.createdCount} รายการ`
          : 'ไม่มีรายการใหม่เพิ่มเติม',
      ],
      confirmLabel: 'นำเข้าข้อมูล',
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
        onSelectMonthKey(parsed.asOfDate);
      },
    });
  };

  const formatDiff = (diff: number) => {
    if (diff === 0) return <span className="text-slate-400">0</span>;
    if (diff > 0) return <span className="text-emerald-700 font-medium">+{diff}</span>;
    return <span className="text-amber-700 font-medium">{diff}</span>;
  };

  if (sortedDesc.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
        <h2 className="text-lg font-semibold text-slate-900">ยังไม่มีประวัติสต๊อกตามวันที่</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          บันทึกข้อมูลสต๊อกอย่างน้อย 1 วัน หรือนำเข้าไฟล์ CSV เดิมเพื่อเริ่มดูประวัติย้อนหลังตามวันที่
        </p>
        <div className="mt-5 flex items-center justify-center gap-3">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCsv}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4" />
            <span>นำเข้าไฟล์ CSV</span>
          </button>
          <button
            type="button"
            onClick={() => onEditMonth(getTodayIsoDate())}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white hover:bg-[#0C3D68]"
          >
            <span>ไปหน้ากรอกสต๊อก</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Print-only report title */}
      <div className="print-only mb-4 border-b border-slate-300 pb-3">
        <h1 className="text-xl font-bold text-slate-900">
          {mode === 'single'
            ? 'รายงานสต๊อกกระดาษ R&D'
            : 'รายงานเปรียบเทียบสต๊อกกระดาษ R&D'}
        </h1>
        <p className="mt-1 text-sm text-slate-700">
          {mode === 'single' && activeSnapshot
            ? `ข้อมูล ณ วันที่ ${formatThaiDate(activeSnapshot.asOfDate)} (${formatDateDmy(activeSnapshot.asOfDate)})`
            : `เปรียบเทียบ ${formatThaiDate(compareBaseKey)} เทียบกับ ${formatThaiDate(compareTargetKey)}`}
        </p>
      </div>

      {/* Header */}
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            ประวัติย้อนหลังตามวันที่
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            บันทึกไว้ทั้งหมด {sortedDesc.length} วันที่
            <span className="mx-2 text-slate-300" aria-hidden="true">
              ·
            </span>
            เลือกดูรายละเอียดแต่ละวันหรือเปรียบเทียบผลต่างระหว่าง 2 วันที่ได้
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCsv}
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
            onClick={() => {
              exportAllMonthsCsv(snapshots, catalog);
              onNotify('ส่งออกประวัติทุกวันที่ (stock-rd-all-months.csv) แล้ว', 'success');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4 text-slate-500" />
            <span>ส่งออกทั้งหมด</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4 text-slate-500" />
            <span>พิมพ์</span>
          </button>
        </div>
      </div>

      {/* Saved Dates Selector Strip */}
      <div className="no-print flex items-center gap-2 overflow-x-auto pb-1">
        {sortedDesc.map((dateKey) => {
          const snap = snapshots[dateKey];
          const displayDate = snap.asOfDate || dateKey;
          const totals = getSnapshotTotals(snap, catalog, { includeInactiveWithData: true });
          const isSelected = mode === 'single' && dateKey === activeMonthKey;
          return (
            <button
              key={dateKey}
              type="button"
              onClick={() => {
                setMode('single');
                onSelectMonthKey(dateKey);
              }}
              className={`min-w-[184px] shrink-0 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                isSelected
                  ? 'border-[#0F4C81] bg-[#EFF5FB]'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`text-sm font-semibold whitespace-nowrap ${
                    isSelected ? 'text-[#0F4C81]' : 'text-slate-900'
                  }`}
                >
                  {formatThaiDate(displayDate)}
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {formatDateDmy(displayDate)}
                </span>
              </div>
              <div className="mt-1 font-mono text-xs tabular-nums text-slate-600">
                รวม {totals.total}
                <span className="mx-1.5 text-slate-300" aria-hidden="true">
                  ·
                </span>
                สั่ง {totals.orderMore}
              </div>
            </button>
          );
        })}
      </div>

      {/* View Mode Bar + Actions */}
      <div className="no-print flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-lg bg-slate-100 p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'single'}
              onClick={() => setMode('single')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'single'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ดูตามวันที่
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'compare'}
              onClick={() => setMode('compare')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'compare'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>เปรียบเทียบ 2 วันที่</span>
            </button>
          </div>

          {mode === 'single' && activeSnapshot && (
            <div className="text-xs text-slate-600">
              ข้อมูล ณ วันที่{' '}
              <span className="font-mono font-medium text-slate-900">
                {formatThaiDate(activeSnapshot.asOfDate)}
              </span>
            </div>
          )}

          {mode === 'compare' && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <select
                aria-label="วันที่ตั้งต้น"
                value={compareBaseKey}
                onChange={(e) => setCompareBaseKey(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-[#0F4C81] focus:outline-none"
              >
                {sortedAsc.map((k) => {
                  const d = snapshots[k]?.asOfDate || k;
                  return (
                    <option key={k} value={k}>
                      {formatThaiDate(d)} ({formatDateDmy(d)})
                    </option>
                  );
                })}
              </select>
              <span>เทียบกับ</span>
              <select
                aria-label="วันที่เป้าหมาย"
                value={compareTargetKey}
                onChange={(e) => setCompareTargetKey(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-[#0F4C81] focus:outline-none"
              >
                {sortedAsc.map((k) => {
                  const d = snapshots[k]?.asOfDate || k;
                  return (
                    <option key={k} value={k}>
                      {formatThaiDate(d)} ({formatDateDmy(d)})
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </div>

        {mode === 'single' && activeSnapshot && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsFormModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81]/30 bg-[#EFF5FB] px-3 py-1.5 text-xs font-medium text-[#0F4C81] transition-colors hover:bg-[#E1EEF9] whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>ใบขอซื้อ PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportMonthlySnapshotCsv(activeSnapshot, catalog);
                onNotify(
                  `ส่งออกไฟล์ stock-rd-${formatDateDmy(activeSnapshot.asOfDate)}.csv แล้ว`,
                  'success'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV วันนี้</span>
            </button>
            <button
              type="button"
              onClick={() => onEditMonth(activeSnapshot.asOfDate || activeMonthKey)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#0C3D68] whitespace-nowrap shrink-0"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>แก้ไขวันนี้</span>
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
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
            aria-label="กรองหมวดหมู่"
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

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto">
          {(
            [
              { key: 'all', label: 'ทั้งหมด' },
              { key: 'out', label: 'หมด' },
              { key: 'low', label: 'สต๊อกต่ำ' },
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

      {/* History Data Table */}
      <div className="print-table-wrap overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {mode === 'single' ? (
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">รหัสสินค้าภายใน</th>
                <th className="w-24 px-3 py-3 text-right">คงเหลือ</th>
                <th className="w-24 px-3 py-3 text-right">สั่งเพิ่ม</th>
                <th className="w-24 px-3 py-3 text-right">รวม</th>
                <th className="w-28 px-3 py-3">สถานะ</th>
                <th className="px-4 py-3">หมายเหตุ</th>
              </tr>
            </thead>
            <tbody>
              {filteredGroups.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-500">
                    ไม่พบรายการที่ตรงกับเงื่อนไขการค้นหา
                  </td>
                </tr>
              ) : (
                filteredGroups.map((group) => (
                  <React.Fragment key={group.category}>
                    <tr className="border-y border-slate-200 bg-slate-50/90">
                      <td className="px-4 py-2 text-xs font-semibold text-slate-800" colSpan={6}>
                        {group.category}
                      </td>
                    </tr>
                    {group.items.map((item) => {
                      const row = activeSnapshot?.rows[item.id];
                      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
                      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
                      const status = getStockStatus(rem, item.lowStockThreshold);
                      return (
                        <tr
                          key={item.id}
                          className="h-10 border-b border-slate-100 transition-colors hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-2">
                            <div className="font-mono text-xs font-medium text-slate-900">
                              {item.skuCode}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.description} · {item.unit}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900">
                            {rem}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#0F4C81]">
                            {ord}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {rem + ord}
                          </td>
                          <td className="px-3 py-2">
                            <StatusLabel status={status} />
                          </td>
                          <td className="px-4 py-2 text-xs text-slate-700">
                            {row?.note || <span className="text-slate-300">-</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td className="px-4 py-3 text-sm">รวมทั้งสิ้น ({singleTotals.itemCount} รายการ)</td>
                <td className="px-3 py-3 text-right font-mono tabular-nums">
                  {singleTotals.remaining}
                </td>
                <td className="px-3 py-3 text-right font-mono tabular-nums text-[#0F4C81]">
                  {singleTotals.orderMore}
                </td>
                <td className="px-3 py-3 text-right font-mono tabular-nums">{singleTotals.total}</td>
                <td colSpan={2} className="px-3 py-3 text-xs font-normal text-slate-600">
                  หมด {singleTotals.outCount} · สต๊อกต่ำ {singleTotals.lowCount}
                </td>
              </tr>
            </tfoot>
          </table>
        ) : (
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">รหัสสินค้าภายใน</th>
                <th className="px-3 py-3 text-right">
                  คงเหลือ ({formatThaiDate(compareBaseKey)})
                </th>
                <th className="px-3 py-3 text-right">
                  คงเหลือ ({formatThaiDate(compareTargetKey)})
                </th>
                <th className="px-3 py-3 text-right">ผลต่างคงเหลือ</th>
                <th className="px-3 py-3 text-right">
                  สั่งเพิ่ม ({formatThaiDate(compareTargetKey)})
                </th>
                <th className="px-3 py-3 text-right">รวม ({formatThaiDate(compareTargetKey)})</th>
                <th className="px-3 py-3 text-right">ผลต่างรวม</th>
              </tr>
            </thead>
            <tbody>
              {filteredGroups.map((group) => (
                <React.Fragment key={group.category}>
                  <tr className="border-y border-slate-200 bg-slate-50/90">
                    <td className="px-4 py-2 text-xs font-semibold text-slate-800" colSpan={7}>
                      {group.category}
                    </td>
                  </tr>
                  {group.items.map((item) => {
                    const b = baseSnapshot?.rows[item.id];
                    const t = targetSnapshot?.rows[item.id];
                    const bRem = b ? Math.max(0, Number(b.remaining) || 0) : 0;
                    const bOrd = b ? Math.max(0, Number(b.orderMore) || 0) : 0;
                    const tRem = t ? Math.max(0, Number(t.remaining) || 0) : 0;
                    const tOrd = t ? Math.max(0, Number(t.orderMore) || 0) : 0;
                    const bTot = bRem + bOrd;
                    const tTot = tRem + tOrd;
                    return (
                      <tr
                        key={item.id}
                        className="h-10 border-b border-slate-100 transition-colors hover:bg-slate-50/70"
                      >
                        <td className="px-4 py-2">
                          <div className="font-mono text-xs font-medium text-slate-900">
                            {item.skuCode}
                          </div>
                          <div className="text-[11px] text-slate-500">{item.description}</div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                          {bRem}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-medium tabular-nums text-slate-900">
                          {tRem}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                          {formatDiff(tRem - bRem)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#0F4C81]">
                          {tOrd}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                          {tTot}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                          {formatDiff(tTot - bTot)}
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td className="px-4 py-3 text-sm">รวมทั้งสิ้น</td>
                <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600">
                  {baseTotals.remaining}
                </td>
                <td className="px-3 py-3 text-right font-mono tabular-nums">
                  {targetTotals.remaining}
                </td>
                <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                  {formatDiff(targetTotals.remaining - baseTotals.remaining)}
                </td>
                <td className="px-3 py-3 text-right font-mono tabular-nums text-[#0F4C81]">
                  {targetTotals.orderMore}
                </td>
                <td className="px-3 py-3 text-right font-mono tabular-nums">{targetTotals.total}</td>
                <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                  {formatDiff(targetTotals.total - baseTotals.total)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>

      {activeSnapshot && (
        <PurchaseFormModal
          open={isFormModalOpen}
          onClose={() => setIsFormModalOpen(false)}
          monthKey={activeMonthKey}
          asOfDate={activeSnapshot.asOfDate}
          catalog={catalog}
          rowMap={activeSnapshot.rows}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
