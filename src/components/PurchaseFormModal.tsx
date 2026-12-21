import React, { useEffect, useMemo, useState } from 'react';
import { Download, Image as ImageIcon, Loader2, X } from 'lucide-react';
import { CatalogItem, MonthlyEntryRow } from '../types/stock';
import {
  buildPurchaseFormRows,
  downloadPurchaseFormPdf,
  downloadPurchaseFormPng,
  loadPurchaseFormSettings,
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
  const [requestDateIso, setRequestDateIso] = useState<string>(asOfDate);
  const [stockAsOfDateIso, setStockAsOfDateIso] = useState<string>(asOfDate);
  const [approverDateIso, setApproverDateIso] = useState<string>('');
  const [onlyOrdered, setOnlyOrdered] = useState<boolean>(true);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<'pdf' | 'png' | null>(null);
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>({});

  // Sync dates when opening modal for a specific month
  useEffect(() => {
    if (!open) return;
    setRequestDateIso(asOfDate);
    setStockAsOfDateIso(asOfDate);
    setApproverDateIso('');
    setNameOverrides({});
  }, [open, asOfDate, monthKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const rows: PurchaseFormRow[] = useMemo(() => {
    const base = buildPurchaseFormRows(catalog, rowMap, onlyOrdered);
    return base.map((row) => ({
      ...row,
      name: nameOverrides[row.itemId] ?? row.name,
    }));
  }, [catalog, rowMap, onlyOrdered, nameOverrides]);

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
    } catch {
      onNotify('ไม่สามารถสร้างไฟล์ PDF ได้ กรุณาลองอีกครั้ง', 'error');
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

  const orderedCount = buildPurchaseFormRows(catalog, rowMap, true).length;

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
            <p className="mt-0.5 text-xs text-slate-500">
              ขนาด A4 แนวนอน · แสดง {rows.length} รายการ (รายการที่มีสั่งเพิ่ม {orderedCount} รายการ)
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
                <input
                  type="date"
                  value={requestDateIso}
                  onChange={(e) => setRequestDateIso(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                <span className="mb-1 block">คงเหลือ ณ วันที่</span>
                <input
                  type="date"
                  value={stockAsOfDateIso}
                  onChange={(e) => setStockAsOfDateIso(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                />
              </label>
            </div>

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
                  <input
                    type="date"
                    value={approverDateIso}
                    onChange={(e) => setApproverDateIso(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {rows.length > 0 && (
              <div className="border-t border-slate-200 pt-3">
                <details className="group">
                  <summary className="cursor-pointer select-none text-xs font-semibold text-slate-700 hover:text-[#0F4C81]">
                    ปรับชื่อรายการในใบขอซื้อ ({rows.length} แถว)
                  </summary>
                  <div className="mt-2.5 max-h-44 space-y-2 overflow-y-auto pr-1">
                    {rows.map((row) => (
                      <input
                        key={row.itemId}
                        type="text"
                        value={row.name}
                        aria-label={`ชื่อรายการ ${row.name}`}
                        onChange={(e) =>
                          setNameOverrides((prev) => ({
                            ...prev,
                            [row.itemId]: e.target.value,
                          }))
                        }
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-[#0F4C81] focus:outline-none"
                      />
                    ))}
                  </div>
                </details>
              </div>
            )}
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
            ตัวอย่างด้านขวาคือภาพจริงที่จะถูกบันทึกลงไฟล์ PDF ขนาด A4 แนวนอน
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
