/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  ClipboardEdit,
  FileSpreadsheet,
  History,
  Layers,
  Menu,
  PackagePlus,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CatalogView } from './components/CatalogView';
import { EntryView } from './components/EntryView';
import { GoogleSheetsView } from './components/GoogleSheetsView';
import { HistoryView } from './components/HistoryView';
import { OfflineBanner } from './components/OfflineBanner';
import { OverviewView } from './components/OverviewView';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  createInitialAppData,
  formatThaiDate,
  getSortedMonthKeys,
  getTodayIsoDate,
} from './data/initialData';
import {
  AppDataState,
  CatalogItem,
  ConfirmModalConfig,
  MonthlySnapshot,
  ToastMessage,
  ViewKey,
} from './types/stock';
import {
  clearAccessToken,
  formatGoogleAuthError,
  googleSignIn,
  googleSignInRedirect,
  initAuth,
  logoutGoogle,
} from './utils/googleAuth';
import {
  loadSheetsConfig,
  SavedSheetsConfig,
  saveSheetsConfig,
} from './utils/googleSheets';
import { loadAppData, saveAppData } from './utils/storage';

const NAV_ITEMS: Array<{ key: ViewKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'ภาพรวมและกราฟ', icon: BarChart3 },
  { key: 'entry', label: 'กรอกสต๊อกตามวันที่', icon: ClipboardEdit },
  { key: 'history', label: 'ประวัติย้อนหลัง', icon: History },
  { key: 'catalog', label: 'จัดการรายการกระดาษ', icon: Layers },
  { key: 'sheets', label: 'Google Sheets', icon: FileSpreadsheet },
];

export default function App() {
  const [data, setData] = useState<AppDataState>(() => loadAppData());
  const [activeView, setActiveView] = useState<ViewKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState<ConfirmModalConfig | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const sortedMonthKeys = useMemo(() => getSortedMonthKeys(data.snapshots), [data.snapshots]);
  const latestMonthKey = sortedMonthKeys[sortedMonthKeys.length - 1] ?? getTodayIsoDate();

  const [entryMonthKey, setEntryMonthKey] = useState<string>(() => getTodayIsoDate());
  const [historyMonthKey, setHistoryMonthKey] = useState<string>(() => latestMonthKey);

  // Google Workspace Auth state (access token cached strictly in memory)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [sheetsConfig, setSheetsConfig] = useState<SavedSheetsConfig | null>(() =>
    loadSheetsConfig()
  );

  // Persist every data mutation to localStorage
  useEffect(() => {
    saveAppData(data);
  }, [data]);

  const handleUpdateSheetsConfig = useCallback((config: SavedSheetsConfig | null) => {
    setSheetsConfig(config);
    saveSheetsConfig(config);
  }, []);

  const notify = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token, fromRedirect) => {
        setAuthUser(signedInUser);
        setAccessToken(token);
        setAuthNotice(null);
        setIsCheckingAuth(false);
        if (fromRedirect) {
          setActiveView('sheets');
          notify(
            `เข้าสู่ระบบด้วย ${signedInUser.email || signedInUser.displayName} แล้ว`,
            'success'
          );
        }
      },
      () => {
        setAuthUser(null);
        setAccessToken(null);
        setIsCheckingAuth(false);
      },
      (err) => {
        const msg = formatGoogleAuthError(err);
        setAuthNotice(msg);
        setActiveView('sheets');
        setIsCheckingAuth(false);
        notify(msg, 'error');
      }
    );
    return unsubscribe;
  }, [notify]);

  const handleGoogleSignIn = useCallback(async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setAuthUser(result.user);
      setAccessToken(result.accessToken);
      notify(`เข้าสู่ระบบด้วย ${result.user.email || result.user.displayName} แล้ว`, 'success');
    } catch (err) {
      console.error('Google sign-in failed:', err);
      const msg = formatGoogleAuthError(err);
      setAuthNotice(msg);
      notify(msg, 'error');
    } finally {
      setIsSigningIn(false);
    }
  }, [notify]);

  const handleGoogleSignInRedirect = useCallback(async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await googleSignInRedirect();
    } catch (err) {
      console.error('Google redirect sign-in failed:', err);
      const msg = formatGoogleAuthError(err);
      setAuthNotice(msg);
      notify(msg, 'error');
      setIsSigningIn(false);
    }
  }, [notify]);

  const handleGoogleSignOut = useCallback(async () => {
    await logoutGoogle();
    setAuthUser(null);
    setAccessToken(null);
    setAuthNotice(null);
    notify('ออกจากระบบ Google แล้ว', 'info');
  }, [notify]);

  const handleAuthExpired = useCallback(() => {
    clearAccessToken();
    setAccessToken(null);
    setAuthNotice('เซสชัน Google หมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
  }, []);

  const handleSaveSnapshot = useCallback(
    (snapshot: MonthlySnapshot, newCatalogItems?: CatalogItem[]) => {
      const saveKey = snapshot.asOfDate || snapshot.monthKey;
      const normalizedSnapshot: MonthlySnapshot = {
        ...snapshot,
        asOfDate: saveKey,
        monthKey: saveKey.slice(0, 7),
      };
      setData((prev) => ({
        ...prev,
        catalog:
          newCatalogItems && newCatalogItems.length > 0
            ? [...prev.catalog, ...newCatalogItems]
            : prev.catalog,
        snapshots: {
          ...prev.snapshots,
          [saveKey]: normalizedSnapshot,
        },
      }));
      setHistoryMonthKey(saveKey);
      notify(`บันทึกสต๊อกวันที่ ${formatThaiDate(saveKey)} เรียบร้อยแล้ว`, 'success');
    },
    [notify]
  );

  const handleDeleteSnapshot = useCallback(
    (snapshotKey: string) => {
      setData((prev) => {
        const nextSnapshots = { ...prev.snapshots };
        delete nextSnapshots[snapshotKey];
        return { ...prev, snapshots: nextSnapshots };
      });
      notify(`ลบข้อมูลวันที่ ${formatThaiDate(snapshotKey)} แล้ว`, 'info');
    },
    [notify]
  );

  const handleUpsertCatalogItem = useCallback(
    (item: CatalogItem) => {
      setData((prev) => {
        const exists = prev.catalog.some((c) => c.id === item.id);
        return {
          ...prev,
          catalog: exists
            ? prev.catalog.map((c) => (c.id === item.id ? item : c))
            : [...prev.catalog, item],
        };
      });
      notify(`บันทึกรายการ ${item.skuCode} เรียบร้อยแล้ว`, 'success');
    },
    [notify]
  );

  const handleToggleArchiveItem = useCallback(
    (itemId: string) => {
      setData((prev) => ({
        ...prev,
        catalog: prev.catalog.map((c) =>
          c.id === itemId ? { ...c, active: !c.active } : c
        ),
      }));
      notify('อัปเดตสถานะรายการกระดาษแล้ว', 'info');
    },
    [notify]
  );

  const handleDeleteCatalogItem = useCallback(
    (itemId: string) => {
      setData((prev) => {
        const nextSnapshots: Record<string, MonthlySnapshot> = {};
        for (const [k, snap] of Object.entries(prev.snapshots)) {
          const nextRows = { ...snap.rows };
          delete nextRows[itemId];
          nextSnapshots[k] = { ...snap, rows: nextRows };
        }
        return {
          ...prev,
          catalog: prev.catalog.filter((c) => c.id !== itemId),
          snapshots: nextSnapshots,
        };
      });
      notify('ลบรายการกระดาษแล้ว', 'info');
    },
    [notify]
  );

  const handleRestoreBackup = useCallback(
    (backup: AppDataState) => {
      setData(backup);
      const keys = getSortedMonthKeys(backup.snapshots);
      if (keys.length > 0) {
        setHistoryMonthKey(keys[keys.length - 1]);
        setEntryMonthKey(keys[keys.length - 1]);
      }
      notify('กู้คืนข้อมูลจากไฟล์สำรองเรียบร้อยแล้ว', 'success');
    },
    [notify]
  );

  const handleResetToBaseline = useCallback(() => {
    const fresh = createInitialAppData();
    setData(fresh);
    setHistoryMonthKey('2026-01-20');
    setEntryMonthKey('2026-01-20');
    notify('รีเซ็ตเป็นข้อมูลตั้งต้นวันที่ 20 ม.ค. 2569 แล้ว', 'info');
  }, [notify]);

  const activeNavLabel = NAV_ITEMS.find((n) => n.key === activeView)?.label ?? '';
  const activeSkuCount = data.catalog.filter((i) => i.active).length;

  const navigateTo = (view: ViewKey) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center border-b border-slate-100 px-6">
          <button
            type="button"
            onClick={() => navigateTo('overview')}
            className="text-left font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            R&amp;D Paper Stock
          </button>
        </div>

        <nav aria-label="เมนูหลัก" className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const isActive = activeView === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => navigateTo(key)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#EFF5FB] text-[#0F4C81]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#0F4C81]' : 'text-slate-400'}`}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-slate-100 px-4 py-4 text-xs text-slate-500">
          <PWAInstallButton />
          <div className="px-2">
            <p className="font-medium text-slate-700">ข้อมูลเก็บไว้ในเครื่องนี้</p>
            <p className="mt-1 tabular-nums">
              {activeSkuCount} รายการ
              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                ·
              </span>
              {sortedMonthKeys.length} บันทึก
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-40 flex bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="flex h-full w-64 flex-col bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-14 items-center justify-between border-b border-slate-100 px-5">
              <span className="font-display text-base font-bold text-slate-900">
                R&amp;D Paper Stock
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="ปิดเมนู"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
                const isActive = activeView === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => navigateTo(key)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium whitespace-nowrap ${
                      isActive
                        ? 'bg-[#EFF5FB] text-[#0F4C81]'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-[#0F4C81]' : 'text-slate-400'
                      }`}
                    />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-100 p-3">
              <PWAInstallButton />
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Slim Single-Row Header */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs lg:h-16 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="เปิดเมนู"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline whitespace-nowrap">
                สต๊อกกระดาษ R&amp;D
              </span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900 whitespace-nowrap">
                {activeNavLabel}
              </span>
            </div>
          </div>

          {activeView !== 'entry' && (
            <button
              type="button"
              onClick={() => {
                setEntryMonthKey(getTodayIsoDate());
                setActiveView('entry');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0C3D68] whitespace-nowrap shrink-0 sm:text-sm"
            >
              <PackagePlus className="h-4 w-4" />
              <span>บันทึกวันใหม่</span>
            </button>
          )}
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="print-container mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 lg:px-8 lg:py-7">
          {activeView === 'overview' && (
            <OverviewView
              catalog={data.catalog}
              snapshots={data.snapshots}
              onOpenEntryMonth={(monthKey) => {
                setEntryMonthKey(monthKey);
                setActiveView('entry');
              }}
              onOpenHistoryMonth={(monthKey) => {
                setHistoryMonthKey(monthKey);
                setActiveView('history');
              }}
              onNotify={notify}
            />
          )}

          {activeView === 'entry' && (
            <EntryView
              catalog={data.catalog}
              snapshots={data.snapshots}
              selectedMonthKey={entryMonthKey}
              onChangeMonthKey={setEntryMonthKey}
              onSaveSnapshot={handleSaveSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              onRequestConfirm={setConfirmConfig}
              onNotify={notify}
              accessToken={accessToken}
              sheetsConfig={sheetsConfig}
              onUpdateSheetsConfig={handleUpdateSheetsConfig}
              onAuthExpired={handleAuthExpired}
              onOpenSheetsView={() => navigateTo('sheets')}
            />
          )}

          {activeView === 'history' && (
            <HistoryView
              catalog={data.catalog}
              snapshots={data.snapshots}
              selectedMonthKey={historyMonthKey}
              onSelectMonthKey={setHistoryMonthKey}
              onEditMonth={(monthKey) => {
                setEntryMonthKey(monthKey);
                setActiveView('entry');
              }}
              onSaveSnapshot={handleSaveSnapshot}
              onRequestConfirm={setConfirmConfig}
              onNotify={notify}
            />
          )}

          {activeView === 'catalog' && (
            <CatalogView
              catalog={data.catalog}
              snapshots={data.snapshots}
              onUpsertCatalogItem={handleUpsertCatalogItem}
              onToggleArchiveItem={handleToggleArchiveItem}
              onDeleteCatalogItem={handleDeleteCatalogItem}
              onRestoreBackup={handleRestoreBackup}
              onResetToBaseline={handleResetToBaseline}
              onRequestConfirm={setConfirmConfig}
              onNotify={notify}
            />
          )}

          {activeView === 'sheets' && (
            <GoogleSheetsView
              user={authUser}
              accessToken={accessToken}
              isCheckingAuth={isCheckingAuth}
              isSigningIn={isSigningIn}
              authNotice={authNotice}
              onSignIn={handleGoogleSignIn}
              onSignInRedirect={handleGoogleSignInRedirect}
              onSignOut={handleGoogleSignOut}
              onAuthExpired={handleAuthExpired}
              sheetsConfig={sheetsConfig}
              onUpdateSheetsConfig={handleUpdateSheetsConfig}
              catalog={data.catalog}
              snapshots={data.snapshots}
              onSaveSnapshot={handleSaveSnapshot}
              onRequestConfirm={setConfirmConfig}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Confirmation Dialog */}
      <ConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />

      {/* Offline Connectivity Indicator */}
      <OfflineBanner />

      {/* Toast Notifications */}
      <div
        className="no-print pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-lg border px-4 py-3 text-sm font-medium shadow-md transition-opacity ${
              toast.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : toast.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : toast.tone === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-800'
            }`}
          >
            {toast.text}
          </div>
        ))}
      </div>
    </div>
  );
}
