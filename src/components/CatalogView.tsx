import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Download,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  generateItemId,
  groupCatalogByCategory,
  sortCatalogItems,
} from '../data/initialData';
import {
  AppDataState,
  CatalogItem,
  ConfirmModalConfig,
  MonthlySnapshot,
} from '../types/stock';
import { downloadJsonBackup, parseJsonBackup } from '../utils/storage';

interface CatalogViewProps {
  catalog: CatalogItem[];
  snapshots: Record<string, MonthlySnapshot>;
  onUpsertCatalogItem: (item: CatalogItem) => void;
  onToggleArchiveItem: (itemId: string) => void;
  onDeleteCatalogItem: (itemId: string) => void;
  onRestoreBackup: (data: AppDataState) => void;
  onResetToBaseline: () => void;
  onRequestConfirm: (config: ConfirmModalConfig) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

interface FormState {
  id: string | null;
  category: string;
  skuCode: string;
  description: string;
  unit: string;
  lowStockThreshold: number;
  sortOrder: number;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  catalog,
  snapshots,
  onUpsertCatalogItem,
  onToggleArchiveItem,
  onDeleteCatalogItem,
  onRestoreBackup,
  onResetToBaseline,
  onRequestConfirm,
  onNotify,
}) => {
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<FormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const existingCategories = useMemo(
    () => Array.from(new Set(sortCatalogItems(catalog).map((item) => item.category))),
    [catalog]
  );

  const groupedItems = useMemo(() => {
    const visible = catalog.filter((item) => showArchived || item.active);
    return groupCatalogByCategory(visible);
  }, [catalog, showArchived]);

  const countMonthsUsed = (itemId: string) => {
    return Object.values(snapshots).filter((snap) => Boolean(snap.rows[itemId])).length;
  };

  const openCreateForm = () => {
    const maxOrder = catalog.reduce((max, item) => Math.max(max, item.sortOrder), 0);
    setFormError(null);
    setEditing({
      id: null,
      category: existingCategories[0] ?? 'กระดาษอาร์ตมัน A4',
      skuCode: '',
      description: '',
      unit: 'แพ็ค',
      lowStockThreshold: 2,
      sortOrder: maxOrder + 1,
    });
  };

  const openEditForm = (item: CatalogItem) => {
    setFormError(null);
    setEditing({
      id: item.id,
      category: item.category,
      skuCode: item.skuCode,
      description: item.description,
      unit: item.unit,
      lowStockThreshold: item.lowStockThreshold,
      sortOrder: item.sortOrder,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const category = editing.category.trim();
    const skuCode = editing.skuCode.trim();
    const description = editing.description.trim() || `${category} ${skuCode}`;
    const unit = editing.unit.trim() || 'แพ็ค';

    if (!category) {
      setFormError('กรุณาระบุหมวดหมู่');
      return;
    }
    if (!skuCode) {
      setFormError('กรุณาระบุรหัสสินค้าภายใน');
      return;
    }

    const duplicate = catalog.find(
      (item) =>
        item.id !== editing.id &&
        item.category.toLowerCase() === category.toLowerCase() &&
        item.skuCode.toLowerCase() === skuCode.toLowerCase()
    );
    if (duplicate) {
      setFormError('มีรหัสสินค้านี้ในหมวดหมู่เดียวกันอยู่แล้ว');
      return;
    }

    const existingIds = new Set(catalog.map((c) => c.id));
    const existingItem = editing.id
      ? catalog.find((c) => c.id === editing.id)
      : undefined;

    const payload: CatalogItem = {
      id: editing.id ?? generateItemId(category, skuCode, existingIds),
      category,
      skuCode,
      description,
      unit,
      lowStockThreshold: Math.max(0, Math.floor(Number(editing.lowStockThreshold) || 0)),
      sortOrder: Math.max(1, Math.floor(Number(editing.sortOrder) || 1)),
      active: existingItem ? existingItem.active : true,
    };

    onUpsertCatalogItem(payload);
    setEditing(null);
    setFormError(null);
  };

  const handleArchiveClick = (item: CatalogItem) => {
    onRequestConfirm({
      open: true,
      title: item.active ? `ปิดใช้งาน "${item.skuCode}"?` : `เปิดใช้งาน "${item.skuCode}" อีกครั้ง?`,
      description: item.active
        ? `รายการในหมวด ${item.category} จะถูกซ่อนจากหน้ากรอกเดือนใหม่ แต่ประวัติเดือนเก่ายังคงแสดงครบถ้วน`
        : `รายการในหมวด ${item.category} จะกลับมาแสดงในหน้ากรอกสต๊อกอีกครั้ง`,
      confirmLabel: item.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน',
      onConfirm: () => onToggleArchiveItem(item.id),
    });
  };

  const handleDeleteClick = (item: CatalogItem) => {
    const usedMonths = countMonthsUsed(item.id);
    onRequestConfirm({
      open: true,
      title: `ลบรายการ "${item.skuCode}" ถาวร?`,
      description:
        usedMonths > 0
          ? `รายการนี้มีข้อมูลบันทึกอยู่ใน ${usedMonths} เดือน หากต้องการเก็บประวัติเก่าแนะนำให้ใช้ "ปิดใช้งาน" แทน`
          : `ลบรายการในหมวด ${item.category} ออกจากระบบถาวร`,
      confirmLabel: 'ลบถาวร',
      tone: 'danger',
      onConfirm: () => onDeleteCatalogItem(item.id),
    });
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parseJsonBackup(text);
    if (!parsed) {
      onNotify('ไฟล์สำรอง JSON ไม่ถูกต้อง กรุณาตรวจสอบไฟล์อีกครั้ง', 'error');
      return;
    }
    const monthCount = Object.keys(parsed.snapshots).length;
    onRequestConfirm({
      open: true,
      title: `กู้คืนข้อมูลจากไฟล์ ${file.name}?`,
      description: 'ข้อมูลปัจจุบันในเบราว์เซอร์ทั้งหมดจะถูกแทนที่ด้วยข้อมูลจากไฟล์สำรองนี้',
      details: [
        `รายการกระดาษ: ${parsed.catalog.length} รายการ`,
        `ประวัติรายเดือน: ${monthCount} เดือน`,
      ],
      confirmLabel: 'ยืนยันกู้คืน',
      tone: 'danger',
      onConfirm: () => onRestoreBackup(parsed),
    });
  };

  const activeCount = catalog.filter((i) => i.active).length;
  const archivedCount = catalog.length - activeCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            จัดการรายการกระดาษ
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            ใช้งานอยู่ {activeCount} รายการ
            <span className="mx-2 text-slate-300" aria-hidden="true">
              ·
            </span>
            {existingCategories.length} หมวดหมู่
            {archivedCount > 0 && (
              <>
                <span className="mx-2 text-slate-300" aria-hidden="true">
                  ·
                </span>
                ปิดใช้งาน {archivedCount} รายการ
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {showArchived ? 'ซ่อนรายการที่ปิดใช้งาน' : `แสดงที่ปิดใช้งาน (${archivedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>เพิ่มรายการใหม่</span>
          </button>
        </div>
      </div>

      {/* Catalog Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="w-16 px-4 py-3 text-right">ลำดับ</th>
              <th className="px-4 py-3">รหัสสินค้าภายใน / รายละเอียด</th>
              <th className="w-24 px-3 py-3">หน่วย</th>
              <th className="w-28 px-3 py-3 text-right">เกณฑ์เตือน</th>
              <th className="w-28 px-3 py-3 text-right">บันทึกแล้ว</th>
              <th className="w-36 px-4 py-3 text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            {groupedItems.map((group) => (
              <React.Fragment key={group.category}>
                <tr className="border-y border-slate-200 bg-slate-50/90">
                  <td colSpan={6} className="px-4 py-2 text-xs font-semibold text-slate-800">
                    {group.category}
                  </td>
                </tr>
                {group.items.map((item) => {
                  const usedMonths = countMonthsUsed(item.id);
                  return (
                    <tr
                      key={item.id}
                      className={`h-11 border-b border-slate-100 transition-colors hover:bg-slate-50/70 ${
                        !item.active ? 'opacity-60' : ''
                      }`}
                    >
                      <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-slate-500">
                        {item.sortOrder}
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {item.skuCode}
                          </span>
                          {!item.active && (
                            <span className="text-[11px] font-medium text-slate-500">
                              (ปิดใช้งาน)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">{item.description}</div>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-700">{item.unit}</td>
                      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-700">
                        ≤ {item.lowStockThreshold}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-600">
                        {usedMonths} เดือน
                      </td>
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(item)}
                            title="แก้ไขรายการ"
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveClick(item)}
                            title={item.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(item)}
                            title="ลบรายการ"
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Data Backup & Reset */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">สำรองและจัดการข้อมูลในเครื่อง</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              ข้อมูลทั้งหมดบันทึกไว้ในเบราว์เซอร์เครื่องนี้ แนะนำให้สำรองไฟล์ JSON เก็บไว้เป็นระยะหรือย้ายเครื่อง
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={backupInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleRestoreFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => {
                downloadJsonBackup({ version: 1, catalog, snapshots });
                onNotify('ดาวน์โหลดไฟล์สำรองข้อมูล JSON แล้ว', 'success');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>สำรองข้อมูล (JSON)</span>
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>กู้คืนข้อมูล</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onRequestConfirm({
                  open: true,
                  title: 'รีเซ็ตเป็นข้อมูลตั้งต้น (ม.ค. 2569)?',
                  description:
                    'ระบบจะลบรายการและประวัติเดือนอื่นทั้งหมด แล้วคืนค่าเป็นข้อมูลตั้งต้น 11 รายการจากไฟล์ สต๊อกกระดาษ R&D (2026-01-20)',
                  confirmLabel: 'รีเซ็ตข้อมูล',
                  tone: 'danger',
                  onConfirm: onResetToBaseline,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>รีเซ็ตค่าเริ่มต้น</span>
            </button>
          </div>
        </div>
      </section>

      {/* Create / Edit Item Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editing.id ? 'แก้ไขรายการกระดาษ' : 'เพิ่มรายการกระดาษใหม่'}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="ปิดหน้าต่าง"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {formError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {formError}
                </p>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  หมวดหมู่ (เลือกที่มีอยู่หรือพิมพ์สร้างหมวดใหม่)
                </label>
                <input
                  type="text"
                  list="catalog-categories"
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                  placeholder="เช่น กระดาษอาร์ตมัน A4"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                />
                <datalist id="catalog-categories">
                  {existingCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    รหัสสินค้าภายใน
                  </label>
                  <input
                    type="text"
                    value={editing.skuCode}
                    onChange={(e) => setEditing({ ...editing, skuCode: e.target.value })}
                    placeholder="เช่น ARTCARD-A3-260G"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">หน่วยนับ</label>
                  <input
                    type="text"
                    value={editing.unit}
                    onChange={(e) => setEditing({ ...editing, unit: e.target.value })}
                    placeholder="เช่น แพ็ค, รีม"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  ชื่อ / รายละเอียดเพิ่มเติม
                </label>
                <input
                  type="text"
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  placeholder="เช่น กระดาษอาร์ตการ์ด A3 260 แกรม"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    เกณฑ์แจ้งเตือนสต๊อกต่ำ (≤)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={editing.lowStockThreshold}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        lowStockThreshold: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    ลำดับแสดงผล
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={editing.sortOrder}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        sortOrder: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white hover:bg-[#0C3D68]"
              >
                {editing.id ? 'บันทึกการแก้ไข' : 'เพิ่มรายการ'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
