import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, FileText, PlusCircle } from 'lucide-react';
import {
  formatThaiDate,
  formatThaiMonth,
  getNextMonthKey,
  getSnapshotTotals,
  getSortedMonthKeys,
  getStockStatus,
  sortCatalogItems,
} from '../data/initialData';
import { CatalogItem, MonthlySnapshot } from '../types/stock';
import { PurchaseFormModal } from './PurchaseFormModal';
import { StatusLabel } from './StatusLabel';

interface OverviewViewProps {
  catalog: CatalogItem[];
  snapshots: Record<string, MonthlySnapshot>;
  onOpenEntryMonth: (monthKey: string) => void;
  onOpenHistoryMonth: (monthKey: string) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

type ChartMode = 'monthly' | 'category';

export const OverviewView: React.FC<OverviewViewProps> = ({
  catalog,
  snapshots,
  onOpenEntryMonth,
  onOpenHistoryMonth,
  onNotify,
}) => {
  const sortedMonthKeys = useMemo(() => getSortedMonthKeys(snapshots), [snapshots]);
  const latestMonthKey = sortedMonthKeys[sortedMonthKeys.length - 1];
  const previousMonthKey =
    sortedMonthKeys.length >= 2 ? sortedMonthKeys[sortedMonthKeys.length - 2] : undefined;

  const latestSnapshot = latestMonthKey ? snapshots[latestMonthKey] : undefined;
  const previousSnapshot = previousMonthKey ? snapshots[previousMonthKey] : undefined;

  const [chartMode, setChartMode] = useState<ChartMode>(
    sortedMonthKeys.length >= 2 ? 'monthly' : 'category'
  );
  const [filterScope, setFilterScope] = useState<string>('all');
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);

  const activeCatalog = useMemo(
    () => sortCatalogItems(catalog).filter((item) => item.active),
    [catalog]
  );

  const categories = useMemo(
    () => Array.from(new Set(activeCatalog.map((item) => item.category))),
    [activeCatalog]
  );

  const latestTotals = useMemo(
    () => getSnapshotTotals(latestSnapshot, catalog),
    [latestSnapshot, catalog]
  );
  const prevTotals = useMemo(
    () => getSnapshotTotals(previousSnapshot, catalog),
    [previousSnapshot, catalog]
  );

  const filteredItems = useMemo(() => {
    if (filterScope === 'all') return activeCatalog;
    if (filterScope.startsWith('cat:')) {
      const cat = filterScope.slice(4);
      return activeCatalog.filter((item) => item.category === cat);
    }
    if (filterScope.startsWith('item:')) {
      const id = filterScope.slice(5);
      return activeCatalog.filter((item) => item.id === id);
    }
    return activeCatalog;
  }, [activeCatalog, filterScope]);

  const monthlyChartData = useMemo(() => {
    return sortedMonthKeys.map((monthKey) => {
      const snap = snapshots[monthKey];
      let remaining = 0;
      let orderMore = 0;
      for (const item of filteredItems) {
        const row = snap.rows[item.id];
        remaining += row ? Math.max(0, Number(row.remaining) || 0) : 0;
        orderMore += row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      }
      return {
        monthKey,
        label: formatThaiMonth(monthKey, 'short'),
        คงเหลือ: remaining,
        สั่งเพิ่ม: orderMore,
        รวม: remaining + orderMore,
      };
    });
  }, [sortedMonthKeys, snapshots, filteredItems]);

  const categoryChartData = useMemo(() => {
    if (!latestSnapshot) return [];
    const grouped = new Map<string, { คงเหลือ: number; สั่งเพิ่ม: number }>();
    for (const item of activeCatalog) {
      const row = latestSnapshot.rows[item.id];
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      const cur = grouped.get(item.category) ?? { คงเหลือ: 0, สั่งเพิ่ม: 0 };
      grouped.set(item.category, {
        คงเหลือ: cur.คงเหลือ + rem,
        สั่งเพิ่ม: cur.สั่งเพิ่ม + ord,
      });
    }
    return Array.from(grouped.entries()).map(([category, vals]) => ({
      label: category.replace('กระดาษ', '').replace(' นิ้ว', '"').trim(),
      fullCategory: category,
      คงเหลือ: vals.คงเหลือ,
      สั่งเพิ่ม: vals.สั่งเพิ่ม,
      รวม: vals.คงเหลือ + vals.สั่งเพิ่ม,
    }));
  }, [activeCatalog, latestSnapshot]);

  const alertItems = useMemo(() => {
    if (!latestSnapshot) return [];
    return activeCatalog
      .map((item) => {
        const row = latestSnapshot.rows[item.id];
        const remaining = row ? Math.max(0, Number(row.remaining) || 0) : 0;
        const orderMore = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
        const status = getStockStatus(remaining, item.lowStockThreshold);
        return { item, remaining, orderMore, total: remaining + orderMore, status };
      })
      .filter((entry) => entry.status === 'out' || entry.status === 'low')
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'out' ? -1 : 1;
        return a.remaining - b.remaining;
      });
  }, [activeCatalog, latestSnapshot]);

  const renderDelta = (current: number, prev: number) => {
    if (!previousSnapshot) return null;
    const diff = current - prev;
    if (diff === 0) return <span className="text-xs text-slate-500">เท่าเดือนก่อน</span>;
    return (
      <span
        className={`font-mono text-xs tabular-nums ${
          diff > 0 ? 'text-emerald-700' : 'text-amber-700'
        }`}
      >
        {diff > 0 ? `+${diff}` : diff} จากเดือนก่อน
      </span>
    );
  };

  if (!latestSnapshot) {
    const suggestedMonth = new Date().toISOString().slice(0, 7);
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
        <h2 className="text-lg font-semibold text-slate-900">ยังไม่มีข้อมูลสต๊อกกระดาษ</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          เริ่มต้นบันทึกสต๊อกกระดาษเดือนแรกของคุณ เพื่อดูยอดคงเหลือ แจ้งเตือนของใกล้หมด และเปรียบเทียบแนวโน้มรายเดือน
        </p>
        <button
          type="button"
          onClick={() => onOpenEntryMonth(suggestedMonth)}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] whitespace-nowrap"
        >
          <PlusCircle className="h-4 w-4" />
          <span>บันทึกสต๊อกเดือนแรก</span>
        </button>
      </div>
    );
  }

  const nextSuggestedMonth = getNextMonthKey(latestMonthKey);

  return (
    <div className="space-y-6">
      {/* Context line & quick action */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            สรุปสต๊อกกระดาษ R&amp;D
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            เดือนล่าสุด {formatThaiMonth(latestMonthKey, 'full')}
            <span className="mx-2 text-slate-300" aria-hidden="true">
              ·
            </span>
            ข้อมูล ณ วันที่ {formatThaiDate(latestSnapshot.asOfDate)}
            <span className="mx-2 text-slate-300" aria-hidden="true">
              ·
            </span>
            บันทึกแล้ว {sortedMonthKeys.length} เดือน
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsFormModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81]/30 bg-[#EFF5FB] px-3.5 py-2 text-sm font-medium text-[#0F4C81] transition-colors hover:bg-[#E1EEF9] whitespace-nowrap shrink-0"
          >
            <FileText className="h-4 w-4" />
            <span>ใบขอซื้อ PDF</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenEntryMonth(latestMonthKey)}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            แก้ไขเดือนล่าสุด
          </button>
          <button
            type="button"
            onClick={() => onOpenEntryMonth(nextSuggestedMonth)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] whitespace-nowrap shrink-0"
          >
            <PlusCircle className="h-4 w-4" />
            <span>บันทึก {formatThaiMonth(nextSuggestedMonth, 'short')}</span>
          </button>
        </div>
      </div>

      {/* 4-Column Full-Width KPI Strip */}
      <section
        aria-label="ตัวเลขสรุปสต๊อกเดือนล่าสุด"
        className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white md:grid-cols-4 md:divide-x md:divide-y-0"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">คงเหลือรวม</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900">
              {latestTotals.remaining}
            </span>
            <span className="text-xs text-slate-500">หน่วยรวม</span>
          </div>
          <div className="mt-1.5">{renderDelta(latestTotals.remaining, prevTotals.remaining)}</div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">สั่งเพิ่มรวม</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-semibold tabular-nums text-[#0F4C81]">
              {latestTotals.orderMore}
            </span>
            <span className="text-xs text-slate-500">หน่วยรวม</span>
          </div>
          <div className="mt-1.5">{renderDelta(latestTotals.orderMore, prevTotals.orderMore)}</div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">รวมทั้งสิ้น (คงเหลือ + สั่งเพิ่ม)</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900">
              {latestTotals.total}
            </span>
            <span className="text-xs text-slate-500">{latestTotals.itemCount} รายการ</span>
          </div>
          <div className="mt-1.5">{renderDelta(latestTotals.total, prevTotals.total)}</div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">ต้องติดตาม / ใกล้หมด</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`font-mono text-3xl font-semibold tabular-nums ${
                latestTotals.outCount > 0
                  ? 'text-red-600'
                  : latestTotals.lowCount > 0
                  ? 'text-amber-600'
                  : 'text-emerald-600'
              }`}
            >
              {latestTotals.outCount + latestTotals.lowCount}
            </span>
            <span className="text-xs text-slate-500">รายการ</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-600">
            หมด {latestTotals.outCount}
            <span className="mx-1.5 text-slate-300" aria-hidden="true">
              ·
            </span>
            สต๊อกต่ำ {latestTotals.lowCount}
          </p>
        </div>
      </section>

      {/* Main 2-column grid: Chart + Alerts */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Chart Panel */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {chartMode === 'monthly'
                  ? 'กราฟเปรียบเทียบสต๊อกรายเดือน'
                  : `สัดส่วนสต๊อกแยกตามหมวด (${formatThaiMonth(latestMonthKey, 'short')})`}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {chartMode === 'monthly'
                  ? sortedMonthKeys.length < 2
                    ? 'บันทึกเดือนถัดไปเพิ่มเพื่อเห็นแนวโน้มการเปลี่ยนแปลงเทียบกันรายเดือน'
                    : `เปรียบเทียบคงเหลือและสั่งเพิ่มทั้งหมด ${sortedMonthKeys.length} เดือน`
                  : 'แสดงยอดคงเหลือและสั่งเพิ่มแยกตามแต่ละหมวดหมู่ในเดือนล่าสุด'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex items-center rounded-lg bg-slate-100 p-1"
                role="tablist"
                aria-label="เลือกรูปแบบกราฟ"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartMode === 'monthly'}
                  onClick={() => setChartMode('monthly')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    chartMode === 'monthly'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  รายเดือน
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartMode === 'category'}
                  onClick={() => setChartMode('category')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    chartMode === 'category'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  แยกหมวด
                </button>
              </div>

              {chartMode === 'monthly' && (
                <select
                  aria-label="กรองหมวดหมู่หรือรายการ"
                  value={filterScope}
                  onChange={(e) => setFilterScope(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                >
                  <option value="all">ทุกหมวดหมู่ ({activeCatalog.length} รายการ)</option>
                  <optgroup label="แยกตามหมวดหมู่">
                    {categories.map((cat) => (
                      <option key={cat} value={`cat:${cat}`}>
                        {cat}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="เจาะจงรายสินค้า">
                    {activeCatalog.map((item) => (
                      <option key={item.id} value={`item:${item.id}`}>
                        {item.skuCode} ({item.category})
                      </option>
                    ))}
                  </optgroup>
                </select>
              )}
            </div>
          </div>

          <div className="mt-4 h-[300px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'monthly' ? (
                <BarChart
                  data={monthlyChartData}
                  margin={{ top: 12, right: 16, left: -12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      borderColor: '#E2E8F0',
                      fontSize: 12,
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                  <Bar
                    dataKey="คงเหลือ"
                    fill="#0F4C81"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={44}
                  />
                  <Bar
                    dataKey="สั่งเพิ่ม"
                    fill="#D97706"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={44}
                  />
                  <Bar
                    dataKey="รวม"
                    fill="#94A3B8"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={44}
                  />
                </BarChart>
              ) : (
                <BarChart
                  data={categoryChartData}
                  margin={{ top: 12, right: 16, left: -12, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#475569', fontSize: 11 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                    interval={0}
                    angle={-15}
                    textAnchor="end"
                    height={52}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    labelFormatter={(_, payload) =>
                      (payload?.[0]?.payload as { fullCategory?: string } | undefined)
                        ?.fullCategory ?? ''
                    }
                    contentStyle={{
                      borderRadius: 8,
                      borderColor: '#E2E8F0',
                      fontSize: 12,
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 4 }} />
                  <Bar
                    dataKey="คงเหลือ"
                    stackId="a"
                    fill="#0F4C81"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={46}
                  />
                  <Bar
                    dataKey="สั่งเพิ่ม"
                    stackId="a"
                    fill="#D97706"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={46}
                  />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </section>

        {/* Low Stock Alert Panel */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">รายการสต๊อกต่ำ / หมด</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                อ้างอิงเดือน {formatThaiMonth(latestMonthKey, 'short')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenEntryMonth(latestMonthKey)}
              className="text-xs font-medium text-[#0F4C81] transition-colors hover:text-[#0C3D68] whitespace-nowrap shrink-0"
            >
              ปรับยอด
            </button>
          </div>

          {alertItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-5 py-10 text-center">
              <p className="text-sm font-medium text-emerald-700">สต๊อกทุกรายการอยู่ในเกณฑ์ปกติ</p>
              <p className="mt-1 text-xs text-slate-500">ไม่มีรายการที่ต่ำกว่าเกณฑ์แจ้งเตือนในเดือนนี้</p>
            </div>
          ) : (
            <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto max-h-[340px]">
              {alertItems.map(({ item, remaining, orderMore, status }) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-mono text-xs font-semibold text-slate-900">
                        {item.skuCode}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {item.category}
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      เกณฑ์ ≤ {item.lowStockThreshold}
                    </p>
                    <div className="mt-1">
                      <StatusLabel status={status} />
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <div className="text-sm font-semibold text-slate-900">
                      {remaining} <span className="font-sans text-[11px] font-normal text-slate-500">{item.unit}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      สั่งเพิ่ม {orderMore}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recorded Months Quick Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">ประวัติการบันทึกล่าสุด</h2>
          <button
            type="button"
            onClick={() => onOpenHistoryMonth(latestMonthKey)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] transition-colors hover:text-[#0C3D68] whitespace-nowrap"
          >
            <span>ดูประวัติทั้งหมด</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                <th className="px-5 py-2.5">เดือน</th>
                <th className="px-4 py-2.5">ข้อมูล ณ วันที่</th>
                <th className="px-4 py-2.5 text-right">คงเหลือรวม</th>
                <th className="px-4 py-2.5 text-right">สั่งเพิ่มรวม</th>
                <th className="px-4 py-2.5 text-right">รวมทั้งสิ้น</th>
                <th className="px-4 py-2.5 text-right">สต๊อกต่ำ/หมด</th>
                <th className="px-5 py-2.5 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...sortedMonthKeys].reverse().slice(0, 6).map((monthKey) => {
                const snap = snapshots[monthKey];
                const totals = getSnapshotTotals(snap, catalog, {
                  includeInactiveWithData: true,
                });
                const lowTotal = totals.outCount + totals.lowCount;
                return (
                  <tr
                    key={monthKey}
                    className="h-11 transition-colors hover:bg-slate-50"
                  >
                    <td className="px-5 py-2 font-medium text-slate-900">
                      {formatThaiMonth(monthKey, 'full')}{' '}
                      <span className="font-mono text-xs font-normal text-slate-400">
                        ({monthKey})
                      </span>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs tabular-nums text-slate-600">
                      {formatThaiDate(snap.asOfDate)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-900">
                      {totals.remaining}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-[#0F4C81]">
                      {totals.orderMore}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {totals.total}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      <span className={lowTotal > 0 ? 'text-amber-700 font-medium' : 'text-slate-500'}>
                        {lowTotal}
                      </span>
                    </td>
                    <td className="px-5 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenHistoryMonth(monthKey)}
                        className="text-xs font-medium text-[#0F4C81] hover:text-[#0C3D68] whitespace-nowrap"
                      >
                        เปิดดู
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <PurchaseFormModal
        open={isFormModalOpen}
        onClose={() => setIsFormModalOpen(false)}
        monthKey={latestMonthKey}
        asOfDate={latestSnapshot.asOfDate}
        catalog={catalog}
        rowMap={latestSnapshot.rows}
        onNotify={onNotify}
      />
    </div>
  );
};
