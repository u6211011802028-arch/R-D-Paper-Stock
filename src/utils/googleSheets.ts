import {
  formatDateDmy,
  getTodayIsoDate,
  groupCatalogByCategory,
  parseDateToIso,
  sortCatalogItems,
} from '../data/initialData';
import { CatalogItem, MonthlySnapshot } from '../types/stock';
import { CsvImportResult, parseMonthlyStockCsv } from './csv';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const SHEETS_CONFIG_STORAGE_KEY = 'rd_paper_stock_sheets_config_v1';
export const HISTORY_TAB_TITLE = 'ประวัติรายเดือน';
export const CATALOG_TAB_TITLE = 'รายการกระดาษ';

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SheetTabMeta[];
}

export type SheetsConnectionMode = 'oauth' | 'appsScript';

export interface SavedSheetsConfig {
  mode?: SheetsConnectionMode;
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  selectedSheetTitle: string;
  appsScriptUrl?: string;
  lastSyncedAt?: string;
}

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

export function isValidAppsScriptUrl(input: string): boolean {
  const trimmed = input.trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec(\?.*)?$/.test(
    trimmed
  );
}

/**
 * Ready-to-paste Google Apps Script bound to the user's Google Sheet.
 * Enables direct read/write without OAuth popups or Firebase domain setup.
 */
export const APPS_SCRIPT_CODE = `// โค้ดเชื่อมต่อสต๊อกกระดาษ R&D กับ Google Sheets (ไม่ต้องล็อคอิน + จัดรูปแบบตารางอัตโนมัติ)
// วิธีใช้: วางโค้ดนี้ใน Extensions -> Apps Script -> บันทึก -> Deploy -> New deployment -> Web app
// (หากเคย Deploy แล้ว: กดจัดการการทำให้ใช้งานได้ -> แก้ไข -> เลือก "เวอร์ชันใหม่" -> ทำให้ใช้งานได้ เพื่อใช้ลิงก์เดิม)
// ตั้งค่า Execute as: Me และ Who has access: Anyone แล้วคัดลอกลิงก์ Web app URL (/exec) มาวางในแอป

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'meta';
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'read') {
      var sheetTitle = (e.parameter.sheet || '').trim();
      var sheet = sheetTitle ? ss.getSheetByName(sheetTitle) : ss.getSheets()[0];
      if (!sheet) {
        return jsonResponse({ ok: false, error: 'ไม่พบแท็บ "' + sheetTitle + '"' });
      }
      var lastRow = sheet.getLastRow();
      var lastCol = sheet.getLastColumn();
      var values = (lastRow > 0 && lastCol > 0)
        ? sheet.getRange(1, 1, lastRow, Math.min(lastCol, 10)).getDisplayValues()
        : [];
      return jsonResponse({ ok: true, sheetTitle: sheet.getName(), values: values });
    }

    return jsonResponse(buildMetaResponse(ss));
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) || '{}';
    var payload = JSON.parse(raw);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = payload.action || 'write';

    if (action === 'write') {
      var tabTitle = String(payload.sheetTitle || '').trim();
      if (!tabTitle) {
        return jsonResponse({ ok: false, error: 'กรุณาระบุชื่อแท็บปลายทาง' });
      }
      var values = Array.isArray(payload.values) ? payload.values : [];
      var sheet = ss.getSheetByName(tabTitle);
      if (!sheet) {
        sheet = ss.insertSheet(tabTitle);
      }
      var existingFilter = sheet.getFilter();
      if (existingFilter) existingFilter.remove();
      sheet.clearContents();
      if (values.length > 0) {
        var maxCols = 1;
        for (var i = 0; i < values.length; i++) {
          if (values[i].length > maxCols) maxCols = values[i].length;
        }
        var normalized = values.map(function (row) {
          var copy = row.slice();
          while (copy.length < maxCols) copy.push('');
          return copy;
        });
        sheet.getRange(1, 1, normalized.length, maxCols).setValues(normalized);
        SpreadsheetApp.flush();
        formatStockSheet(sheet, payload.format || '');
      }
      return jsonResponse(buildMetaResponse(ss));
    }

    if (action === 'format') {
      var targetTitle = String(payload.sheetTitle || '').trim();
      var targetSheet = targetTitle ? ss.getSheetByName(targetTitle) : ss.getSheets()[0];
      if (!targetSheet) {
        return jsonResponse({ ok: false, error: 'ไม่พบแท็บ "' + targetTitle + '"' });
      }
      formatStockSheet(targetSheet, payload.format || '');
      return jsonResponse(buildMetaResponse(ss));
    }

    if (action === 'delete') {
      var deleteTitle = String(payload.sheetTitle || '').trim();
      if (!deleteTitle) {
        return jsonResponse({ ok: false, error: 'กรุณาระบุชื่อแท็บที่ต้องการลบ' });
      }
      var deleteSheet = ss.getSheetByName(deleteTitle);
      if (deleteSheet && ss.getSheets().length > 1) {
        ss.deleteSheet(deleteSheet);
      }
      return jsonResponse(buildMetaResponse(ss));
    }

    return jsonResponse({ ok: false, error: 'ไม่รู้จักคำสั่ง: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message || err) });
  }
}

function formatStockSheet(sheet, formatHint) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return;

  var sampleCols = Math.min(Math.max(lastCol, 5), 10);
  var sampleRows = Math.min(lastRow, 3);
  var sample = sheet.getRange(1, 1, sampleRows, sampleCols).getDisplayValues();
  var firstRowJoined = (sample[0] || []).join(' ');

  if (formatHint === 'catalog' || (formatHint !== 'daily' && formatHint !== 'history' && firstRowJoined.indexOf('รหัสอ้างอิง') !== -1)) {
    formatCatalogSheet(sheet, lastRow);
    return;
  }

  var isHistory = formatHint === 'history' || (
    formatHint !== 'daily' &&
    lastCol >= 7 &&
    (firstRowJoined.indexOf('เดือน') !== -1 || firstRowJoined.indexOf('หมวดหมู่') !== -1)
  );

  if (isHistory) {
    formatHistorySheet(sheet, lastRow);
  } else {
    formatDailyStockSheet(sheet, lastRow, Math.max(lastCol, 5));
  }
}

function formatDailyStockSheet(sheet, lastRow, rawLastCol) {
  var numCols = 5;
  var maxCols = sheet.getMaxColumns();
  if (maxCols < numCols) {
    sheet.insertColumnsAfter(maxCols, numCols - maxCols);
  }

  var existingFilter = sheet.getFilter();
  if (existingFilter) existingFilter.remove();

  var cleanCols = Math.min(Math.max(rawLastCol, numCols), sheet.getMaxColumns());
  var cleanRange = sheet.getRange(1, 1, lastRow, cleanCols);
  cleanRange.breakApart();
  cleanRange.clearFormat();
  sheet.clearConditionalFormatRules();

  var fullRange = sheet.getRange(1, 1, lastRow, numCols);
  var rawValues = fullRange.getValues();
  var dispValues = fullRange.getDisplayValues();

  // Detect title & header rows safely (supports tabs with or without row 1 title)
  var row0A = String(dispValues[0][0] || '').trim();
  var row1A = lastRow > 1 ? String(dispValues[1][0] || '').trim() : '';
  var headerRowIdx = 1;
  var titleRowIdx = 0;
  if (row0A.indexOf('รหัส') !== -1) {
    titleRowIdx = -1;
    headerRowIdx = 0;
  } else if (row1A.indexOf('รหัส') !== -1) {
    titleRowIdx = 0;
    headerRowIdx = 1;
  }

  var bg = [];
  var fc = [];
  var fw = [];
  var fs = [];
  var ha = [];
  var nf = [];

  for (var r = 0; r < lastRow; r++) {
    bg.push(['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF']);
    fc.push(['#0F172A', '#0F172A', '#0F172A', '#0F172A', '#334155']);
    fw.push(['normal', 'normal', 'normal', 'normal', 'normal']);
    fs.push([10, 10, 10, 10, 9]);
    ha.push(['left', 'right', 'right', 'right', 'left']);
    nf.push(['@', '#,##0', '#,##0', '#,##0', '@']);
  }

  var mergeRows = [];
  var footerMergeRows = [];
  var totalRowIdx = -1;
  var firstItemRowIdx = -1;
  var lastItemRowIdx = -1;
  var zebraIdx = 0;

  for (var i = 0; i < lastRow; i++) {
    var colA = String(dispValues[i][0] || '').trim();
    var colB = String(dispValues[i][1] || '').trim();
    var colC = String(dispValues[i][2] || '').trim();
    var colD = String(dispValues[i][3] || '').trim();
    var colE = String(dispValues[i][4] || '').trim();
    var allEmpty = !colA && !colB && !colC && !colD && !colE;

    if (i === titleRowIdx) {
      for (var c0 = 0; c0 < numCols; c0++) {
        bg[i][c0] = '#0F4C81';
        fc[i][c0] = '#FFFFFF';
        fw[i][c0] = 'bold';
        fs[i][c0] = 14;
        ha[i][c0] = 'center';
        nf[i][c0] = '@';
      }
      mergeRows.push(i + 1);
      continue;
    }

    if (i === headerRowIdx) {
      for (var c1 = 0; c1 < numCols; c1++) {
        bg[i][c1] = '#1E4F7A';
        fc[i][c1] = '#FFFFFF';
        fw[i][c1] = 'bold';
        fs[i][c1] = 11;
        ha[i][c1] = (c1 === 0 || c1 === 4) ? 'left' : 'center';
        nf[i][c1] = '@';
      }
      continue;
    }

    if (allEmpty) {
      nf[i] = ['@', '@', '@', '@', '@'];
      continue;
    }

    if (colA.indexOf('รวมทั้งสิ้น') !== -1 || colA === 'รวมทั้งหมด' || colA === 'รวม') {
      totalRowIdx = i;
      for (var c2 = 0; c2 < numCols; c2++) {
        bg[i][c2] = '#E2E8F0';
        fc[i][c2] = '#0F172A';
        fw[i][c2] = 'bold';
        fs[i][c2] = 11;
        ha[i][c2] = c2 === 0 ? 'left' : (c2 === 4 ? 'left' : 'right');
      }
      continue;
    }

    if (colA.indexOf('ข้อมูล ณ วันที่') !== -1 || colA.indexOf('วันที่') === 0) {
      for (var c3 = 0; c3 < numCols; c3++) {
        bg[i][c3] = '#F1F5F9';
        fc[i][c3] = c3 === 1 ? '#0F4C81' : '#475569';
        fw[i][c3] = 'bold';
        fs[i][c3] = 10;
        ha[i][c3] = 'left';
        nf[i][c3] = c3 === 1 ? 'dd-mm-yyyy' : '@';
      }
      footerMergeRows.push(i + 1);
      continue;
    }

    // Category banner row (only col A has text)
    if (colA && !colB && !colC && !colD && !colE) {
      for (var c4 = 0; c4 < numCols; c4++) {
        bg[i][c4] = '#EFF5FB';
        fc[i][c4] = '#0F4C81';
        fw[i][c4] = 'bold';
        fs[i][c4] = 10;
        ha[i][c4] = 'left';
        nf[i][c4] = '@';
      }
      mergeRows.push(i + 1);
      zebraIdx = 0;
      continue;
    }

    // Regular stock item row
    if (firstItemRowIdx === -1) firstItemRowIdx = i;
    lastItemRowIdx = i;
    var rowFill = (zebraIdx % 2 === 1) ? '#F8FAFC' : '#FFFFFF';
    zebraIdx++;
    for (var c5 = 0; c5 < numCols; c5++) {
      bg[i][c5] = rowFill;
    }
    fw[i][3] = 'bold';
    fs[i][4] = 9;

    // Emphasize low/zero remaining and orders statically in case viewer doesn't trigger CF
    var remVal = parseNumericCell(rawValues[i][1], dispValues[i][1]);
    var ordVal = parseNumericCell(rawValues[i][2], dispValues[i][2]);
    if (remVal !== null) {
      if (remVal === 0) {
        bg[i][1] = '#FEE2E2';
        fc[i][1] = '#B91C1C';
        fw[i][1] = 'bold';
      } else if (remVal > 0 && remVal <= 2) {
        bg[i][1] = '#FEF3C7';
        fc[i][1] = '#92400E';
        fw[i][1] = 'bold';
      }
    }
    if (ordVal !== null && ordVal > 0) {
      bg[i][2] = '#E0F2FE';
      fc[i][2] = '#0F4C81';
      fw[i][2] = 'bold';
    }
  }

  fullRange
    .setFontFamily('Sarabun')
    .setVerticalAlignment('middle')
    .setBackgrounds(bg)
    .setFontColors(fc)
    .setFontWeights(fw)
    .setFontSizes(fs)
    .setHorizontalAlignments(ha)
    .setNumberFormats(nf);

  // Wrap notes column
  sheet.getRange(1, 5, lastRow, 1).setWrap(true);

  // Apply merges for title, categories, and date footer value
  for (var m = 0; m < mergeRows.length; m++) {
    sheet.getRange(mergeRows[m], 1, 1, numCols).merge();
  }
  for (var fm = 0; fm < footerMergeRows.length; fm++) {
    sheet.getRange(footerMergeRows[fm], 2, 1, numCols - 1).merge();
  }

  // Borders: crisp light grid on main table
  var tableStartRow = (titleRowIdx >= 0 ? titleRowIdx : headerRowIdx) + 1;
  var tableEndRow = totalRowIdx >= 0 ? totalRowIdx + 1 : lastRow;
  if (tableEndRow >= tableStartRow) {
    sheet.getRange(tableStartRow, 1, tableEndRow - tableStartRow + 1, numCols).setBorder(
      true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID
    );
  }
  if (totalRowIdx >= 0) {
    sheet.getRange(totalRowIdx + 1, 1, 1, numCols).setBorder(
      true, null, true, null, null, null, '#0F4C81', SpreadsheetApp.BorderStyle.SOLID
    );
  }
  for (var fr = 0; fr < footerMergeRows.length; fr++) {
    sheet.getRange(footerMergeRows[fr], 1, 1, numCols).setBorder(
      true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID
    );
  }

  // Live conditional formatting so manual edits in Sheets auto-highlight
  if (firstItemRowIdx >= 0 && lastItemRowIdx >= firstItemRowIdx) {
    var cfStart = firstItemRowIdx + 1;
    var cfRows = lastItemRowIdx - firstItemRowIdx + 1;
    var remRange = sheet.getRange(cfStart, 2, cfRows, 1);
    var ordRange = sheet.getRange(cfStart, 3, cfRows, 1);
    var rules = [
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=AND(ISNUMBER(B' + cfStart + '),B' + cfStart + '=0)')
        .setBackground('#FEE2E2')
        .setFontColor('#B91C1C')
        .setBold(true)
        .setRanges([remRange])
        .build(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=AND(ISNUMBER(B' + cfStart + '),B' + cfStart + '>0,B' + cfStart + '<=2)')
        .setBackground('#FEF3C7')
        .setFontColor('#92400E')
        .setBold(true)
        .setRanges([remRange])
        .build(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=AND(ISNUMBER(C' + cfStart + '),C' + cfStart + '>0)')
        .setBackground('#E0F2FE')
        .setFontColor('#0F4C81')
        .setBold(true)
        .setRanges([ordRange])
        .build()
    ];
    sheet.setConditionalFormatRules(rules);
  }

  // Freeze title + header rows & comfortable dimensions
  sheet.setFrozenRows(headerRowIdx + 1);
  if (titleRowIdx >= 0) sheet.setRowHeight(titleRowIdx + 1, 38);
  sheet.setRowHeight(headerRowIdx + 1, 32);
  for (var rh = headerRowIdx + 2; rh <= lastRow; rh++) {
    var idx0 = rh - 1;
    if (mergeRows.indexOf(rh) !== -1) {
      sheet.setRowHeight(rh, 28);
    } else if (idx0 === totalRowIdx) {
      sheet.setRowHeight(rh, 30);
    } else if (footerMergeRows.indexOf(rh) !== -1) {
      sheet.setRowHeight(rh, 26);
    } else {
      sheet.setRowHeight(rh, 25);
    }
  }

  var widths = [255, 105, 105, 105, 280];
  for (var w = 0; w < widths.length; w++) {
    sheet.setColumnWidth(w + 1, widths[w]);
  }
  sheet.setTabColor('#0F4C81');
}

function formatHistorySheet(sheet, lastRow) {
  var numCols = 10;
  var maxCols = sheet.getMaxColumns();
  if (maxCols < numCols) {
    sheet.insertColumnsAfter(maxCols, numCols - maxCols);
  }

  var existingFilter = sheet.getFilter();
  if (existingFilter) existingFilter.remove();

  var fullRange = sheet.getRange(1, 1, lastRow, numCols);
  fullRange.breakApart();
  fullRange.clearFormat();
  sheet.clearConditionalFormatRules();

  var bg = [];
  var fc = [];
  var fw = [];
  var fs = [];
  var ha = [];
  var nf = [];

  for (var r = 0; r < lastRow; r++) {
    if (r === 0) {
      bg.push(['#0F4C81', '#0F4C81', '#0F4C81', '#0F4C81', '#0F4C81', '#0F4C81', '#0F4C81', '#0F4C81', '#0F4C81', '#0F4C81']);
      fc.push(['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF']);
      fw.push(['bold', 'bold', 'bold', 'bold', 'bold', 'bold', 'bold', 'bold', 'bold', 'bold']);
      fs.push([11, 11, 11, 11, 11, 11, 11, 11, 11, 11]);
      ha.push(['center', 'center', 'left', 'left', 'left', 'center', 'center', 'center', 'center', 'left']);
      nf.push(['@', '@', '@', '@', '@', '@', '@', '@', '@', '@']);
    } else {
      var fill = (r % 2 === 0) ? '#F8FAFC' : '#FFFFFF';
      bg.push([fill, fill, fill, fill, fill, fill, fill, fill, fill, fill]);
      fc.push(['#334155', '#0F4C81', '#0F4C81', '#0F172A', '#334155', '#475569', '#0F172A', '#0F172A', '#0F172A', '#334155']);
      fw.push(['normal', 'normal', 'normal', 'bold', 'normal', 'normal', 'normal', 'normal', 'bold', 'normal']);
      fs.push([10, 10, 10, 10, 10, 10, 10, 10, 10, 9]);
      ha.push(['center', 'center', 'left', 'left', 'left', 'center', 'right', 'right', 'right', 'left']);
      nf.push(['@', 'dd-mm-yyyy', '@', '@', '@', '@', '#,##0', '#,##0', '#,##0', '@']);
    }
  }

  fullRange
    .setFontFamily('Sarabun')
    .setVerticalAlignment('middle')
    .setBackgrounds(bg)
    .setFontColors(fc)
    .setFontWeights(fw)
    .setFontSizes(fs)
    .setHorizontalAlignments(ha)
    .setNumberFormats(nf)
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);

  sheet.getRange(1, 10, lastRow, 1).setWrap(true);
  sheet.getRange(1, 1, lastRow, numCols).createFilter();
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 32);

  if (lastRow >= 2) {
    var remRange = sheet.getRange(2, 7, lastRow - 1, 1);
    var ordRange = sheet.getRange(2, 8, lastRow - 1, 1);
    sheet.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=AND(ISNUMBER(G2),G2=0)')
        .setBackground('#FEE2E2')
        .setFontColor('#B91C1C')
        .setBold(true)
        .setRanges([remRange])
        .build(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=AND(ISNUMBER(G2),G2>0,G2<=2)')
        .setBackground('#FEF3C7')
        .setFontColor('#92400E')
        .setBold(true)
        .setRanges([remRange])
        .build(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=AND(ISNUMBER(H2),H2>0)')
        .setBackground('#E0F2FE')
        .setFontColor('#0F4C81')
        .setBold(true)
        .setRanges([ordRange])
        .build()
    ]);
  }

  var widths = [95, 115, 155, 185, 260, 80, 90, 90, 90, 240];
  for (var w = 0; w < widths.length; w++) {
    sheet.setColumnWidth(w + 1, widths[w]);
  }
  sheet.setTabColor('#0E7490');
}

function formatCatalogSheet(sheet, lastRow) {
  var numCols = 8;
  var maxCols = sheet.getMaxColumns();
  if (maxCols < numCols) {
    sheet.insertColumnsAfter(maxCols, numCols - maxCols);
  }

  var existingFilter = sheet.getFilter();
  if (existingFilter) existingFilter.remove();

  var fullRange = sheet.getRange(1, 1, lastRow, numCols);
  fullRange.breakApart();
  fullRange.clearFormat();

  var bg = [];
  var fc = [];
  var fw = [];
  var ha = [];
  for (var r = 0; r < lastRow; r++) {
    if (r === 0) {
      bg.push(['#334155', '#334155', '#334155', '#334155', '#334155', '#334155', '#334155', '#334155']);
      fc.push(['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF']);
      fw.push(['bold', 'bold', 'bold', 'bold', 'bold', 'bold', 'bold', 'bold']);
      ha.push(['left', 'left', 'left', 'left', 'center', 'center', 'center', 'center']);
    } else {
      var fill = (r % 2 === 0) ? '#F8FAFC' : '#FFFFFF';
      bg.push([fill, fill, fill, fill, fill, fill, fill, fill]);
      fc.push(['#64748B', '#0F4C81', '#0F172A', '#334155', '#475569', '#0F172A', '#475569', '#334155']);
      fw.push(['normal', 'normal', 'bold', 'normal', 'normal', 'normal', 'normal', 'normal']);
      ha.push(['left', 'left', 'left', 'left', 'center', 'right', 'right', 'center']);
    }
  }

  fullRange
    .setFontFamily('Sarabun')
    .setFontSize(10)
    .setVerticalAlignment('middle')
    .setBackgrounds(bg)
    .setFontColors(fc)
    .setFontWeights(fw)
    .setHorizontalAlignments(ha)
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);

  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 30);
  var widths = [170, 175, 190, 260, 80, 95, 70, 100];
  for (var w = 0; w < widths.length; w++) {
    sheet.setColumnWidth(w + 1, widths[w]);
  }
  sheet.setTabColor('#475569');
}

function parseNumericCell(raw, disp) {
  if (typeof raw === 'number' && !isNaN(raw)) return raw;
  var cleaned = String(disp || '').replace(/,/g, '').trim();
  if (!cleaned || !/^-?\\d+(\\.\\d+)?$/.test(cleaned)) return null;
  var num = Number(cleaned);
  return isNaN(num) ? null : num;
}

function buildMetaResponse(ss) {
  return {
    ok: true,
    spreadsheetId: ss.getId(),
    title: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    sheets: ss.getSheets().map(function (s) {
      return {
        sheetId: s.getSheetId(),
        title: s.getName(),
        rowCount: s.getMaxRows(),
        columnCount: s.getMaxColumns()
      };
    })
  };
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;

export function buildShareableSyncUrl(scriptUrl: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('sheets', scriptUrl.trim());
  return url.toString();
}

function consumeSheetsUrlFromLocation(): string | null {
  try {
    const url = new URL(window.location.href);
    const param = url.searchParams.get('sheets')?.trim() || '';
    if (!param || !isValidAppsScriptUrl(param)) return null;
    url.searchParams.delete('sheets');
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', clean || '/');
    return param;
  } catch {
    return null;
  }
}

export function loadSheetsConfig(): SavedSheetsConfig | null {
  try {
    // Allow zero-login cross-device setup via ?sheets=<appsScriptUrl>
    const urlOverride = consumeSheetsUrlFromLocation();
    if (urlOverride) {
      const config: SavedSheetsConfig = {
        mode: 'appsScript',
        spreadsheetId: '',
        spreadsheetTitle: 'Google Sheets',
        spreadsheetUrl: '',
        selectedSheetTitle: '',
        appsScriptUrl: urlOverride,
      };
      saveSheetsConfig(config);
      return config;
    }

    const raw = window.localStorage.getItem(SHEETS_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSheetsConfig>;
    const hasOAuthId =
      typeof parsed.spreadsheetId === 'string' && parsed.spreadsheetId.length > 0;
    const hasScriptUrl =
      typeof parsed.appsScriptUrl === 'string' &&
      isValidAppsScriptUrl(parsed.appsScriptUrl);

    if (!hasOAuthId && !hasScriptUrl) {
      return null;
    }

    return {
      mode: parsed.mode || (hasScriptUrl ? 'appsScript' : 'oauth'),
      spreadsheetId: parsed.spreadsheetId || '',
      spreadsheetTitle: parsed.spreadsheetTitle || 'Google Sheets',
      spreadsheetUrl:
        parsed.spreadsheetUrl ||
        (parsed.spreadsheetId
          ? `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId}/edit`
          : ''),
      selectedSheetTitle: parsed.selectedSheetTitle || '',
      appsScriptUrl: hasScriptUrl ? parsed.appsScriptUrl : undefined,
      lastSyncedAt: parsed.lastSyncedAt,
    };
  } catch {
    return null;
  }
}

export function saveSheetsConfig(config: SavedSheetsConfig | null): void {
  try {
    if (!config) {
      window.localStorage.removeItem(SHEETS_CONFIG_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SHEETS_CONFIG_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Accepts either a full Google Sheets URL or a bare spreadsheet ID.
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

function escapeSheetTitleForRange(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `ไม่สามารถเชื่อมต่อ Google Sheets ได้ (HTTP ${res.status})`;
    try {
      const errBody = (await res.json()) as {
        error?: { message?: string; status?: string };
      };
      if (res.status === 401) {
        message = 'เซสชันการเชื่อมต่อหมดอายุ กรุณาเข้าสู่ระบบ Google อีกครั้ง';
      } else if (res.status === 403) {
        message =
          'บัญชีนี้ไม่มีสิทธิ์เข้าถึงหรือแก้ไขไฟล์ Google Sheets นี้ กรุณาตรวจสอบสิทธิ์การแชร์ไฟล์';
      } else if (res.status === 404) {
        message = 'ไม่พบไฟล์ Google Sheets นี้ กรุณาตรวจสอบลิงก์หรือรหัสไฟล์';
      } else if (errBody?.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // Keep fallback message
    }
    throw new SheetsApiError(message, res.status);
  }

  return (await res.json()) as T;
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const fields = 'spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title,gridProperties))';
  const data = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=${encodeURIComponent(fields)}`, accessToken);

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Google Sheets',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: (data.sheets ?? []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title ?? 'Sheet1',
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties?.gridProperties?.columnCount ?? 26,
    })),
  };
}

/**
 * Converts a single month snapshot into rows matching the exact R&D CSV layout,
 * with live Google Sheets formulas in the "รวม" column.
 */
export function buildMonthlySheetValues(
  snapshot: MonthlySnapshot,
  catalog: CatalogItem[]
): Array<Array<string | number>> {
  const relevantItems = sortCatalogItems(catalog).filter(
    (item) => item.active || Boolean(snapshot.rows[item.id])
  );
  const groups = groupCatalogByCategory(relevantItems);

  const values: Array<Array<string | number>> = [
    ['สต๊อกกระดาษ R&D', '', '', '', ''],
    ['รหัสสินค้าภายใน', 'คงเหลือ', 'สั่งเพิ่ม', 'รวม', 'หมายเหตุ'],
  ];

  const dataRowIndices: number[] = [];

  for (const group of groups) {
    values.push([group.category, '', '', '', '']);
    for (const item of group.items) {
      const row = snapshot.rows[item.id];
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      const note = row?.note ?? '';
      const rowNum = values.length + 1;
      dataRowIndices.push(rowNum);
      values.push([item.skuCode, rem, ord, `=B${rowNum}+C${rowNum}`, note]);
    }
  }

  if (dataRowIndices.length > 0) {
    const sumFormula = (col: string) =>
      `=${dataRowIndices.map((n) => `${col}${n}`).join('+')}`;
    values.push([
      'รวมทั้งสิ้น',
      sumFormula('B'),
      sumFormula('C'),
      sumFormula('D'),
      '',
    ]);
  } else {
    values.push(['รวมทั้งสิ้น', 0, 0, 0, '']);
  }

  values.push(['', '', '', '', '']);
  values.push(['ข้อมูล ณ วันที่', formatDateDmy(snapshot.asOfDate), '', '', '']);

  return values;
}

/**
 * Builds a flattened multi-month table for the "ประวัติรายเดือน" tab.
 */
export function buildAllMonthsSheetValues(
  snapshots: Record<string, MonthlySnapshot>,
  catalog: CatalogItem[]
): Array<Array<string | number>> {
  const sortedKeys = Object.keys(snapshots).sort((a, b) => {
    const dateA = snapshots[a]?.asOfDate || a;
    const dateB = snapshots[b]?.asOfDate || b;
    return dateA.localeCompare(dateB) || a.localeCompare(b);
  });
  const sortedCatalog = sortCatalogItems(catalog);

  const values: Array<Array<string | number>> = [
    [
      'เดือน',
      'ข้อมูล ณ วันที่',
      'หมวดหมู่',
      'รหัสสินค้าภายใน',
      'รายละเอียด',
      'หน่วย',
      'คงเหลือ',
      'สั่งเพิ่ม',
      'รวม',
      'หมายเหตุ',
    ],
  ];

  for (const dateKey of sortedKeys) {
    const snap = snapshots[dateKey];
    for (const item of sortedCatalog) {
      const row = snap.rows[item.id];
      if (!item.active && !row) continue;
      const rem = row ? Math.max(0, Number(row.remaining) || 0) : 0;
      const ord = row ? Math.max(0, Number(row.orderMore) || 0) : 0;
      const rowNum = values.length + 1;
      values.push([
        snap.monthKey || dateKey.slice(0, 7),
        formatDateDmy(snap.asOfDate || dateKey),
        item.category,
        item.skuCode,
        item.description,
        item.unit,
        rem,
        ord,
        `=G${rowNum}+H${rowNum}`,
        row?.note ?? '',
      ]);
    }
  }

  return values;
}

async function ensureSheetTabExists(
  spreadsheetId: string,
  tabTitle: string,
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const meta = await fetchSpreadsheetMetadata(spreadsheetId, accessToken);
  if (meta.sheets.some((s) => s.title === tabTitle)) {
    return meta;
  }

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: tabTitle,
              },
            },
          },
        ],
      }),
    }
  );

  return fetchSpreadsheetMetadata(spreadsheetId, accessToken);
}

async function clearAndWriteValues(
  spreadsheetId: string,
  tabTitle: string,
  values: Array<Array<string | number>>,
  lastCol: string,
  accessToken: string
): Promise<void> {
  const clearRange = `${escapeSheetTitleForRange(tabTitle)}!A1:${lastCol}500`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(clearRange)}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );

  const writeRange = `${escapeSheetTitleForRange(tabTitle)}!A1:${lastCol}${values.length}`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: writeRange,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );
}

/**
 * Creates a brand-new "สต๊อกกระดาษ R&D" Google Sheet and populates both the
 * latest-month formatted sheet and the flattened multi-month history tab.
 */
export async function createStockSpreadsheet(
  title: string,
  latestSnapshot: MonthlySnapshot | undefined,
  allSnapshots: Record<string, MonthlySnapshot>,
  catalog: CatalogItem[],
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const latestTabName = 'สต๊อกล่าสุด';
  const historyTabName = 'ประวัติรายเดือน';

  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: latestTabName } },
        { properties: { title: historyTabName } },
      ],
    }),
  });

  if (latestSnapshot) {
    const latestValues = buildMonthlySheetValues(latestSnapshot, catalog);
    await clearAndWriteValues(
      created.spreadsheetId,
      latestTabName,
      latestValues,
      'E',
      accessToken
    );
  }

  const historyValues = buildAllMonthsSheetValues(allSnapshots, catalog);
  await clearAndWriteValues(
    created.spreadsheetId,
    historyTabName,
    historyValues,
    'J',
    accessToken
  );

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || title,
    spreadsheetUrl:
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    sheets: (created.sheets ?? []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title ?? latestTabName,
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties?.gridProperties?.columnCount ?? 26,
    })),
  };
}

export async function writeMonthToSheet(
  spreadsheetId: string,
  tabTitle: string,
  snapshot: MonthlySnapshot,
  catalog: CatalogItem[],
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const meta = await ensureSheetTabExists(spreadsheetId, tabTitle, accessToken);
  const values = buildMonthlySheetValues(snapshot, catalog);
  await clearAndWriteValues(spreadsheetId, tabTitle, values, 'E', accessToken);
  return meta;
}

export async function writeAllMonthsToSheet(
  spreadsheetId: string,
  tabTitle: string,
  snapshots: Record<string, MonthlySnapshot>,
  catalog: CatalogItem[],
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const meta = await ensureSheetTabExists(spreadsheetId, tabTitle, accessToken);
  const values = buildAllMonthsSheetValues(snapshots, catalog);
  await clearAndWriteValues(spreadsheetId, tabTitle, values, 'J', accessToken);
  return meta;
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export async function readMonthFromSheet(
  spreadsheetId: string,
  tabTitle: string,
  catalog: CatalogItem[],
  fallbackMonthKey: string,
  accessToken: string
): Promise<CsvImportResult | { error: string }> {
  const range = `${escapeSheetTitleForRange(tabTitle)}!A1:F300`;
  const data = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
    accessToken
  );

  const rows = data.values ?? [];
  if (rows.length < 2) {
    return {
      error: `แท็บ "${tabTitle}" ยังไม่มีข้อมูลสต๊อกในรูปแบบที่อ่านได้`,
    };
  }

  const csvText = rows
    .map((r) => [0, 1, 2, 3, 4].map((i) => escapeCsvCell(String(r[i] ?? ''))).join(','))
    .join('\r\n');

  return parseMonthlyStockCsv(csvText, catalog, fallbackMonthKey);
}

/**
 * Apps Script Web App transport (no login / no OAuth required).
 * Uses text/plain POST body to avoid CORS preflight rejection by Apps Script.
 */
async function appsScriptRequest<T>(
  scriptUrl: string,
  init?: RequestInit
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(scriptUrl, {
      ...init,
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
    });
  } catch {
    throw new SheetsApiError(
      'ไม่สามารถติดต่อลิงก์ Apps Script ได้ (CORS/สิทธิ์เข้าถึง) กรุณาลองกด “ทดสอบเปิดลิงก์” เพื่อดูข้อความจาก Google — มักเกิดจากยังไม่กดอนุญาตสิทธิ์, ใช้ลิงก์ Deployment เก่า, หรือเปิดในเบราว์เซอร์ที่บล็อกการเชื่อมต่อข้ามเว็บ',
      0
    );
  }

  if (!res.ok) {
    throw new SheetsApiError(
      `ลิงก์ Apps Script ตอบกลับผิดพลาด (HTTP ${res.status}) กรุณาตรวจสอบการ Deploy และตั้งค่าเป็น “ทุกคน (Anyone)”`,
      res.status
    );
  }

  const text = await res.text();
  let json: { ok?: boolean; error?: string } & T;
  try {
    json = JSON.parse(text) as { ok?: boolean; error?: string } & T;
  } catch {
    throw new SheetsApiError(
      'ลิงก์ Apps Script ไม่ได้ส่งกลับข้อมูลที่ถูกต้อง กรุณาตรวจสอบว่าวางลิงก์ที่ลงท้ายด้วย /exec และเลือกผู้มีสิทธิ์เข้าถึงเป็น “ทุกคน (Anyone)”',
      res.status
    );
  }

  if (json.ok === false) {
    throw new SheetsApiError(
      json.error || 'เกิดข้อผิดพลาดใน Google Apps Script',
      400
    );
  }

  return json;
}

export async function fetchMetadataViaAppsScript(
  scriptUrl: string
): Promise<SpreadsheetMetadata> {
  const url = `${scriptUrl.trim()}${scriptUrl.includes('?') ? '&' : '?'}action=meta&t=${Date.now()}`;
  const data = await appsScriptRequest<{
    spreadsheetId: string;
    title: string;
    spreadsheetUrl: string;
    sheets: SheetTabMeta[];
  }>(url, { method: 'GET' });

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.title || 'Google Sheets',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: Array.isArray(data.sheets) ? data.sheets : [],
  };
}

export async function writeMonthViaAppsScript(
  scriptUrl: string,
  tabTitle: string,
  snapshot: MonthlySnapshot,
  catalog: CatalogItem[]
): Promise<SpreadsheetMetadata> {
  const values = buildMonthlySheetValues(snapshot, catalog);
  const data = await appsScriptRequest<{
    spreadsheetId: string;
    title: string;
    spreadsheetUrl: string;
    sheets: SheetTabMeta[];
  }>(scriptUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'write',
      sheetTitle: tabTitle,
      format: 'daily',
      values,
    }),
  });

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.title || 'Google Sheets',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: Array.isArray(data.sheets) ? data.sheets : [],
  };
}

export async function writeAllMonthsViaAppsScript(
  scriptUrl: string,
  tabTitle: string,
  snapshots: Record<string, MonthlySnapshot>,
  catalog: CatalogItem[]
): Promise<SpreadsheetMetadata> {
  const values = buildAllMonthsSheetValues(snapshots, catalog);
  const data = await appsScriptRequest<{
    spreadsheetId: string;
    title: string;
    spreadsheetUrl: string;
    sheets: SheetTabMeta[];
  }>(scriptUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'write',
      sheetTitle: tabTitle,
      format: 'history',
      values,
    }),
  });

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.title || 'Google Sheets',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: Array.isArray(data.sheets) ? data.sheets : [],
  };
}

export async function formatSheetViaAppsScript(
  scriptUrl: string,
  tabTitle: string
): Promise<SpreadsheetMetadata> {
  const data = await appsScriptRequest<{
    spreadsheetId: string;
    title: string;
    spreadsheetUrl: string;
    sheets: SheetTabMeta[];
  }>(scriptUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'format', sheetTitle: tabTitle }),
  });

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.title || 'Google Sheets',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: Array.isArray(data.sheets) ? data.sheets : [],
  };
}

export async function readMonthViaAppsScript(
  scriptUrl: string,
  tabTitle: string,
  catalog: CatalogItem[],
  fallbackDateKey: string
): Promise<CsvImportResult | { error: string }> {
  const sep = scriptUrl.includes('?') ? '&' : '?';
  const url = `${scriptUrl.trim()}${sep}action=read&sheet=${encodeURIComponent(tabTitle)}&t=${Date.now()}`;
  const data = await appsScriptRequest<{ values?: string[][] }>(url, {
    method: 'GET',
  });

  const rows = data.values ?? [];
  if (rows.length < 2) {
    return {
      error: `แท็บ "${tabTitle}" ยังไม่มีข้อมูลสต๊อกในรูปแบบที่อ่านได้`,
    };
  }

  const csvText = rows
    .map((r) => [0, 1, 2, 3, 4].map((i) => escapeCsvCell(String(r[i] ?? ''))).join(','))
    .join('\r\n');

  return parseMonthlyStockCsv(csvText, catalog, fallbackDateKey);
}

export function buildCatalogSheetValues(
  catalog: CatalogItem[]
): Array<Array<string | number>> {
  const sorted = sortCatalogItems(catalog);
  const rows: Array<Array<string | number>> = [
    [
      'รหัสอ้างอิง',
      'หมวดหมู่',
      'รหัสสินค้าภายใน',
      'รายละเอียด',
      'หน่วย',
      'เกณฑ์เตือน',
      'ลำดับ',
      'สถานะ',
    ],
  ];
  for (const item of sorted) {
    rows.push([
      item.id,
      item.category,
      item.skuCode,
      item.description,
      item.unit,
      Math.max(0, Number(item.lowStockThreshold) || 0),
      Math.max(0, Number(item.sortOrder) || 0),
      item.active ? 'ใช้งาน' : 'เก็บถาวร',
    ]);
  }
  return rows;
}

export function parseCatalogSheetRows(rawRows: string[][]): CatalogItem[] | null {
  if (rawRows.length < 2) return null;
  const header = (rawRows[0] ?? []).join(' ');
  if (!header.includes('รหัสอ้างอิง') && !header.includes('รหัสสินค้า')) {
    return null;
  }

  const items: CatalogItem[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < rawRows.length; i += 1) {
    const row = rawRows[i] ?? [];
    const id = String(row[0] ?? '').trim();
    const category = String(row[1] ?? '').trim();
    const skuCode = String(row[2] ?? '').trim();
    if (!id || !skuCode || seen.has(id)) continue;
    seen.add(id);
    const description = String(row[3] ?? '').trim() || `${category} ${skuCode}`.trim();
    const unit = String(row[4] ?? '').trim() || 'แพ็ค';
    const lowStockThreshold = Math.max(0, Math.floor(Number(String(row[5] ?? '').replace(/,/g, '')) || 2));
    const sortOrder = Math.max(0, Math.floor(Number(String(row[6] ?? '').replace(/,/g, '')) || i));
    const statusStr = String(row[7] ?? '').trim();
    const active = statusStr !== 'เก็บถาวร' && statusStr.toLowerCase() !== 'archived';
    items.push({
      id,
      category: category || 'ทั่วไป',
      skuCode,
      description,
      unit,
      lowStockThreshold,
      sortOrder,
      active,
    });
  }
  return items.length > 0 ? sortCatalogItems(items) : null;
}

export async function writeCatalogToSheets(
  config: SavedSheetsConfig,
  catalog: CatalogItem[],
  accessToken?: string | null
): Promise<void> {
  const values = buildCatalogSheetValues(catalog);
  const useAppsScript =
    Boolean(config.appsScriptUrl) &&
    (config.mode === 'appsScript' || !accessToken || !config.spreadsheetId);

  if (useAppsScript && config.appsScriptUrl) {
    await appsScriptRequest(config.appsScriptUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'write',
        sheetTitle: CATALOG_TAB_TITLE,
        format: 'catalog',
        values,
      }),
    });
    return;
  }

  if (accessToken && config.spreadsheetId) {
    await ensureSheetTabExists(config.spreadsheetId, CATALOG_TAB_TITLE, accessToken);
    await clearAndWriteValues(
      config.spreadsheetId,
      CATALOG_TAB_TITLE,
      values,
      'H',
      accessToken
    );
  }
}

export async function deleteSheetTabFromSheets(
  config: SavedSheetsConfig,
  tabTitle: string,
  accessToken?: string | null
): Promise<boolean> {
  const useAppsScript =
    Boolean(config.appsScriptUrl) &&
    (config.mode === 'appsScript' || !accessToken || !config.spreadsheetId);

  if (useAppsScript && config.appsScriptUrl) {
    try {
      await appsScriptRequest(config.appsScriptUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'delete', sheetTitle: tabTitle }),
      });
      return true;
    } catch {
      return false;
    }
  }

  if (accessToken && config.spreadsheetId) {
    try {
      const meta = await fetchSpreadsheetMetadata(config.spreadsheetId, accessToken);
      const target = meta.sheets.find((s) => s.title === tabTitle);
      if (!target || meta.sheets.length <= 1) return false;
      await sheetsFetch(
        `${SHEETS_API_BASE}/${encodeURIComponent(config.spreadsheetId)}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [{ deleteSheet: { sheetId: target.sheetId } }],
          }),
        }
      );
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export interface SyncAllTabsResult {
  metadata: SpreadsheetMetadata;
  catalogFromSheets: CatalogItem[] | null;
  snapshots: MonthlySnapshot[];
  newCatalogItems: CatalogItem[];
  skippedTabs: string[];
  failedTabs: Array<{ title: string; error: string }>;
}

/**
 * Fetches spreadsheet metadata, loads the authoritative "รายการกระดาษ" catalog tab
 * if present, and imports all daily stock tabs into the app.
 */
export async function syncAllDailyTabsFromSheets(
  config: SavedSheetsConfig,
  currentCatalog: CatalogItem[],
  accessToken?: string | null
): Promise<SyncAllTabsResult> {
  const useAppsScript =
    Boolean(config.appsScriptUrl) &&
    (config.mode === 'appsScript' || !accessToken || !config.spreadsheetId);

  if (!useAppsScript && (!accessToken || !config.spreadsheetId)) {
    throw new SheetsApiError('ยังไม่ได้เชื่อมต่อ Google Sheets', 401);
  }

  const metadata =
    useAppsScript && config.appsScriptUrl
      ? await fetchMetadataViaAppsScript(config.appsScriptUrl)
      : await fetchSpreadsheetMetadata(config.spreadsheetId, accessToken as string);

  let catalogFromSheets: CatalogItem[] | null = null;
  const hasCatalogTab = metadata.sheets.some((s) => s.title.trim() === CATALOG_TAB_TITLE);
  if (hasCatalogTab) {
    try {
      if (useAppsScript && config.appsScriptUrl) {
        const sep = config.appsScriptUrl.includes('?') ? '&' : '?';
        const url = `${config.appsScriptUrl.trim()}${sep}action=read&sheet=${encodeURIComponent(CATALOG_TAB_TITLE)}&t=${Date.now()}`;
        const data = await appsScriptRequest<{ values?: string[][] }>(url, {
          method: 'GET',
        });
        catalogFromSheets = parseCatalogSheetRows(data.values ?? []);
      } else if (accessToken) {
        const range = `${escapeSheetTitleForRange(CATALOG_TAB_TITLE)}!A1:H500`;
        const data = await sheetsFetch<{ values?: string[][] }>(
          `${SHEETS_API_BASE}/${encodeURIComponent(metadata.spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
          accessToken
        );
        catalogFromSheets = parseCatalogSheetRows(data.values ?? []);
      }
    } catch {
      // Non-fatal: fall back to current catalog if catalog tab couldn't be read
    }
  }

  const runningCatalog: CatalogItem[] = catalogFromSheets
    ? [...catalogFromSheets]
    : [...currentCatalog];
  const newCatalogItems: CatalogItem[] = [];
  const snapshots: MonthlySnapshot[] = [];
  const skippedTabs: string[] = [];
  const failedTabs: Array<{ title: string; error: string }> = [];

  for (const tab of metadata.sheets) {
    const title = tab.title.trim();
    if (!title || title === HISTORY_TAB_TITLE || title === CATALOG_TAB_TITLE) {
      if (title) skippedTabs.push(title);
      continue;
    }

    const fallbackDateKey = parseDateToIso(title) || getTodayIsoDate();
    try {
      const parsed =
        useAppsScript && config.appsScriptUrl
          ? await readMonthViaAppsScript(
              config.appsScriptUrl,
              title,
              runningCatalog,
              fallbackDateKey
            )
          : await readMonthFromSheet(
              metadata.spreadsheetId,
              title,
              runningCatalog,
              fallbackDateKey,
              accessToken as string
            );

      if ('error' in parsed) {
        skippedTabs.push(title);
        continue;
      }

      if (parsed.newCatalogItems.length > 0) {
        runningCatalog.push(...parsed.newCatalogItems);
        newCatalogItems.push(...parsed.newCatalogItems);
      }

      snapshots.push({
        monthKey: parsed.asOfDate.slice(0, 7),
        asOfDate: parsed.asOfDate,
        updatedAt: new Date().toISOString(),
        rows: parsed.rows,
      });
    } catch (err) {
      failedTabs.push({
        title,
        error: err instanceof Error ? err.message : 'อ่านแท็บไม่สำเร็จ',
      });
    }
  }

  return {
    metadata,
    catalogFromSheets,
    snapshots,
    newCatalogItems,
    skippedTabs,
    failedTabs,
  };
}
