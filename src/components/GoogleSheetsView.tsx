import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FileSpreadsheet,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Smartphone,
  Unlink,
} from 'lucide-react';
import {
  formatDateDmy,
  formatThaiDate,
  getSortedMonthKeys,
  getTodayIsoDate,
} from '../data/initialData';
import {
  CatalogItem,
  ConfirmModalConfig,
  MonthlySnapshot,
} from '../types/stock';
import {
  createStockSpreadsheet,
  extractSpreadsheetId,
  fetchSpreadsheetMetadata,
  readMonthFromSheet,
  SavedSheetsConfig,
  SheetsApiError,
  SpreadsheetMetadata,
  writeAllMonthsToSheet,
  writeMonthToSheet,
} from '../utils/googleSheets';
import {
  isEmbeddedInIframe,
  isInAppBrowser,
  isMobileOrStandalone,
} from '../utils/googleAuth';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleSheetsViewProps {
  user: User | null;
  accessToken: string | null;
  isCheckingAuth: boolean;
  isSigningIn: boolean;
  authNotice: string | null;
  onSignIn: () => void;
  onSignInRedirect?: () => void;
  onSignOut: () => void;
  onAuthExpired: () => void;
  sheetsConfig: SavedSheetsConfig | null;
  onUpdateSheetsConfig: (config: SavedSheetsConfig | null) => void;
  catalog: CatalogItem[];
  snapshots: Record<string, MonthlySnapshot>;
  onSaveSnapshot: (snapshot: MonthlySnapshot, newCatalogItems?: CatalogItem[]) => void;
  onRequestConfirm: (config: ConfirmModalConfig) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const GoogleSheetsView: React.FC<GoogleSheetsViewProps> = ({
  user,
  accessToken,
  isCheckingAuth,
  isSigningIn,
  authNotice,
  onSignIn,
  onSignInRedirect,
  onSignOut,
  onAuthExpired,
  sheetsConfig,
  onUpdateSheetsConfig,
  catalog,
  snapshots,
  onSaveSnapshot,
  onRequestConfirm,
  onNotify,
}) => {
  const sortedMonthKeys = useMemo(() => getSortedMonthKeys(snapshots), [snapshots]);
  const latestMonthKey = sortedMonthKeys[sortedMonthKeys.length - 1] ?? '';

  const [sheetUrlInput, setSheetUrlInput] = useState(
    sheetsConfig?.spreadsheetUrl ?? ''
  );
  const [newSheetTitle, setNewSheetTitle] = useState('สต๊อกกระดาษ R&D');
  const [selectedMonthKey, setSelectedMonthKey] = useState(latestMonthKey);
  const [metadata, setMetadata] = useState<SpreadsheetMetadata | null>(null);
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    if ((!selectedMonthKey || !snapshots[selectedMonthKey]) && latestMonthKey) {
      setSelectedMonthKey(latestMonthKey);
    }
  }, [latestMonthKey, selectedMonthKey, snapshots]);

  // Refresh metadata when signed in with an already-linked spreadsheet
  useEffect(() => {
    if (!accessToken || !sheetsConfig?.spreadsheetId) {
      setMetadata(null);
      return;
    }
    let cancelled = false;
    setIsLoadingMeta(true);
    setApiError(null);
    fetchSpreadsheetMetadata(sheetsConfig.spreadsheetId, accessToken)
      .then((meta) => {
        if (cancelled) return;
        setMetadata(meta);
        setSheetUrlInput(meta.spreadsheetUrl);
        const tabExists = meta.sheets.some(
          (s) => s.title === sheetsConfig.selectedSheetTitle
        );
        if (!tabExists && meta.sheets.length > 0) {
          onUpdateSheetsConfig({
            ...sheetsConfig,
            spreadsheetTitle: meta.title,
            spreadsheetUrl: meta.spreadsheetUrl,
            selectedSheetTitle: meta.sheets[0].title,
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof SheetsApiError && err.status === 401) {
          onAuthExpired();
          return;
        }
        setApiError(
          err instanceof Error
            ? err.message
            : 'ไม่สามารถโหลดข้อมูลไฟล์ Google Sheets ได้'
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMeta(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, sheetsConfig?.spreadsheetId]);

  const handleError = (err: unknown, fallback: string) => {
    if (err instanceof SheetsApiError && err.status === 401) {
      onAuthExpired();
      onNotify('การเชื่อมต่อหมดอายุ กรุณาเข้าสู่ระบบ Google อีกครั้ง', 'warning');
      return;
    }
    const msg = err instanceof Error ? err.message : fallback;
    setApiError(msg);
    onNotify(msg, 'error');
  };

  const handleConnectExistingSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    const spreadsheetId = extractSpreadsheetId(sheetUrlInput);
    if (!spreadsheetId) {
      setApiError('กรุณาวางลิงก์ Google Sheets หรือรหัส Spreadsheet ID ที่ถูกต้อง');
      return;
    }

    setBusyAction('connect');
    setApiError(null);
    try {
      const meta = await fetchSpreadsheetMetadata(spreadsheetId, accessToken);
      setMetadata(meta);
      const firstTab = meta.sheets[0]?.title ?? '';
      onUpdateSheetsConfig({
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        spreadsheetUrl: meta.spreadsheetUrl,
        selectedSheetTitle: firstTab,
      });
      setSheetUrlInput(meta.spreadsheetUrl);
      onNotify(`เชื่อมต่อไฟล์ "${meta.title}" สำเร็จแล้ว`, 'success');
    } catch (err) {
      handleError(err, 'ไม่สามารถเชื่อมต่อไฟล์ Google Sheets ได้');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateNewSheet = () => {
    if (!accessToken) return;
    const title = newSheetTitle.trim() || 'สต๊อกกระดาษ R&D';
    const latestSnap = latestMonthKey ? snapshots[latestMonthKey] : undefined;

    onRequestConfirm({
      open: true,
      title: `สร้างไฟล์ Google Sheets ใหม่ "${title}"?`,
      description:
        'ระบบจะสร้างสเปรดชีตใหม่ใน Google Sheets ของคุณ พร้อมบันทึกข้อมูลสต๊อกวันล่าสุดและประวัติทุกวันที่ลงไปทันที',
      details: [
        `ชื่อไฟล์: ${title}`,
        latestSnap
          ? `แท็บ “สต๊อกล่าสุด”: ${formatThaiDate(latestSnap.asOfDate)} (${formatDateDmy(latestSnap.asOfDate)})`
          : 'แท็บ “สต๊อกล่าสุด”: ยังไม่มีข้อมูล',
        `แท็บ “ประวัติรายเดือน”: ${sortedMonthKeys.length} วันที่`,
      ],
      confirmLabel: 'สร้างและบันทึกข้อมูล',
      onConfirm: async () => {
        setBusyAction('create');
        setApiError(null);
        try {
          const meta = await createStockSpreadsheet(
            title,
            latestSnap,
            snapshots,
            catalog,
            accessToken
          );
          setMetadata(meta);
          setSheetUrlInput(meta.spreadsheetUrl);
          onUpdateSheetsConfig({
            spreadsheetId: meta.spreadsheetId,
            spreadsheetTitle: meta.title,
            spreadsheetUrl: meta.spreadsheetUrl,
            selectedSheetTitle: meta.sheets[0]?.title ?? 'สต๊อกล่าสุด',
            lastSyncedAt: new Date().toISOString(),
          });
          onNotify(`สร้างและบันทึกไฟล์ "${meta.title}" เรียบร้อยแล้ว`, 'success');
        } catch (err) {
          handleError(err, 'ไม่สามารถสร้างไฟล์ Google Sheets ได้');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleRefreshMeta = async () => {
    if (!accessToken || !sheetsConfig) return;
    setIsLoadingMeta(true);
    setApiError(null);
    try {
      const meta = await fetchSpreadsheetMetadata(sheetsConfig.spreadsheetId, accessToken);
      setMetadata(meta);
      onUpdateSheetsConfig({
        ...sheetsConfig,
        spreadsheetTitle: meta.title,
        spreadsheetUrl: meta.spreadsheetUrl,
      });
      onNotify('อัปเดตรายชื่อแท็บล่าสุดแล้ว', 'info');
    } catch (err) {
      handleError(err, 'ไม่สามารถรีเฟรชข้อมูลไฟล์ได้');
    } finally {
      setIsLoadingMeta(false);
    }
  };

  const handleWriteSelectedMonth = (targetMode: 'selectedTab' | 'monthTab') => {
    if (!accessToken || !sheetsConfig) return;
    const snap = snapshots[selectedMonthKey];
    if (!snap) {
      onNotify('ไม่พบข้อมูลวันที่เลือก', 'warning');
      return;
    }

    const snapDateKey = snap.asOfDate || selectedMonthKey;
    const snapDateDmy = formatDateDmy(snapDateKey);
    const tabTitle =
      targetMode === 'monthTab'
        ? snapDateDmy
        : sheetsConfig.selectedSheetTitle || metadata?.sheets[0]?.title || '';
    if (!tabTitle) {
      onNotify('กรุณาเลือกแท็บในไฟล์ Google Sheets ก่อน', 'warning');
      return;
    }

    const tabExists = Boolean(metadata?.sheets.some((s) => s.title === tabTitle));

    onRequestConfirm({
      open: true,
      title: tabExists
        ? `บันทึกทับข้อมูลในแท็บ "${tabTitle}"?`
        : `สร้างแท็บ "${tabTitle}" และบันทึกข้อมูล?`,
      description: tabExists
        ? `ข้อมูลเดิมในแท็บ "${tabTitle}" ของไฟล์ "${sheetsConfig.spreadsheetTitle}" จะถูกแทนที่ด้วยสต๊อกวันที่ ${formatThaiDate(snapDateKey)} (รูปแบบเดียวกับ CSV พร้อมสูตรคำนวณคอลัมน์รวม)`
        : `ระบบจะเพิ่มแท็บใหม่ชื่อ "${tabTitle}" ในไฟล์ "${sheetsConfig.spreadsheetTitle}" และบันทึกข้อมูลสต๊อกวันที่ ${formatThaiDate(snapDateKey)} ลงไป`,
      details: [
        `ไฟล์: ${sheetsConfig.spreadsheetTitle}`,
        `แท็บปลายทาง: ${tabTitle}`,
        `ข้อมูล ณ วันที่: ${formatThaiDate(snapDateKey)}`,
        `จำนวนรายการ: ${catalog.filter((c) => c.active || snap.rows[c.id]).length} รายการ`,
      ],
      confirmLabel: 'ยืนยันบันทึกเข้า Google Sheets',
      onConfirm: async () => {
        setBusyAction('write-month');
        setApiError(null);
        try {
          const updatedMeta = await writeMonthToSheet(
            sheetsConfig.spreadsheetId,
            tabTitle,
            snap,
            catalog,
            accessToken
          );
          setMetadata(updatedMeta);
          onUpdateSheetsConfig({
            ...sheetsConfig,
            spreadsheetTitle: updatedMeta.title,
            selectedSheetTitle: tabTitle,
            lastSyncedAt: new Date().toISOString(),
          });
          onNotify(
            `บันทึกวันที่ ${formatThaiDate(snapDateKey)} ลงแท็บ "${tabTitle}" เรียบร้อยแล้ว`,
            'success'
          );
        } catch (err) {
          handleError(err, 'ไม่สามารถบันทึกข้อมูลลง Google Sheets ได้');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleWriteAllHistory = () => {
    if (!accessToken || !sheetsConfig) return;
    const historyTabTitle = 'ประวัติรายเดือน';
    const tabExists = Boolean(
      metadata?.sheets.some((s) => s.title === historyTabTitle)
    );

    onRequestConfirm({
      open: true,
      title: tabExists
        ? `ซิงก์ประวัติทั้งหมดทับแท็บ "${historyTabTitle}"?`
        : `สร้างแท็บ "${historyTabTitle}" และบันทึกประวัติทั้งหมด?`,
      description: `ระบบจะเขียนตารางรวมประวัติสต๊อกทั้งหมด ${sortedMonthKeys.length} วันที่ลงในไฟล์ "${sheetsConfig.spreadsheetTitle}"`,
      details: [
        `ไฟล์: ${sheetsConfig.spreadsheetTitle}`,
        `แท็บปลายทาง: ${historyTabTitle}`,
        `จำนวนบันทึกทั้งหมด: ${sortedMonthKeys.length} วันที่`,
      ],
      confirmLabel: 'ยืนยันซิงก์ประวัติ',
      onConfirm: async () => {
        setBusyAction('write-history');
        setApiError(null);
        try {
          const updatedMeta = await writeAllMonthsToSheet(
            sheetsConfig.spreadsheetId,
            historyTabTitle,
            snapshots,
            catalog,
            accessToken
          );
          setMetadata(updatedMeta);
          onUpdateSheetsConfig({
            ...sheetsConfig,
            spreadsheetTitle: updatedMeta.title,
            lastSyncedAt: new Date().toISOString(),
          });
          onNotify(
            `ซิงก์ประวัติทั้งหมด ${sortedMonthKeys.length} วันที่ลงแท็บ "${historyTabTitle}" แล้ว`,
            'success'
          );
        } catch (err) {
          handleError(err, 'ไม่สามารถซิงก์ประวัติลง Google Sheets ได้');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleImportFromSheet = async () => {
    if (!accessToken || !sheetsConfig) return;
    const tabTitle = sheetsConfig.selectedSheetTitle || metadata?.sheets[0]?.title || '';
    if (!tabTitle) {
      onNotify('กรุณาเลือกแท็บที่ต้องการดึงข้อมูลก่อน', 'warning');
      return;
    }

    setBusyAction('read');
    setApiError(null);
    try {
      const parsed = await readMonthFromSheet(
        sheetsConfig.spreadsheetId,
        tabTitle,
        catalog,
        getTodayIsoDate(),
        accessToken
      );
      if ('error' in parsed) {
        setApiError(parsed.error);
        onNotify(parsed.error, 'warning');
        return;
      }

      onRequestConfirm({
        open: true,
        title: `นำเข้าข้อมูลจากแท็บ "${tabTitle}"?`,
        description: `พบข้อมูลสต๊อกวันที่ ${formatThaiDate(parsed.asOfDate)} (${formatDateDmy(parsed.asOfDate)}) ใน Google Sheets`,
        details: [
          `ไฟล์: ${sheetsConfig.spreadsheetTitle}`,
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
          setSelectedMonthKey(parsed.asOfDate);
          onUpdateSheetsConfig({
            ...sheetsConfig,
            lastSyncedAt: new Date().toISOString(),
          });
        },
      });
    } catch (err) {
      handleError(err, 'ไม่สามารถอ่านข้อมูลจาก Google Sheets ได้');
    } finally {
      setBusyAction(null);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[#0F4C81]" />
        <p className="mt-3 text-sm text-slate-600">กำลังตรวจสอบการเชื่อมต่อ Google...</p>
      </div>
    );
  }

  // Signed-out state: dedicated Google Sheets connect screen (never fake Workspace data)
  if (!user || !accessToken) {
    const inAppBrowser = isInAppBrowser();
    const mobileOrPwa = isMobileOrStandalone();
    const currentHostname =
      typeof window !== 'undefined' ? window.location.hostname : '';
    const isGitHubPages = currentHostname.endsWith('.github.io');
    const showDomainHelp =
      isGitHubPages || Boolean(authNotice?.includes('Authorized domains'));

    const copyText = async (text: string, label: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const textarea = document.createElement('textarea');
          textarea.value = text;
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.focus();
          textarea.select();
          document.execCommand('copy');
          document.body.removeChild(textarea);
        }
        onNotify(`คัดลอก${label}แล้ว`, 'success');
      } catch {
        onNotify(`ไม่สามารถคัดลอก${label}ได้ กรุณาคัดลอกด้วยตนเอง`, 'warning');
      }
    };

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            เชื่อมต่อ Google Sheets
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            ซิงก์และบันทึกตารางสต๊อกกระดาษ R&amp;D ลงใน Google Sheets ของคุณโดยตรง
          </p>
        </div>

        <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-5 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#EFF5FB] text-[#0F4C81]">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">
            เชื่อมต่อบัญชี Google เพื่อใช้งาน Google Sheets
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
            เมื่อเข้าสู่ระบบแล้ว แอปจะสามารถสร้างไฟล์ Google Sheets ใหม่ อ่านข้อมูลจากไฟล์สต๊อกเดิมของคุณ และบันทึกยอดตามวันที่พร้อมสูตรคำนวณคอลัมน์รวมได้ โดยจะขอสิทธิ์เข้าถึงและอัปเดตข้อมูลเมื่อคุณกดยืนยันเท่านั้น
          </p>

          {inAppBrowser && (
            <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-left text-xs leading-relaxed text-amber-950">
              <div className="flex items-start gap-2">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    คุณกำลังเปิดผ่านเบราว์เซอร์ภายในแอป (เช่น LINE / Facebook / Instagram)
                  </p>
                  <p className="mt-1 text-amber-900">
                    Google ไม่อนุญาตให้เข้าสู่ระบบจากหน้าต่างนี้ กรุณากดเมนู ⋮ หรือ แชร์ แล้วเลือก{' '}
                    <span className="font-semibold">“เปิดในเบราว์เซอร์ (Safari / Chrome)”</span>{' '}
                    หรือคัดลอกลิงก์ด้านล่างไปเปิดใน Safari/Chrome
                  </p>
                  <button
                    type="button"
                    onClick={() => copyText(window.location.href, 'ลิงก์แอป')}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-amber-400/60 bg-white px-2.5 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>คัดลอกลิงก์เปิดใน Safari / Chrome</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {authNotice && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-left text-xs leading-relaxed text-amber-900">
              {authNotice}
            </div>
          )}

          {showDomainHelp && currentHostname && (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-left text-xs leading-relaxed text-slate-700">
              <p>
                หมายเหตุ: หากล็อคอินจากโดเมน{' '}
                <span className="font-mono font-medium text-slate-900">{currentHostname}</span>{' '}
                ไม่ได้ กรุณาเพิ่มโดเมนนี้ใน Firebase Console → Authentication → Settings → Authorized domains
              </p>
              <button
                type="button"
                onClick={() => copyText(currentHostname, 'ชื่อโดเมน')}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Copy className="h-3 w-3" />
                <span>คัดลอกชื่อโดเมน</span>
              </button>
            </div>
          )}

          <div className="mt-6 flex flex-col items-center gap-3">
            <GoogleSignInButton
              onClick={onSignIn}
              loading={isSigningIn}
              label="Sign in with Google"
            />

            {onSignInRedirect && (mobileOrPwa || authNotice) && (
              <button
                type="button"
                disabled={isSigningIn}
                onClick={onSignInRedirect}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81]/30 bg-[#EFF5FB] px-3.5 py-2 text-xs font-medium text-[#0F4C81] transition-colors hover:bg-[#E1EEF9] disabled:opacity-50"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>เข้าสู่ระบบแบบเปลี่ยนหน้า (สำหรับมือถือ / PWA)</span>
              </button>
            )}

            {isEmbeddedInIframe() && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C81] hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>หากหน้าต่าง Preview บล็อกการล็อคอิน กดเปิดแอปในแท็บใหม่</span>
              </a>
            )}
          </div>

          <p className="mt-5 text-xs text-slate-500">
            ข้อมูลสต๊อกในเครื่องนี้ยังคงใช้งานและออกใบขอซื้อ PDF ได้ตามปกติแม้ยังไม่ได้เชื่อมต่อ
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Account */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            เชื่อมต่อ Google Sheets
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            เข้าสู่ระบบด้วย{' '}
            <span className="font-medium text-slate-900">
              {user.email || user.displayName}
            </span>
            {sheetsConfig?.lastSyncedAt && (
              <>
                <span className="mx-2 text-slate-300" aria-hidden="true">
                  ·
                </span>
                ซิงก์ล่าสุด{' '}
                {new Date(sheetsConfig.lastSyncedAt).toLocaleString('th-TH', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:self-auto whitespace-nowrap"
        >
          <LogOut className="h-4 w-4 text-slate-500" />
          <span>ออกจากระบบ</span>
        </button>
      </div>

      {apiError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {apiError}
        </div>
      )}

      {/* Connect or Create Spreadsheet */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Connect Existing Sheet */}
        <form
          onSubmit={handleConnectExistingSheet}
          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
        >
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#0F4C81]" />
              <h2 className="text-base font-semibold text-slate-900">
                เชื่อมต่อไฟล์ Google Sheets ที่มีอยู่
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              วางลิงก์ (URL) หรือรหัส Spreadsheet ID ของไฟล์สต๊อกกระดาษ R&amp;D ที่คุณต้องการเชื่อมต่อ
            </p>
            <input
              type="text"
              value={sheetUrlInput}
              onChange={(e) => setSheetUrlInput(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] disabled:opacity-50 whitespace-nowrap"
            >
              {busyAction === 'connect' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
              <span>เชื่อมต่อไฟล์นี้</span>
            </button>
            {sheetsConfig && (
              <button
                type="button"
                onClick={() => {
                  onUpdateSheetsConfig(null);
                  setMetadata(null);
                  setSheetUrlInput('');
                  onNotify('ยกเลิกการผูกไฟล์ Google Sheets แล้ว', 'info');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                <Unlink className="h-4 w-4" />
                <span>ยกเลิกการผูกไฟล์</span>
              </button>
            )}
          </div>
        </form>

        {/* Create New Sheet */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="flex items-center gap-2">
              <FilePlus2 className="h-4 w-4 text-[#0F4C81]" />
              <h2 className="text-base font-semibold text-slate-900">
                สร้างไฟล์ Google Sheets ใหม่
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              สร้างสเปรดชีตใหม่พร้อมแท็บ “สต๊อกล่าสุด” (รูปแบบตรงกับไฟล์ CSV เดิมพร้อมสูตรรวม) และแท็บ “ประวัติรายเดือน”
            </p>
            <input
              type="text"
              value={newSheetTitle}
              onChange={(e) => setNewSheetTitle(e.target.value)}
              placeholder="สต๊อกกระดาษ R&D"
              className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
            />
          </div>

          <div className="mt-4">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleCreateNewSheet}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81]/30 bg-[#EFF5FB] px-4 py-2 text-sm font-medium text-[#0F4C81] transition-colors hover:bg-[#E1EEF9] disabled:opacity-50 whitespace-nowrap"
            >
              {busyAction === 'create' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FilePlus2 className="h-4 w-4" />
              )}
              <span>สร้างไฟล์ใหม่และบันทึกข้อมูล</span>
            </button>
          </div>
        </div>
      </div>

      {/* Connected Sheet Sync Panel */}
      {sheetsConfig && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">ไฟล์ที่เชื่อมต่ออยู่</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-semibold text-slate-900">
                  {metadata?.title || sheetsConfig.spreadsheetTitle}
                </h2>
                <a
                  href={metadata?.spreadsheetUrl || sheetsConfig.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap"
                >
                  <span>เปิดใน Google Sheets</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <button
              type="button"
              disabled={isLoadingMeta}
              onClick={handleRefreshMeta}
              className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:self-auto whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoadingMeta ? 'animate-spin' : ''}`}
              />
              <span>รีเฟรชรายชื่อแท็บ</span>
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="block text-xs font-medium text-slate-700">
              <span className="mb-1.5 block">เลือกแท็บ (Sheet Tab)</span>
              {isLoadingMeta && !metadata ? (
                <div className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>กำลังโหลดรายชื่อแท็บ...</span>
                </div>
              ) : (
                <select
                  value={sheetsConfig.selectedSheetTitle}
                  onChange={(e) =>
                    onUpdateSheetsConfig({
                      ...sheetsConfig,
                      selectedSheetTitle: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                >
                  {(metadata?.sheets ?? []).length === 0 ? (
                    <option value={sheetsConfig.selectedSheetTitle}>
                      {sheetsConfig.selectedSheetTitle || 'ไม่พบแท็บ'}
                    </option>
                  ) : (
                    metadata?.sheets.map((tab) => (
                      <option key={tab.sheetId} value={tab.title}>
                        {tab.title}
                      </option>
                    ))
                  )}
                </select>
              )}
            </label>

            <label className="block text-xs font-medium text-slate-700">
              <span className="mb-1.5 block">เลือกวันที่ที่ต้องการบันทึกเข้า Google Sheets</span>
              <select
                value={selectedMonthKey}
                onChange={(e) => setSelectedMonthKey(e.target.value)}
                disabled={sortedMonthKeys.length === 0}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none disabled:opacity-50"
              >
                {sortedMonthKeys.length === 0 ? (
                  <option value="">ยังไม่มีข้อมูลวันที่บันทึก</option>
                ) : (
                  [...sortedMonthKeys].reverse().map((dk) => {
                    const displayDate = snapshots[dk]?.asOfDate || dk;
                    return (
                      <option key={dk} value={dk}>
                        {formatThaiDate(displayDate)} ({formatDateDmy(displayDate)})
                      </option>
                    );
                  })
                )}
              </select>
            </label>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={busyAction !== null || !selectedMonthKey}
              onClick={() => handleWriteSelectedMonth('selectedTab')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] disabled:opacity-50 whitespace-nowrap"
            >
              {busyAction === 'write-month' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CloudUpload className="h-4 w-4" />
              )}
              <span>บันทึกวันนี้ลงแท็บที่เลือก</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null || !selectedMonthKey}
              onClick={() => handleWriteSelectedMonth('monthTab')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4 text-slate-500" />
              <span>
                บันทึกแยกแท็บ{' '}
                {selectedMonthKey
                  ? formatDateDmy(snapshots[selectedMonthKey]?.asOfDate || selectedMonthKey)
                  : 'DD-MM-YYYY'}
              </span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null || sortedMonthKeys.length === 0}
              onClick={handleWriteAllHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {busyAction === 'write-history' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CloudUpload className="h-4 w-4 text-slate-500" />
              )}
              <span>ซิงก์ประวัติทุกวันที่ ({sortedMonthKeys.length})</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleImportFromSheet}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {busyAction === 'read' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4 text-slate-500" />
              )}
              <span>ดึงข้อมูลจากแท็บนี้เข้าแอป</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
