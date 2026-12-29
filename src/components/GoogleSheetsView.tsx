import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  CloudUpload,
  Code2,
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
  Sparkles,
  Unlink,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  formatDateDmy,
  formatThaiDate,
  getSortedMonthKeys,
  getTodayIsoDate,
  parseDateToIso,
} from '../data/initialData';
import {
  CatalogItem,
  ConfirmModalConfig,
  MonthlySnapshot,
} from '../types/stock';
import {
  isEmbeddedInIframe,
  isInAppBrowser,
  isMobileOrStandalone,
} from '../utils/googleAuth';
import {
  APPS_SCRIPT_CODE,
  buildShareableSyncUrl,
  createStockSpreadsheet,
  extractSpreadsheetId,
  fetchMetadataViaAppsScript,
  fetchSpreadsheetMetadata,
  formatSheetViaAppsScript,
  isValidAppsScriptUrl,
  readMonthFromSheet,
  readMonthViaAppsScript,
  SavedSheetsConfig,
  SheetsApiError,
  SheetsConnectionMode,
  SpreadsheetMetadata,
  writeAllMonthsToSheet,
  writeAllMonthsViaAppsScript,
  writeMonthToSheet,
  writeMonthViaAppsScript,
} from '../utils/googleSheets';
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
  isSyncingAll?: boolean;
  onSyncAllFromSheets?: () => Promise<void>;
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
  isSyncingAll = false,
  onSyncAllFromSheets,
}) => {
  const sortedMonthKeys = useMemo(() => getSortedMonthKeys(snapshots), [snapshots]);
  const latestMonthKey = sortedMonthKeys[sortedMonthKeys.length - 1] ?? '';

  const [connMode, setConnMode] = useState<SheetsConnectionMode>(() => {
    if (sheetsConfig?.appsScriptUrl && sheetsConfig.mode !== 'oauth') return 'appsScript';
    if (user && accessToken) return 'oauth';
    return 'appsScript';
  });

  const [scriptUrlInput, setScriptUrlInput] = useState(
    sheetsConfig?.appsScriptUrl ?? ''
  );
  const [showScriptCode, setShowScriptCode] = useState(!sheetsConfig?.appsScriptUrl);
  const [copiedCode, setCopiedCode] = useState(false);

  const [sheetUrlInput, setSheetUrlInput] = useState(
    sheetsConfig?.spreadsheetUrl ?? ''
  );
  const [newSheetTitle, setNewSheetTitle] = useState('สต๊อกกระดาษ R&D');
  const [selectedMonthKey, setSelectedMonthKey] = useState(latestMonthKey);
  const [metadata, setMetadata] = useState<SpreadsheetMetadata | null>(null);
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const isAppsScriptConnected = Boolean(
    connMode === 'appsScript' && sheetsConfig?.appsScriptUrl
  );
  const isOAuthReady = Boolean(user && accessToken);
  const isOAuthConnected = Boolean(
    connMode === 'oauth' && isOAuthReady && sheetsConfig?.spreadsheetId
  );

  useEffect(() => {
    if ((!selectedMonthKey || !snapshots[selectedMonthKey]) && latestMonthKey) {
      setSelectedMonthKey(latestMonthKey);
    }
  }, [latestMonthKey, selectedMonthKey, snapshots]);

  // If user finishes Google Sign-In while on this page, switch to OAuth mode automatically
  useEffect(() => {
    if (user && accessToken && !sheetsConfig?.appsScriptUrl) {
      setConnMode('oauth');
    }
  }, [user, accessToken, sheetsConfig?.appsScriptUrl]);

  // Refresh metadata when connected via Apps Script or OAuth
  useEffect(() => {
    let cancelled = false;

    if (connMode === 'appsScript' && sheetsConfig?.appsScriptUrl) {
      setIsLoadingMeta(true);
      setApiError(null);
      fetchMetadataViaAppsScript(sheetsConfig.appsScriptUrl)
        .then((meta) => {
          if (cancelled) return;
          setMetadata(meta);
          const tabExists = meta.sheets.some(
            (s) => s.title === sheetsConfig.selectedSheetTitle
          );
          if (!tabExists && meta.sheets.length > 0) {
            onUpdateSheetsConfig({
              ...sheetsConfig,
              mode: 'appsScript',
              spreadsheetId: meta.spreadsheetId,
              spreadsheetTitle: meta.title,
              spreadsheetUrl: meta.spreadsheetUrl,
              selectedSheetTitle: meta.sheets[0].title,
            });
          }
        })
        .catch((err) => {
          if (cancelled) return;
          setApiError(
            err instanceof Error
              ? err.message
              : 'ไม่สามารถติดต่อลิงก์ Apps Script ได้'
          );
        })
        .finally(() => {
          if (!cancelled) setIsLoadingMeta(false);
        });
      return () => {
        cancelled = true;
      };
    }

    if (connMode === 'oauth' && accessToken && sheetsConfig?.spreadsheetId) {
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
              mode: 'oauth',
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
    }

    setMetadata(null);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connMode, accessToken, sheetsConfig?.spreadsheetId, sheetsConfig?.appsScriptUrl]);

  const copyText = async (text: string, label: string): Promise<boolean> => {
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
      return true;
    } catch {
      onNotify(`ไม่สามารถคัดลอก${label}ได้ กรุณาคัดลอกด้วยตนเอง`, 'warning');
      return false;
    }
  };

  const handleError = (err: unknown, fallback: string) => {
    if (connMode === 'oauth' && err instanceof SheetsApiError && err.status === 401) {
      onAuthExpired();
      onNotify('การเชื่อมต่อหมดอายุ กรุณาเข้าสู่ระบบ Google อีกครั้ง', 'warning');
      return;
    }
    const msg = err instanceof Error ? err.message : fallback;
    setApiError(msg);
    onNotify(msg, 'error');
  };

  const handleConnectAppsScript = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = scriptUrlInput.trim();
    if (!isValidAppsScriptUrl(cleaned)) {
      setApiError(
        'กรุณาวางลิงก์ Google Apps Script Web App ที่ขึ้นต้นด้วย https://script.google.com/macros/s/ และลงท้ายด้วย /exec'
      );
      return;
    }

    setBusyAction('connect-script');
    setApiError(null);
    try {
      const meta = await fetchMetadataViaAppsScript(cleaned);
      setMetadata(meta);
      setShowScriptCode(false);
      onUpdateSheetsConfig({
        mode: 'appsScript',
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        spreadsheetUrl: meta.spreadsheetUrl,
        selectedSheetTitle: meta.sheets[0]?.title ?? '',
        appsScriptUrl: cleaned,
      });
      setScriptUrlInput(cleaned);
      onNotify(`เชื่อมต่อไฟล์ "${meta.title}" สำเร็จแล้ว (ไม่ต้องล็อคอิน)`, 'success');
    } catch (err) {
      handleError(err, 'ไม่สามารถเชื่อมต่อลิงก์ Apps Script ได้');
    } finally {
      setBusyAction(null);
    }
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
        mode: 'oauth',
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        spreadsheetUrl: meta.spreadsheetUrl,
        selectedSheetTitle: firstTab,
        appsScriptUrl: sheetsConfig?.appsScriptUrl,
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
            mode: 'oauth',
            spreadsheetId: meta.spreadsheetId,
            spreadsheetTitle: meta.title,
            spreadsheetUrl: meta.spreadsheetUrl,
            selectedSheetTitle: meta.sheets[0]?.title ?? 'สต๊อกล่าสุด',
            appsScriptUrl: sheetsConfig?.appsScriptUrl,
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
    if (!sheetsConfig) return;
    setIsLoadingMeta(true);
    setApiError(null);
    try {
      const meta = isAppsScriptConnected && sheetsConfig.appsScriptUrl
        ? await fetchMetadataViaAppsScript(sheetsConfig.appsScriptUrl)
        : await fetchSpreadsheetMetadata(sheetsConfig.spreadsheetId, accessToken as string);
      setMetadata(meta);
      onUpdateSheetsConfig({
        ...sheetsConfig,
        spreadsheetId: meta.spreadsheetId,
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

  const handleFormatSelectedSheet = async () => {
    if (!sheetsConfig || !isAppsScriptConnected || !sheetsConfig.appsScriptUrl) return;
    const tabTitle = sheetsConfig.selectedSheetTitle || metadata?.sheets[0]?.title || '';
    if (!tabTitle) {
      onNotify('กรุณาเลือกแท็บที่ต้องการจัดรูปแบบก่อน', 'warning');
      return;
    }

    setBusyAction('format');
    setApiError(null);
    try {
      const updatedMeta = await formatSheetViaAppsScript(
        sheetsConfig.appsScriptUrl,
        tabTitle
      );
      setMetadata(updatedMeta);
      onNotify(
        `จัดรูปแบบแท็บ "${tabTitle}" ให้ดูง่ายเรียบร้อยแล้ว (ข้อมูลเดิมไม่เปลี่ยนแปลง)`,
        'success'
      );
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('ไม่รู้จักคำสั่ง') && rawMsg.includes('format')) {
        const upgradeMsg =
          'โค้ด Apps Script ในไฟล์ Google Sheets ยังเป็นเวอร์ชันเก่า กรุณากด “ดูโค้ด / วิธีตั้งค่า” → คัดลอกโค้ดใหม่ไปวางทับใน รหัส.gs → บันทึก → จัดการการทำให้ใช้งานได้ → แก้ไข → เลือก “เวอร์ชันใหม่” → ทำให้ใช้งานได้ (ใช้ลิงก์เดิม)';
        setApiError(upgradeMsg);
        setShowScriptCode(true);
        onNotify(upgradeMsg, 'warning');
      } else {
        handleError(err, 'ไม่สามารถจัดรูปแบบแท็บได้');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleWriteSelectedDate = (targetMode: 'selectedTab' | 'dateTab') => {
    if (!sheetsConfig || (!isAppsScriptConnected && !accessToken)) return;
    const snap = snapshots[selectedMonthKey];
    if (!snap) {
      onNotify('ไม่พบข้อมูลวันที่เลือก', 'warning');
      return;
    }

    const snapDateKey = snap.asOfDate || selectedMonthKey;
    const snapDateDmy = formatDateDmy(snapDateKey);
    const tabTitle =
      targetMode === 'dateTab'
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
        setBusyAction('write-date');
        setApiError(null);
        try {
          const updatedMeta =
            isAppsScriptConnected && sheetsConfig.appsScriptUrl
              ? await writeMonthViaAppsScript(
                  sheetsConfig.appsScriptUrl,
                  tabTitle,
                  snap,
                  catalog
                )
              : await writeMonthToSheet(
                  sheetsConfig.spreadsheetId,
                  tabTitle,
                  snap,
                  catalog,
                  accessToken as string
                );
          setMetadata(updatedMeta);
          onUpdateSheetsConfig({
            ...sheetsConfig,
            spreadsheetId: updatedMeta.spreadsheetId || sheetsConfig.spreadsheetId,
            spreadsheetTitle: updatedMeta.title || sheetsConfig.spreadsheetTitle,
            spreadsheetUrl: updatedMeta.spreadsheetUrl || sheetsConfig.spreadsheetUrl,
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
    if (!sheetsConfig || (!isAppsScriptConnected && !accessToken)) return;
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
          const updatedMeta =
            isAppsScriptConnected && sheetsConfig.appsScriptUrl
              ? await writeAllMonthsViaAppsScript(
                  sheetsConfig.appsScriptUrl,
                  historyTabTitle,
                  snapshots,
                  catalog
                )
              : await writeAllMonthsToSheet(
                  sheetsConfig.spreadsheetId,
                  historyTabTitle,
                  snapshots,
                  catalog,
                  accessToken as string
                );
          setMetadata(updatedMeta);
          onUpdateSheetsConfig({
            ...sheetsConfig,
            spreadsheetId: updatedMeta.spreadsheetId || sheetsConfig.spreadsheetId,
            spreadsheetTitle: updatedMeta.title || sheetsConfig.spreadsheetTitle,
            spreadsheetUrl: updatedMeta.spreadsheetUrl || sheetsConfig.spreadsheetUrl,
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
    if (!sheetsConfig || (!isAppsScriptConnected && !accessToken)) return;
    const tabTitle = sheetsConfig.selectedSheetTitle || metadata?.sheets[0]?.title || '';
    if (!tabTitle) {
      onNotify('กรุณาเลือกแท็บที่ต้องการดึงข้อมูลก่อน', 'warning');
      return;
    }

    setBusyAction('read');
    setApiError(null);
    const fallbackDateKey = parseDateToIso(tabTitle) || getTodayIsoDate();
    try {
      const parsed =
        isAppsScriptConnected && sheetsConfig.appsScriptUrl
          ? await readMonthViaAppsScript(
              sheetsConfig.appsScriptUrl,
              tabTitle,
              catalog,
              fallbackDateKey
            )
          : await readMonthFromSheet(
              sheetsConfig.spreadsheetId,
              tabTitle,
              catalog,
              fallbackDateKey,
              accessToken as string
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

  const renderSyncPanel = () => {
    if (!sheetsConfig || (!isAppsScriptConnected && !isOAuthConnected)) return null;

    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">
              ไฟล์ที่เชื่อมต่ออยู่{' '}
              <span className="text-slate-400">
                ({isAppsScriptConnected ? 'ผ่าน Apps Script ไม่ต้องล็อคอิน' : 'ผ่านบัญชี Google'})
              </span>
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-slate-900">
                {metadata?.title || sheetsConfig.spreadsheetTitle}
              </h2>
              {(metadata?.spreadsheetUrl || sheetsConfig.spreadsheetUrl) && (
                <a
                  href={metadata?.spreadsheetUrl || sheetsConfig.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap"
                >
                  <span>เปิดใน Google Sheets</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {isAppsScriptConnected && (
              <button
                type="button"
                disabled={busyAction !== null || !sheetsConfig.selectedSheetTitle}
                onClick={handleFormatSelectedSheet}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81]/25 bg-[#EFF5FB] px-3 py-1.5 text-xs font-medium text-[#0F4C81] hover:bg-[#E1EEF9] disabled:opacity-50 whitespace-nowrap"
              >
                {busyAction === 'format' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>จัดรูปแบบแท็บนี้</span>
              </button>
            )}

            <button
              type="button"
              disabled={isLoadingMeta}
              onClick={handleRefreshMeta}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoadingMeta ? 'animate-spin' : ''}`}
              />
              <span>รีเฟรชรายชื่อแท็บ</span>
            </button>
          </div>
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
            onClick={() => handleWriteSelectedDate('dateTab')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] disabled:opacity-50 whitespace-nowrap"
          >
            {busyAction === 'write-date' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CloudUpload className="h-4 w-4" />
            )}
            <span>
              บันทึกแยกแท็บ{' '}
              {selectedMonthKey
                ? formatDateDmy(snapshots[selectedMonthKey]?.asOfDate || selectedMonthKey)
                : 'DD-MM-YYYY'}
            </span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || !selectedMonthKey || !sheetsConfig.selectedSheetTitle}
            onClick={() => handleWriteSelectedDate('selectedTab')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4 text-slate-500" />
            <span>บันทึกทับแท็บ “{sheetsConfig.selectedSheetTitle || 'ที่เลือก'}”</span>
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

          {onSyncAllFromSheets && (
            <button
              type="button"
              disabled={busyAction !== null || isSyncingAll}
              onClick={() => void onSyncAllFromSheets()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81]/30 bg-[#EFF5FB] px-3.5 py-2 text-sm font-medium text-[#0F4C81] transition-colors hover:bg-[#E1EEF9] disabled:opacity-50 whitespace-nowrap"
            >
              {isSyncingAll ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>{isSyncingAll ? 'กำลังดึงทุกแท็บ...' : 'ดึงข้อมูลทุกแท็บเข้าแอป'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={busyAction !== null || isSyncingAll}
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

        {isAppsScriptConnected && sheetsConfig.appsScriptUrl && (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[#0F4C81]/15 bg-[#EFF5FB]/60 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0F4C81]">
                เปิดบนเครื่องอื่นให้ข้อมูลเหมือนกันอัตโนมัติ
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                คัดลอกลิงก์นี้ส่งเข้ามือถือหรือคอมเครื่องอื่น เปิดครั้งเดียวจะเชื่อมต่อไฟล์นี้และซิงก์ทุกวันกับแท็บ “รายการกระดาษ” ให้อัตโนมัติ (อัปเดตทุกครั้งที่เปิดแอปหรือสลับกลับมาหน้านี้)
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const shareUrl = buildShareableSyncUrl(sheetsConfig.appsScriptUrl as string);
                void copyText(shareUrl, 'ลิงก์ซิงก์สำหรับเครื่องอื่น');
              }}
              className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0C3D68] sm:self-auto whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>คัดลอกลิงก์เปิดเครื่องอื่น</span>
            </button>
          </div>
        )}
      </section>
    );
  };

  if (connMode === 'oauth' && isCheckingAuth) {
    return (
      <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[#0F4C81]" />
        <p className="mt-3 text-sm text-slate-600">กำลังตรวจสอบการเชื่อมต่อ Google...</p>
      </div>
    );
  }

  const inAppBrowser = isInAppBrowser();
  const mobileOrPwa = isMobileOrStandalone();
  const currentHostname =
    typeof window !== 'undefined' ? window.location.hostname : '';
  const isGitHubPages = currentHostname.endsWith('.github.io');
  const isUnauthorizedDomain = Boolean(
    authNotice?.includes('Authorized domains') ||
      authNotice?.includes('auth/unauthorized-domain')
  );
  const showDomainHelp = isGitHubPages || isUnauthorizedDomain;
  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

  return (
    <div className="space-y-6">
      {/* Header & Mode Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            เชื่อมต่อ Google Sheets
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            ซิงก์และบันทึกตารางสต๊อกกระดาษ R&amp;D ลงใน Google Sheets ที่คุณเลือก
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

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center rounded-lg bg-slate-100 p-1"
            role="tablist"
            aria-label="เลือกวิธีเชื่อมต่อ Google Sheets"
          >
            <button
              type="button"
              role="tab"
              aria-selected={connMode === 'appsScript'}
              onClick={() => {
                setApiError(null);
                setConnMode('appsScript');
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                connMode === 'appsScript'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Apps Script (ไม่ต้องล็อคอิน)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={connMode === 'oauth'}
              onClick={() => {
                setApiError(null);
                setConnMode('oauth');
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                connMode === 'oauth'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              บัญชี Google (OAuth)
            </button>
          </div>

          {connMode === 'oauth' && isOAuthReady && (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5 text-slate-500" />
              <span>ออกจากระบบ</span>
            </button>
          )}
        </div>
      </div>

      {apiError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {apiError}
        </div>
      )}

      {/* MODE 1: Apps Script Web App (No Login Required — works on GitHub Pages & Mobile) */}
      {connMode === 'appsScript' && (
        <div className="space-y-5">
          {/* Sync panel shown first once connected */}
          {isAppsScriptConnected && renderSyncPanel()}

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-[#0F4C81]" />
                  <h2 className="text-base font-semibold text-slate-900">
                    เชื่อมต่อด้วยลิงก์ Apps Script (ไม่ต้องล็อคอิน Google)
                  </h2>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  ใช้ได้ทั้งบนมือถือ, PWA และ GitHub Pages โดยไม่ต้องผ่านหน้าล็อคอิน Firebase — ระบบจะบันทึกและดึงข้อมูลจากไฟล์ Google Sheets ที่คุณวางโค้ดนี้ไว้โดยตรง
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScriptCode((prev) => !prev)}
                className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{showScriptCode ? 'ซ่อนวิธีตั้งค่า' : 'ดูโค้ด / วิธีตั้งค่า'}</span>
              </button>
            </div>

            {showScriptCode && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs font-semibold text-slate-900">
                    ขั้นตอนที่ 1: คัดลอกโค้ดนี้ไปวางใน Google Sheets ของคุณ (ทำครั้งเดียว)
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyText(APPS_SCRIPT_CODE, 'โค้ด Apps Script');
                      if (ok) {
                        setCopiedCode(true);
                        window.setTimeout(() => setCopiedCode(false), 2000);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0C3D68] sm:self-auto whitespace-nowrap"
                  >
                    {copiedCode ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedCode ? 'คัดลอกแล้ว' : 'คัดลอกโค้ด Apps Script'}</span>
                  </button>
                </div>

                <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-700">
                  <li>
                    เปิดไฟล์ Google Sheets ที่ต้องการ แล้วกดเมนู{' '}
                    <span className="font-semibold text-slate-900">
                      ส่วนขยาย (Extensions) → Apps Script
                    </span>
                  </li>
                  <li>ลบโค้ดเดิมออกทั้งหมด แล้ววางโค้ดที่คัดลอกไว้ → กดบันทึก (ไอคอนแผ่นดิสก์ หรือ Ctrl+S)</li>
                  <li>
                    กดปุ่ม{' '}
                    <span className="font-semibold text-slate-900">
                      การทำให้ใช้งานได้ (Deploy) → รายการทำให้ใช้งานได้รายการใหม่ (New deployment)
                    </span>{' '}
                    → เลือกประเภท <span className="font-semibold text-slate-900">เว็บแอป (Web app)</span>
                  </li>
                  <li>
                    ตั้งค่า <em>ดำเนินการในฐานะ (Execute as):</em>{' '}
                    <span className="font-semibold text-slate-900">ฉัน (Me)</span> และ{' '}
                    <em>ผู้มีสิทธิ์เข้าถึง (Who has access):</em>{' '}
                    <span className="font-semibold text-slate-900">ทุกคน (Anyone)</span> → กด Deploy
                    และอนุญาตสิทธิ์ จากนั้นคัดลอก <span className="font-semibold text-slate-900">URL เว็บแอป</span> (ลงท้ายด้วย <code className="font-mono">/exec</code>) มาวางด้านล่าง
                  </li>
                </ol>

                <p className="mt-2.5 rounded-lg border border-[#0F4C81]/15 bg-[#EFF5FB]/70 px-3 py-2 text-xs leading-relaxed text-[#0F4C81]">
                  หากเคยเชื่อมต่อแล้ว: นำโค้ดนี้ไปวางทับใน <span className="font-semibold">รหัส.gs</span> → บันทึก → กด{' '}
                  <span className="font-semibold">จัดการการทำให้ใช้งานได้ → แก้ไข (ไอคอนดินสอ) → เวอร์ชันใหม่ → ทำให้ใช้งานได้</span>{' '}
                  เพื่อเปิดใช้การจัดรูปแบบตารางอัตโนมัติ (ใช้ลิงก์เดิมได้ทันที)
                </p>

                <pre className="mt-3 max-h-40 overflow-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-700">
                  {APPS_SCRIPT_CODE}
                </pre>
              </div>
            )}

            <form onSubmit={handleConnectAppsScript} className="mt-4">
              <label className="block text-xs font-medium text-slate-700">
                <span className="mb-1.5 block">
                  {showScriptCode ? 'ขั้นตอนที่ 2: ' : ''}วางลิงก์ Google Apps Script Web App URL (ลงท้ายด้วย /exec)
                </span>
                <input
                  type="url"
                  value={scriptUrlInput}
                  onChange={(e) => setScriptUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                />
              </label>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0C3D68] disabled:opacity-50 whitespace-nowrap"
                >
                  {busyAction === 'connect-script' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Link2 className="h-4 w-4" />
                  )}
                  <span>{isAppsScriptConnected ? 'อัปเดตลิงก์เชื่อมต่อ' : 'เชื่อมต่อ Google Sheets'}</span>
                </button>

                {isValidAppsScriptUrl(scriptUrlInput) && (
                  <a
                    href={`${scriptUrlInput.trim()}${scriptUrlInput.includes('?') ? '&' : '?'}action=meta`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ExternalLink className="h-4 w-4 text-slate-500" />
                    <span>ทดสอบเปิดลิงก์</span>
                  </a>
                )}

                {sheetsConfig?.appsScriptUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      if (sheetsConfig.spreadsheetId && isOAuthReady) {
                        onUpdateSheetsConfig({
                          ...sheetsConfig,
                          mode: 'oauth',
                          appsScriptUrl: undefined,
                        });
                      } else {
                        onUpdateSheetsConfig(null);
                      }
                      setMetadata(null);
                      setScriptUrlInput('');
                      setShowScriptCode(true);
                      onNotify('ยกเลิกการเชื่อมต่อลิงก์ Apps Script แล้ว', 'info');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Unlink className="h-4 w-4" />
                    <span>ยกเลิกการเชื่อมต่อ</span>
                  </button>
                )}
              </div>
            </form>
          </section>
        </div>
      )}

      {/* MODE 2: Google Account (OAuth) — preserved unchanged */}
      {connMode === 'oauth' && !isOAuthReady && (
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
                    Google ไม่อนุญาตให้เข้าสู่ระบบจากหน้าต่างนี้ กรุณาเปิดด้วย Safari/Chrome หรือสลับไปแท็บ{' '}
                    <button
                      type="button"
                      onClick={() => setConnMode('appsScript')}
                      className="font-semibold underline"
                    >
                      Apps Script (ไม่ต้องล็อคอิน)
                    </button>
                  </p>
                </div>
              </div>
            </div>
          )}

          {authNotice && !isUnauthorizedDomain && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-left text-xs leading-relaxed text-amber-900">
              {authNotice}
            </div>
          )}

          {showDomainHelp && currentHostname && (
            <div
              className={`mt-4 rounded-lg border px-4 py-3 text-left text-xs leading-relaxed ${
                isUnauthorizedDomain
                  ? 'border-amber-200 bg-amber-50 text-amber-950'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <p className="font-medium">
                {isUnauthorizedDomain
                  ? `โดเมน "${currentHostname}" ยังไม่ได้รับอนุญาตให้เข้าสู่ระบบ Google`
                  : `การใช้งานบนโดเมน "${currentHostname}" ต้องอนุญาตโดเมนใน Firebase ก่อน`}
              </p>
              <p className="mt-1 opacity-90">
                สามารถสลับไปใช้แท็บ{' '}
                <button
                  type="button"
                  onClick={() => setConnMode('appsScript')}
                  className="font-semibold text-[#0F4C81] underline"
                >
                  Apps Script (ไม่ต้องล็อคอิน)
                </button>{' '}
                ได้ทันที หรือเพิ่มโดเมนนี้ใน Firebase Console → Authorized domains
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText(currentHostname, 'ชื่อโดเมน')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
                >
                  <Copy className="h-3 w-3" />
                  <span>คัดลอกชื่อโดเมน</span>
                </button>
                <a
                  href={firebaseAuthSettingsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0F4C81] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#0C3D68]"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>เปิดตั้งค่า Firebase</span>
                </a>
              </div>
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
      )}

      {connMode === 'oauth' && isOAuthReady && (
        <div className="space-y-5">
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
                  เข้าสู่ระบบด้วย <span className="font-medium text-slate-900">{user?.email || user?.displayName}</span> — วางลิงก์ (URL) หรือรหัส Spreadsheet ID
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
                {sheetsConfig?.spreadsheetId && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSheetsConfig(
                        sheetsConfig.appsScriptUrl
                          ? {
                              ...sheetsConfig,
                              mode: 'appsScript',
                              spreadsheetId: '',
                            }
                          : null
                      );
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

          {renderSyncPanel()}
        </div>
      )}
    </div>
  );
};
