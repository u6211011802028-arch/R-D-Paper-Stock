import React, { useEffect, useMemo, useState } from 'react';
import { Download, Image as ImageIcon, Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import { getTodayIsoDate } from '../data/initialData';
import { CatalogItem, MonthlyEntryRow } from '../types/stock';
import { DateInputDmy } from './DateInputDmy';
import {
  buildPurchaseFormRows,
  downloadPurchaseFormPdf,
  downloadPurchaseFormPng,
  loadPurchaseFormSettings,
  processSignatureImageFile,
  PurchaseFormRow,
  PurchaseFormSettings,
  renderPurchaseFormCanvases,
  savePurchaseFormSettings,
} from '../utils/purchaseFormPdf';

interface PurchaseFormModalProps {
  open: boolean;
  onClose: () => void;
  monthKey: string;
  asOfDate: string;
  catalog: CatalogItem[];
  rowMap: Record<string, MonthlyEntryRow>;
  onNotify: (text: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

type RowOverride = Partial<
  Pick<PurchaseFormRow, 'rowDate' | 'name' | 'orderQty' | 'remainingQty' | 'unit' | 'note'>
>;

export const PurchaseFormModal: React.FC<PurchaseFormModalProps> = ({
  open,
  onClose,
  monthKey,
  asOfDate,
  catalog,
  rowMap,
  onNotify,
}) => {
  const [settings, setSettings] = useState<PurchaseFormSettings>(() =>
    loadPurchaseFormSettings()
  );
  const [requestDateIso, setRequestDateIso] = useState<string>(() => getTodayIsoDate());
  const [stockAsOfDateIso, setStockAsOfDateIso] = useState<string>(asOfDate);
  const [approverDateIso, setApproverDateIso] = useState<string>('');
  const [onlyOrdered, setOnlyOrdered] = useState<boolean>(true);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<'pdf' | 'png' | null>(null);
  const [rowOverrides, setRowOverrides] = useState<Record<string, RowOverride>>({});
  const [customRows, setCustomRows] = useState<PurchaseFormRow[]>([]);
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const [sigError, setSigError] = useState<string>('');

  // Sync dates and clear transient overrides when opening modal for a specific month
  useEffect(() => {
    if (!open) return;
    setRequestDateIso(getTodayIsoDate());
    setStockAsOfDateIso(asOfDate);
    setApproverDateIso('');
    setRowOverrides({});
    setCustomRows([]);
    setRemovedIds(new Set());
    setSigError('');
  }, [open, asOfDate, monthKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const allMergedRows: PurchaseFormRow[] = useMemo(() => {
    const baseAll = buildPurchaseFormRows(catalog, rowMap, false);
    const merged = [...baseAll, ...customRows]
      .filter((row) => !removedIds.has(row.itemId))
      .map((row) => {
        const ov = rowOverrides[row.itemId];
        if (!ov) return row;
        return {
          ...row,
          rowDate: ov.rowDate !== undefined ? ov.rowDate : row.rowDate,
          name: ov.name ?? row.name,
          orderQty: ov.orderQty ?? row.orderQty,
          remainingQty: ov.remainingQty ?? row.remainingQty,
          unit: ov.unit ?? row.unit,
          note: ov.note ?? row.note,
        };
      });
    return merged;
  }, [catalog, rowMap, customRows, removedIds, rowOverrides]);

  const baseOrderedIds = useMemo(
    () => new Set(buildPurchaseFormRows(catalog, rowMap, true).map((r) => r.itemId)),
    [catalog, rowMap]
  );

  // Keep rows visible while user edits qty down to 0 so input focus isn't lost mid-edit
  const editorRows: PurchaseFormRow[] = useMemo(() => {
    if (!onlyOrdered) return allMergedRows;
    return allMergedRows.filter(
      (row) =>
        row.itemId.startsWith('custom-') ||
        baseOrderedIds.has(row.itemId) ||
        row.orderQty > 0 ||
        rowOverrides[row.itemId]?.orderQty !== undefined
    );
  }, [allMergedRows, onlyOrdered, baseOrderedIds, rowOverrides]);

  const rows: PurchaseFormRow[] = useMemo(
    () =>
      onlyOrdered
        ? allMergedRows.filter((r) => r.orderQty > 0 || r.itemId.startsWith('custom-'))
        : allMergedRows,
    [allMergedRows, onlyOrdered]
  );

  const orderedCount = useMemo(
    () => allMergedRows.filter((r) => r.orderQty > 0 || r.itemId.startsWith('custom-')).length,
    [allMergedRows]
  );

  const totals = useMemo(() => {
    let orderSum = 0;
    let remainingSum = 0;
    for (const r of rows) {
      orderSum += r.orderQty;
      remainingSum += r.remainingQty;
    }
    return { orderSum, remainingSum, totalSum: orderSum + remainingSum };
  }, [rows]);

  const updateRowOverride = (itemId: string, patch: RowOverride) => {
    setRowOverrides((prev) => ({
      ...prev,
      [itemId]: { ...prev[itemId], ...patch },
    }));
  };

  const handleAddCustomRow = () => {
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setCustomRows((prev) => [
      ...prev,
      {
        itemId: id,
        name: 'รายการใหม่',
        orderQty: 1,
        unit: 'แพ็ค',
        remainingQty: 0,
        note: '',
      },
    ]);
  };

  const handleRemoveRow = (itemId: string) => {
    if (itemId.startsWith('custom-')) {
      setCustomRows((prev) => prev.filter((r) => r.itemId !== itemId));
    } else {
      setRemovedIds((prev) => {
        const next = new Set(prev);
        next.add(itemId);
        return next;
      });
    }
  };

  const handleResetRows = () => {
    setRowOverrides({});
    setCustomRows([]);
    setRemovedIds(new Set());
  };

  const payload = useMemo(
    () => ({
      title: 'แบบฟอร์มร้องขออนุมัติซื้อของใช้สำนักงาน',
      requestDateIso,
      stockAsOfDateIso,
      approverDateIso,
      settings,
      rows,
      monthKey,
    }),
    [requestDateIso, stockAsOfDateIso, approverDateIso, settings, rows, monthKey]
  );

  // Persist user's form defaults (department, requester, approver, year style)
  useEffect(() => {
    if (!open) return;
    savePurchaseFormSettings(settings);
  }, [settings, open]);

  // Live render exact canvas preview matching downloaded PDF
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setIsRendering(true);
    const timer = window.setTimeout(async () => {
      try {
        const canvases = await renderPurchaseFormCanvases(payload);
        if (!cancelled) {
          setPreviewUrls(canvases.map((c) => c.toDataURL('image/png')));
        }
      } catch {
        if (!cancelled) setPreviewUrls([]);
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, payload]);

  if (!open) return null;

  const handleDownloadPdf = async () => {
    setIsDownloading('pdf');
    try {
      const filename = await downloadPurchaseFormPdf(payload);
      onNotify(`ดาวน์โหลดไฟล์ ${filename} เรียบร้อยแล้ว`, 'success');
    } catch (err) {
      console.error('PDF generation failed:', err);
      onNotify(
        err instanceof Error ? err.message : 'ไม่สามารถสร้างไฟล์ PDF ได้ กรุณาลองอีกครั้ง',
        'error'
      );
    } finally {
      setIsDownloading(null);
    }
  };

  const handleDownloadPng = async () => {
    setIsDownloading('png');
    try {
      const filename = await downloadPurchaseFormPng(payload);
      onNotify(`ดาวน์โหลดรูปภาพ ${filename} เรียบร้อยแล้ว`, 'success');
    } catch {
      onNotify('ไม่สามารถสร้างไฟล์รูปภาพได้ กรุณาลองอีกครั้ง', 'error');
    } finally {
      setIsDownloading(null);
    }
  };

  const handleSignatureUpload = async (
    target: 'requesterSignature' | 'approverSignature',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSigError('');
    try {
      const res = await processSignatureImageFile(file);
      if ('error' in res) {
        setSigError(res.error);
        onNotify(res.error, 'error');
        return;
      }
      setSettings((prev) => ({ ...prev, [target]: res.dataUrl }));
      onNotify(
        target === 'requesterSignature'
          ? 'แนบรูปลายเซ็นผู้ร้องขอแล้ว'
          : 'แนบรูปลายเซ็นผู้อนุมัติแล้ว',
        'success'
      );
    } catch {
      const msg = 'ไม่สามารถแนบรูปลายเซ็นได้ กรุณาลองไฟล์ PNG หรือ JPG';
      setSigError(msg);
      onNotify(msg, 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-[2px] sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-form-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2
              id="purchase-form-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              ดาวน์โหลดแบบฟอร์มร้องขออนุมัติซื้อของใช้สำนักงาน (PDF)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              ขนาด A4 แนวนอน · แสดง {rows.length} รายการ (สั่งเพิ่มรวม {totals.orderSum} · คงเหลือรวม {totals.remainingSum} · รวมหลังสั่ง {totals.totalSum})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: Left settings + Right live preview */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12 lg:overflow-hidden">
          {/* Controls Column */}
          <div className="space-y-4 border-b border-slate-200 bg-slate-50/60 p-5 lg:col-span-4 lg:overflow-y-auto lg:border-b-0 lg:border-r">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                รายการที่จะใส่ในแบบฟอร์ม
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1">
                <button
                  type="button"
                  onClick={() => setOnlyOrdered(true)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    onlyOrdered
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  เฉพาะที่สั่งเพิ่ม ({orderedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyOrdered(false)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    !onlyOrdered
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  แสดงทุกรายการ
                </button>
              </div>
              {onlyOrdered && orderedCount === 0 && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  เดือนนี้ยังไม่มียอด “สั่งเพิ่ม” มากกว่า 0 ระบบจะพิมพ์ตารางว่างให้ หรือสลับเป็น “แสดงทุกรายการ”
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-slate-700">
                <span className="mb-1 block">วัน/เดือน/ปี (ขอซื้อ)</span>
                <DateInputDmy
                  compact
                  ariaLabel="วัน/เดือน/ปี ขอซื้อ"
                  value={requestDateIso}
                  onChange={setRequestDateIso}
                  className="w-full"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                <span className="mb-1 block">คงเหลือ ณ วันที่</span>
                <DateInputDmy
                  compact
                  ariaLabel="คงเหลือ ณ วันที่"
                  value={stockAsOfDateIso}
                  onChange={setStockAsOfDateIso}
                  className="w-full"
                />
              </label>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={settings.useBuddhistYear}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, useBuddhistYear: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
                />
                <span>แสดงปี พ.ศ. 2 หลัก (เช่น 69 แทน 26)</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={settings.showTotalInNote}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, showTotalInNote: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
                />
                <span>แสดงยอดรวมหลังสั่ง (คงเหลือ + สั่งเพิ่ม) ในช่องหมายเหตุ</span>
              </label>
            </div>

            {/* Editable Items, Dates, Quantities Section — placed right below main dates for quick editing */}
            <div className="border-t border-slate-200 pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  แก้ไขรายการ / วันที่ / จำนวน ({editorRows.length} แถว)
                </span>
                <div className="flex items-center gap-2">
                  {(Object.keys(rowOverrides).length > 0 ||
                    customRows.length > 0 ||
                    removedIds.size > 0) && (
                    <button
                      type="button"
                      onClick={handleResetRows}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:underline"
                    >
                      คืนค่าเดิม
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAddCustomRow}
                    className="inline-flex items-center gap-1 rounded-md border border-[#0F4C81]/30 bg-[#EFF5FB] px-2 py-1 text-[11px] font-medium text-[#0F4C81] hover:bg-[#E1EEF9] whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" />
                    <span>เพิ่มรายการ</span>
                  </button>
                </div>
              </div>

              {editorRows.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-3 text-center text-xs text-slate-500">
                  ยังไม่มีรายการในใบขอซื้อ กด “เพิ่มรายการ” หรือสลับเป็น “แสดงทุกรายการ”
                </p>
              ) : (
                <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                  {editorRows.map((row) => {
                    const postOrderTotal = row.remainingQty + row.orderQty;
                    const hiddenByFilter =
                      onlyOrdered && row.orderQty <= 0 && !row.itemId.startsWith('custom-');
                    return (
                      <div
                        key={row.itemId}
                        className={`rounded-lg border p-2.5 text-xs ${
                          hiddenByFilter
                            ? 'border-slate-200 bg-slate-100/70 opacity-75'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={row.name}
                            aria-label={`ชื่อรายการ ${row.name}`}
                            placeholder="ชื่อรายการสินค้า"
                            onChange={(e) =>
                              updateRowOverride(row.itemId, { name: e.target.value })
                            }
                            className="flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-[#0F4C81] focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label={`ลบรายการ ${row.name}`}
                            onClick={() => handleRemoveRow(row.itemId)}
                            className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="mt-2 grid grid-cols-3 gap-1.5">
                          <label className="block text-[10px] text-slate-500">
                            <span className="mb-0.5 block">จำนวนสั่ง</span>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              value={row.orderQty}
                              onChange={(e) =>
                                updateRowOverride(row.itemId, {
                                  orderQty:
                                    e.target.value === ''
                                      ? 0
                                      : Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                })
                              }
                              className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs tabular-nums text-[#0F4C81] focus:border-[#0F4C81] focus:outline-none"
                            />
                          </label>
                          <label className="block text-[10px] text-slate-500">
                            <span className="mb-0.5 block">คงเหลือ</span>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              value={row.remainingQty}
                              onChange={(e) =>
                                updateRowOverride(row.itemId, {
                                  remainingQty:
                                    e.target.value === ''
                                      ? 0
                                      : Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                })
                              }
                              className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                            />
                          </label>
                          <div className="text-[10px] text-slate-500">
                            <span className="mb-0.5 block">รวมหลังสั่ง</span>
                            <div className="flex h-[26px] items-center rounded-md bg-slate-100 px-2 font-mono text-xs font-semibold tabular-nums text-slate-900">
                              {postOrderTotal}
                            </div>
                          </div>
                        </div>

                        <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                          <input
                            type="text"
                            value={row.rowDate ?? ''}
                            aria-label={`วันที่แถว ${row.name}`}
                            placeholder="วันที่ (ไม่บังคับ)"
                            onChange={(e) =>
                              updateRowOverride(row.itemId, { rowDate: e.target.value })
                            }
                            className="col-span-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-[#0F4C81] focus:outline-none"
                          />
                          <input
                            type="text"
                            value={row.unit}
                            aria-label={`หน่วย ${row.name}`}
                            placeholder="หน่วย"
                            onChange={(e) =>
                              updateRowOverride(row.itemId, { unit: e.target.value })
                            }
                            className="col-span-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-[#0F4C81] focus:outline-none"
                          />
                          <input
                            type="text"
                            value={row.note}
                            aria-label={`หมายเหตุ ${row.name}`}
                            placeholder="หมายเหตุเพิ่มเติม"
                            onChange={(e) =>
                              updateRowOverride(row.itemId, { note: e.target.value })
                            }
                            className="col-span-2 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-[#0F4C81] focus:outline-none"
                          />
                        </div>
                        {hiddenByFilter && (
                          <p className="mt-1 text-[10px] text-amber-700">
                            จำนวนสั่งเป็น 0 (จะไม่แสดงในใบขอซื้อเมื่อเลือก “เฉพาะที่สั่งเพิ่ม”)
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3 border-t border-slate-200 pt-3">
              <label className="block text-xs font-medium text-slate-700">
                <span className="mb-1 block">แผนก</span>
                <input
                  type="text"
                  value={settings.department}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, department: e.target.value }))
                  }
                  placeholder="เช่น ออกแบบ"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                />
              </label>

              <label className="block text-xs font-medium text-slate-700">
                <span className="mb-1 block">ผู้ร้องขอ (เว้นว่างเพื่อเซ็นด้วยมือได้)</span>
                <input
                  type="text"
                  value={settings.requester}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, requester: e.target.value }))
                  }
                  placeholder="ชื่อผู้ร้องขอ"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-slate-700">
                  <span className="mb-1 block">ผู้อนุมัติ</span>
                  <input
                    type="text"
                    value={settings.approver}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, approver: e.target.value }))
                    }
                    placeholder="เว้นว่างได้"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  <span className="mb-1 block">วันที่อนุมัติ</span>
                  <DateInputDmy
                    compact
                    allowEmpty
                    ariaLabel="วันที่อนุมัติ"
                    value={approverDateIso}
                    onChange={setApproverDateIso}
                    className="w-full"
                  />
                </label>
              </div>
            </div>

            {/* Signature Image Uploads */}
            <div className="space-y-3 border-t border-slate-200 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">รูปลายเซ็น (PNG / JPG)</span>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={settings.signatureCleanBg}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        signatureCleanBg: e.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
                  />
                  <span>ลบพื้นหลังขาว</span>
                </label>
              </div>
              <p className="text-[11px] leading-snug text-slate-500">
                แนบรูปลายเซ็นที่นี่ก่อนกดดาวน์โหลด PDF จะแสดงในไฟล์ทันทีทุกเครื่อง (การกดแนบรูปในตัวไฟล์ PDF ใช้ได้เฉพาะ Acrobat / Foxit บนคอมพิวเตอร์)
              </p>
              {sigError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                  {sigError}
                </p>
              )}

              {/* Requester Signature */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-600">
                  ลายเซ็นผู้ร้องขอ
                </span>
                {settings.requesterSignature ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                    <img
                      src={settings.requesterSignature}
                      alt="ลายเซ็นผู้ร้องขอ"
                      className="h-9 max-w-[160px] object-contain"
                    />
                    <div className="flex items-center gap-1">
                      <label className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium text-[#0F4C81] hover:bg-[#EFF5FB]">
                        <span>เปลี่ยน</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleSignatureUpload('requesterSignature', e)}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        aria-label="ลบลายเซ็นผู้ร้องขอ"
                        onClick={() =>
                          setSettings((prev) => ({ ...prev, requesterSignature: null }))
                        }
                        className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-[#0F4C81] hover:text-[#0F4C81]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>แนบรูปลายเซ็นผู้ร้องขอ</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleSignatureUpload('requesterSignature', e)}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>

              {/* Approver Signature */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-600">
                  ลายเซ็นผู้อนุมัติ
                </span>
                {settings.approverSignature ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                    <img
                      src={settings.approverSignature}
                      alt="ลายเซ็นผู้อนุมัติ"
                      className="h-9 max-w-[160px] object-contain"
                    />
                    <div className="flex items-center gap-1">
                      <label className="cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium text-[#0F4C81] hover:bg-[#EFF5FB]">
                        <span>เปลี่ยน</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleSignatureUpload('approverSignature', e)}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        aria-label="ลบลายเซ็นผู้อนุมัติ"
                        onClick={() =>
                          setSettings((prev) => ({ ...prev, approverSignature: null }))
                        }
                        className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-[#0F4C81] hover:text-[#0F4C81]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>แนบรูปลายเซ็นผู้อนุมัติ</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleSignatureUpload('approverSignature', e)}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
            </div>
          </div>

          {/* Live PDF Sheet Preview */}
          <div className="flex flex-col items-center justify-start gap-4 bg-slate-200/70 p-4 lg:col-span-8 lg:overflow-y-auto lg:p-6">
            {isRendering && previewUrls.length === 0 ? (
              <div className="flex h-64 items-center justify-center gap-2 text-sm text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>กำลังสร้างตัวอย่างแบบฟอร์ม...</span>
              </div>
            ) : (
              previewUrls.map((url, idx) => (
                <div
                  key={idx}
                  className="w-full overflow-hidden rounded-md border border-slate-300 bg-white shadow-md"
                >
                  <img
                    src={url}
                    alt={`ตัวอย่างแบบฟอร์มหน้า ${idx + 1}`}
                    className="block h-auto w-full"
                  />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3.5">
          <p className="text-xs text-slate-500">
            ไฟล์ PDF พิมพ์แก้ไขได้ทุกช่อง (รายการ จำนวน หน่วย คงเหลือ หมายเหตุ แผนก) พร้อมช่องเลือกวันที่และแนบรูปลายเซ็นใน Acrobat / Foxit
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              ปิด
            </button>
            <button
              type="button"
              disabled={isDownloading !== null}
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {isDownloading === 'png' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImageIcon className="h-4 w-4 text-slate-500" />
              )}
              <span>โหลด PNG</span>
            </button>
            <button
              type="button"
              disabled={isDownloading !== null}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] disabled:opacity-50 whitespace-nowrap"
            >
              {isDownloading === 'pdf' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>ดาวน์โหลด PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
