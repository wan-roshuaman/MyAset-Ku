import * as XLSX from 'xlsx';
import {
  collection,
  doc,
  serverTimestamp,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  Asset,
  AssetStatus,
  Category,
  Family,
  MaintenanceRecord,
  Purchase,
  Reminder,
  ReminderPriority,
  ReminderStatus,
  UsageLog,
  UsageType,
  UserProfile,
} from '../types';
import { formatDateMY, toISODate, VALIDATION_LIMITS } from '../utils/formatters';
import { generateAssetCode } from './assetService';
import { calculateDaysBetween, generateCode } from './transactionService';

export interface ImportSummary {
  created: number;
  updated: number;
  skipped: number;
  warnings: string[];
}

export interface BulkAllModulesImportSummary {
  categories: ImportSummary;
  assets: ImportSummary;
  purchases: ImportSummary;
  maintenance: ImportSummary;
  usageLogs: ImportSummary;
  reminders: ImportSummary;
}

const VALID_ASSET_STATUSES: AssetStatus[] = [
  'Aktif',
  'Tidak aktif',
  'Dalam pembaikan',
  'Dilupuskan',
  'Diarkibkan',
];

const VALID_USAGE_TYPES: UsageType[] = ['GAS_LPG', 'KENDERAAN', 'PERALATAN', 'LAIN'];
const VALID_PRIORITIES: ReminderPriority[] = ['RENDAH', 'SEDERHANA', 'TINGGI'];
const VALID_REMINDER_STATUSES: ReminderStatus[] = ['BELUM_SELESAI', 'SELESAI', 'DITUNDA'];

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

function safeExcelValue(val: unknown): string | number {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function sanitizeRow(row: Record<string, unknown>): Record<string, string | number> {
  const clean: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(row)) {
    clean[key] = safeExcelValue(value);
  }
  return clean;
}

function buildSheet(rows: Array<Record<string, unknown>>, emptyLabel: string): XLSX.WorkSheet {
  if (rows.length === 0) {
    return XLSX.utils.json_to_sheet([{ Maklumat: emptyLabel }]);
  }
  const sanitized = rows.map(sanitizeRow);
  const ws = XLSX.utils.json_to_sheet(sanitized);
  const keys = Object.keys(sanitized[0]);
  ws['!cols'] = keys.map((k) => {
    const maxLen = Math.max(
      k.length + 2,
      ...sanitized.map((r) => String(r[k] ?? '').length + 2)
    );
    return { wch: Math.min(44, Math.max(12, maxLen)) };
  });
  return ws;
}

function normalizeColKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeRowKeys(raw: Record<string, unknown>): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    map[normalizeColKey(k)] = v;
  }
  return map;
}

function pickCell(row: Record<string, unknown>, ...aliases: string[]): unknown {
  for (const alias of aliases) {
    const k = normalizeColKey(alias);
    if (k in row && row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
      return row[k];
    }
  }
  return undefined;
}

function cleanText(val: unknown, maxLen: number): string {
  if (val === undefined || val === null) return '';
  let str = String(val).trim();
  if (str.startsWith("'")) str = str.slice(1).trim();
  if (str === '-' || str === '—') return '';
  return str.slice(0, maxLen);
}

function parseExcelNumber(val: unknown): number | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : undefined;
  }
  let str = String(val).trim();
  if (!str || str === '-' || str === '—') return undefined;
  if (str.startsWith("'")) str = str.slice(1).trim();
  str = str.replace(/rm/gi, '').replace(/km/gi, '').replace(/,/g, '').trim();
  const num = Number(str);
  return Number.isFinite(num) ? num : undefined;
}

function parseExcelDateToISO(val: unknown): string | undefined {
  if (val === undefined || val === null) return undefined;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? undefined : toISODate(val);
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 10000 && val < 150000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
    const ms = Math.round((val - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? undefined : toISODate(d);
  }

  let str = String(val).trim();
  if (!str || str === '-' || str === '—') return undefined;
  if (str.startsWith("'")) str = str.slice(1).trim();

  // ISO YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const day = Number(d);
    const mon = Number(m);
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsedDate = new Date(str);
  if (!Number.isNaN(parsedDate.getTime())) {
    return toISODate(parsedDate);
  }
  return undefined;
}

function sanitizeCode(raw: string, fallbackPrefix: string, maxLen = 24): string {
  const clean = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return clean || `${fallbackPrefix}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function sanitizeValidId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

async function commitBatchedOps(
  ops: Array<(batch: WriteBatch) => void>,
  operationPath: string
): Promise<void> {
  if (ops.length === 0) return;
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      ops.slice(i, i + CHUNK_SIZE).forEach((apply) => apply(batch));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, operationPath);
  }
}

async function readWorkbookFromFile(file: File): Promise<XLSX.WorkBook> {
  const buffer = await file.arrayBuffer();
  return XLSX.read(buffer, { type: 'array', cellDates: true });
}

function sheetToRows(ws: XLSX.WorkSheet | undefined): Array<Record<string, unknown>> {
  if (!ws) return [];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  return rawRows
    .map(normalizeRowKeys)
    .filter((row) => {
      // Skip placeholder "Maklumat: Tiada rekod..." sheet rows
      const keys = Object.keys(row);
      if (keys.length === 1 && keys[0] === 'maklumat') return false;
      return Object.values(row).some((v) => String(v ?? '').trim() !== '');
    });
}

function findMatchingSheet(wb: XLSX.WorkBook, candidates: string[]): XLSX.WorkSheet | undefined {
  const normCandidates = candidates.map(normalizeColKey);
  for (const name of wb.SheetNames) {
    const norm = normalizeColKey(name);
    if (normCandidates.includes(norm)) return wb.Sheets[name];
  }
  for (const name of wb.SheetNames) {
    const norm = normalizeColKey(name);
    if (normCandidates.some((c) => norm.includes(c) || c.includes(norm))) {
      return wb.Sheets[name];
    }
  }
  return undefined;
}

// ============================================================================
// ROW FORMATTERS FOR EACH OF THE 6 MODULES
// ============================================================================

export function buildCategoryRows(categories: Category[]): Array<Record<string, unknown>> {
  return categories.map((c) => ({
    'Kod Kategori': c.code,
    'Nama Kategori': c.name,
    Penerangan: c.description || '',
    Subkategori: (c.subcategories || []).join(', '),
    Susunan: c.sortOrder ?? 1,
    Status: c.isArchived ? 'Diarkibkan' : 'Aktif',
  }));
}

export function buildAssetRows(
  assets: Asset[],
  categories: Category[]
): Array<Record<string, unknown>> {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  return assets.map((a) => ({
    'Kod Aset': a.assetCode,
    'Nama Aset': a.name,
    Kategori: catMap.get(a.categoryId)?.name || a.categoryName || '',
    Subkategori: a.subcategory || '',
    Jenama: a.brand || '',
    Model: a.model || '',
    'No. Siri': a.serialNumber || '',
    'Tarikh Beli': a.purchaseDate ? formatDateMY(a.purchaseDate) : '',
    'Harga Beli (RM)': Number((a.purchasePrice || 0).toFixed(2)),
    'Mula Waranti': a.warrantyStartDate ? formatDateMY(a.warrantyStartDate) : '',
    'Tamat Waranti': a.warrantyExpiryDate ? formatDateMY(a.warrantyExpiryDate) : '',
    Pembekal: a.supplier || '',
    Lokasi: a.location || '',
    Pemilik: a.ownerName || '',
    Status: a.status,
    Penerangan: a.description || '',
    Catatan: a.notes || '',
  }));
}

export function buildPurchaseRows(
  purchases: Purchase[],
  categories: Category[],
  assets: Asset[]
): Array<Record<string, unknown>> {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  return purchases.map((p) => {
    const linkedAsset = p.assetId ? assetMap.get(p.assetId) : undefined;
    const catName =
      (p.categoryId && catMap.get(p.categoryId)) ||
      (linkedAsset?.categoryId && catMap.get(linkedAsset.categoryId)) ||
      '';
    return {
      'Kod Pembelian': p.purchaseCode,
      'Tarikh Pembelian': p.purchaseDate ? formatDateMY(p.purchaseDate) : '',
      'Nama Item': p.itemName,
      Kategori: catName,
      Subkategori: p.subcategory || '',
      'Kod Aset': linkedAsset?.assetCode || '',
      'Aset Berkaitan': linkedAsset?.name || '',
      Kuantiti: p.quantity,
      'Harga Seunit (RM)': Number((p.unitPrice || 0).toFixed(2)),
      'Jumlah Harga (RM)': Number((p.totalPrice || 0).toFixed(2)),
      Pembekal: p.supplier || '',
      'Kaedah Bayaran': p.paymentMethod || '',
      'Dibayar Oleh (ID Pengguna)': p.paidByUserId || '',
      'Waranti (Bulan)': p.warrantyMonths ?? '',
      'No. Resit': p.receiptNumber || '',
      'Pautan Resit': p.receiptUrl || '',
      Catatan: p.notes || '',
    };
  });
}

export function buildMaintenanceRows(
  records: MaintenanceRecord[],
  assets: Asset[]
): Array<Record<string, unknown>> {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  return records.map((m) => {
    const asset = assetMap.get(m.assetId);
    return {
      'Kod Servis': m.maintenanceCode,
      'Tarikh Servis': m.maintenanceDate ? formatDateMY(m.maintenanceDate) : '',
      'Kod Aset': asset?.assetCode || '',
      'Nama Aset': asset?.name || '',
      'Jenis Servis': m.maintenanceType,
      'Alat Ganti': m.partsReplaced || '',
      'Bengkel / Penyedia': m.serviceProvider || '',
      'Odometer (km)': m.odometer ?? '',
      'Servis Seterusnya': m.nextServiceDate ? formatDateMY(m.nextServiceDate) : '',
      'Odometer Seterusnya (km)': m.nextServiceOdometer ?? '',
      'Kos (RM)': Number((m.cost || 0).toFixed(2)),
      Keterangan: m.description || '',
      'Pautan Resit': m.receiptUrl || '',
      Catatan: m.notes || '',
    };
  });
}

export function buildUsageLogRows(
  logs: UsageLog[],
  assets: Asset[]
): Array<Record<string, unknown>> {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  return logs.map((u) => {
    const asset = assetMap.get(u.assetId);
    const dur =
      u.durationDays !== undefined && u.durationDays !== null
        ? u.durationDays
        : calculateDaysBetween(u.usageDate, u.replacedDate);
    return {
      'ID Rekod': u.id,
      'Tarikh Mula / Guna': u.usageDate ? formatDateMY(u.usageDate) : '',
      'Tarikh Ditukar': u.replacedDate ? formatDateMY(u.replacedDate) : '',
      'Tempoh (Hari)': dur ?? '',
      'Kod Aset': asset?.assetCode || (u.assetId === 'lpg_tong_gas_default' ? 'LPG_DEFAULT' : ''),
      'Nama Aset': asset?.name || (u.assetId === 'lpg_tong_gas_default' ? 'Tong Gas LPG' : ''),
      'Jenis Penggunaan': u.usageType,
      Kuantiti: u.quantity,
      Unit: u.unit,
      'Odometer (km)': u.odometer ?? '',
      'Kos (RM)': u.cost !== undefined && u.cost !== null ? Number(u.cost.toFixed(2)) : '',
      Catatan: u.notes || '',
    };
  });
}

export function buildReminderRows(
  reminders: Reminder[],
  assets: Asset[]
): Array<Record<string, unknown>> {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  return reminders.map((r) => {
    const asset = r.assetId ? assetMap.get(r.assetId) : undefined;
    return {
      'ID Rekod': r.id,
      Tajuk: r.title,
      'Kod Aset': asset?.assetCode || '',
      'Nama Aset': asset?.name || '',
      'Tarikh Akhir': r.dueDate ? formatDateMY(r.dueDate) : '',
      Keutamaan: r.priority,
      Status: r.status,
      Keterangan: r.description || '',
    };
  });
}

// ============================================================================
// SINGLE MODULE EXPORTS
// ============================================================================

export function exportCategoriesWorkbook(categories: Category[], familyName: string): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildCategoryRows(categories), 'Tiada kategori direkodkan.'),
    'Kategori Aset'
  );
  const safeFamily = familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'MyAsetKu';
  XLSX.writeFile(wb, `Kategori_Aset_${safeFamily}_${toISODate(new Date())}.xlsx`);
}

export function exportAssetsWorkbook(assets: Asset[], categories: Category[], familyName: string): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildAssetRows(assets, categories), 'Tiada rekod aset.'),
    'Pengurusan Aset'
  );
  const safeFamily = familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'MyAsetKu';
  XLSX.writeFile(wb, `Pengurusan_Aset_${safeFamily}_${toISODate(new Date())}.xlsx`);
}

export function exportPurchasesWorkbook(
  purchases: Purchase[],
  categories: Category[],
  assets: Asset[],
  familyName: string
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildPurchaseRows(purchases, categories, assets), 'Tiada rekod pembelian.'),
    'Rekod Pembelian'
  );
  const safeFamily = familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'MyAsetKu';
  XLSX.writeFile(wb, `Rekod_Pembelian_${safeFamily}_${toISODate(new Date())}.xlsx`);
}

export function exportMaintenanceWorkbook(
  records: MaintenanceRecord[],
  assets: Asset[],
  familyName: string
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildMaintenanceRows(records, assets), 'Tiada rekod servis & penyelenggaraan.'),
    'Servis & Penyelenggaraan'
  );
  const safeFamily = familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'MyAsetKu';
  XLSX.writeFile(wb, `Servis_Penyelenggaraan_${safeFamily}_${toISODate(new Date())}.xlsx`);
}

export function exportUsageLogsWorkbook(
  logs: UsageLog[],
  assets: Asset[],
  familyName: string
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildUsageLogRows(logs, assets), 'Tiada rekod penggunaan.'),
    'Rekod Penggunaan'
  );
  const safeFamily = familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'MyAsetKu';
  XLSX.writeFile(wb, `Rekod_Penggunaan_${safeFamily}_${toISODate(new Date())}.xlsx`);
}

export function exportRemindersWorkbook(
  reminders: Reminder[],
  assets: Asset[],
  familyName: string
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildReminderRows(reminders, assets), 'Tiada rekod peringatan.'),
    'Peringatan'
  );
  const safeFamily = familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'MyAsetKu';
  XLSX.writeFile(wb, `Peringatan_${safeFamily}_${toISODate(new Date())}.xlsx`);
}

// ============================================================================
// ALL 6 MODULES COMBINED WORKBOOK EXPORT (FOR SETTINGS PAGE)
// ============================================================================

export function exportAllModulesWorkbook(params: {
  familyName: string;
  categories: Category[];
  assets: Asset[];
  purchases: Purchase[];
  maintenance: MaintenanceRecord[];
  usageLogs: UsageLog[];
  reminders: Reminder[];
}): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildCategoryRows(params.categories), 'Tiada kategori direkodkan.'),
    'Kategori Aset'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildAssetRows(params.assets, params.categories), 'Tiada rekod aset.'),
    'Pengurusan Aset'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      buildPurchaseRows(params.purchases, params.categories, params.assets),
      'Tiada rekod pembelian.'
    ),
    'Rekod Pembelian'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      buildMaintenanceRows(params.maintenance, params.assets),
      'Tiada rekod servis & penyelenggaraan.'
    ),
    'Servis & Penyelenggaraan'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildUsageLogRows(params.usageLogs, params.assets), 'Tiada rekod penggunaan.'),
    'Rekod Penggunaan'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(buildReminderRows(params.reminders, params.assets), 'Tiada rekod peringatan.'),
    'Peringatan'
  );

  const safeFamily = params.familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'MyAsetKu';
  XLSX.writeFile(wb, `Semua_Data_MyAsetKu_${safeFamily}_${toISODate(new Date())}.xlsx`);
}

// ============================================================================
// IMPORT HELPERS (PER SHEET -> FIRESTORE WITH STRICT SCHEMA VALIDATION)
// ============================================================================

function resolveCategoryMatch(
  rawNameOrCode: string,
  categories: Category[]
): Category | undefined {
  const clean = rawNameOrCode.trim();
  if (!clean) return undefined;
  const lower = clean.toLowerCase();
  const upper = clean.toUpperCase();
  return (
    categories.find((c) => c.id === clean) ||
    categories.find((c) => c.code.toUpperCase() === upper) ||
    categories.find((c) => c.name.toLowerCase() === lower)
  );
}

function resolveAssetMatch(
  rawCode: string,
  rawName: string,
  assets: Asset[]
): Asset | undefined {
  const code = rawCode.trim().toLowerCase();
  const name = rawName.trim().toLowerCase();
  if (code) {
    const byCode = assets.find(
      (a) => a.assetCode.toLowerCase() === code || a.id.toLowerCase() === code
    );
    if (byCode) return byCode;
  }
  if (name) {
    return assets.find(
      (a) => a.name.toLowerCase() === name || a.assetCode.toLowerCase() === name
    );
  }
  return undefined;
}

async function importCategoryRows(
  rows: Array<Record<string, unknown>>,
  family: Family,
  actor: UserProfile,
  existingCategories: Category[]
): Promise<{ summary: ImportSummary; allCategories: Category[] }> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, warnings: [] };
  const mutableCats = [...existingCategories];
  const ops: Array<(batch: WriteBatch) => void> = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = idx + 2;
    const rawName = cleanText(
      pickCell(row, 'Nama Kategori', 'Nama', 'name', 'Kategori'),
      VALIDATION_LIMITS.categoryNameMax
    );
    if (rawName.length < 2) {
      summary.skipped++;
      summary.warnings.push(`Kategori baris ${rowNum}: Nama kategori tidak sah atau kosong.`);
      continue;
    }

    const rawCode = cleanText(pickCell(row, 'Kod Kategori', 'Kod', 'code'), 24);
    const derivedCode = sanitizeCode(rawCode || rawName, 'KAT', VALIDATION_LIMITS.categoryCodeMax);
    const desc = cleanText(
      pickCell(row, 'Penerangan', 'Keterangan', 'description'),
      VALIDATION_LIMITS.categoryDescMax
    );
    const rawSubs = cleanText(
      pickCell(row, 'Subkategori', 'subcategories', 'Sub Kategori'),
      2000
    );
    const parsedSubs = Array.from(
      new Set(
        rawSubs
          .split(/[,;\n]+/)
          .map((s) => s.trim().slice(0, 60))
          .filter(Boolean)
      )
    ).slice(0, VALIDATION_LIMITS.subcategoryMaxCount);

    const parsedOrder = parseExcelNumber(pickCell(row, 'Susunan', 'sortOrder', 'Urutan'));
    const sortOrder = Math.min(
      9999,
      Math.max(0, Math.round(parsedOrder ?? mutableCats.length + 1))
    );
    const statusRaw = cleanText(pickCell(row, 'Status', 'isArchived', 'Arkib'), 30).toLowerCase();
    const isArchived =
      statusRaw === 'diarkibkan' || statusRaw === 'arkib' || statusRaw === 'true' || statusRaw === 'ya';

    const matched =
      mutableCats.find((c) => c.code.toUpperCase() === derivedCode.toUpperCase()) ||
      mutableCats.find((c) => c.name.toLowerCase() === rawName.toLowerCase());

    if (matched) {
      const mergedSubs = parsedSubs.length > 0 ? parsedSubs : matched.subcategories;
      const updatePayload: Record<string, unknown> = {
        name: rawName,
        code: derivedCode,
        description: desc,
        subcategories: mergedSubs,
        sortOrder,
        isArchived,
        updatedAt: serverTimestamp(),
      };
      ops.push((b) => b.update(doc(db, 'categories', matched.id), updatePayload));
      matched.name = rawName;
      matched.code = derivedCode;
      matched.subcategories = mergedSubs;
      matched.isArchived = isArchived;
      summary.updated++;
    } else {
      const catId = generateId('cat');
      const newCat: Category = {
        id: catId,
        familyId: family.id,
        memberUids: family.memberUids,
        name: rawName,
        code: derivedCode,
        description: desc,
        icon: 'Folder',
        subcategories: parsedSubs,
        isArchived,
        sortOrder,
        createdBy: actor.uid,
      };
      ops.push((b) =>
        b.set(doc(db, 'categories', catId), {
          familyId: family.id,
          memberUids: family.memberUids,
          name: rawName,
          code: derivedCode,
          description: desc,
          icon: 'Folder',
          subcategories: parsedSubs,
          isArchived,
          sortOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor.uid,
        })
      );
      mutableCats.push(newCat);
      summary.created++;
    }
  }

  if (summary.created + summary.updated > 0) {
    ops.push((b) =>
      b.set(doc(db, 'auditLogs', generateId('log')), {
        familyId: family.id,
        superAdminUids: [family.ownerUid],
        actorUid: actor.uid,
        actorUserId: actor.userId,
        action: 'IMPORT_KATEGORI_EXCEL',
        targetCollection: 'categories',
        targetId: family.id,
        details: `Import Excel kategori: ${summary.created} baharu, ${summary.updated} dikemas kini.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      })
    );
    await commitBatchedOps(ops, 'categories');
  }

  return { summary, allCategories: mutableCats };
}

async function importAssetRows(
  rows: Array<Record<string, unknown>>,
  family: Family,
  actor: UserProfile,
  existingAssets: Asset[],
  existingCategories: Category[]
): Promise<{ summary: ImportSummary; allAssets: Asset[]; allCategories: Category[] }> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, warnings: [] };
  const mutableAssets = [...existingAssets];
  const mutableCats = [...existingCategories];
  const ops: Array<(batch: WriteBatch) => void> = [];
  const isAdmin = actor.role === 'SUPER_ADMIN' || actor.role === 'FAMILY_ADMIN';

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = idx + 2;

    const name = cleanText(
      pickCell(row, 'Nama Aset', 'Nama', 'name', 'Asset Name'),
      VALIDATION_LIMITS.assetNameMax
    );
    if (name.length < 2) {
      summary.skipped++;
      summary.warnings.push(`Aset baris ${rowNum}: Nama aset kosong atau kurang 2 aksara.`);
      continue;
    }

    const rawCat = cleanText(pickCell(row, 'Kategori', 'categoryName', 'category'), 60);
    let cat = rawCat ? resolveCategoryMatch(rawCat, mutableCats) : undefined;
    if (!cat && mutableCats.length > 0) {
      cat = mutableCats.find((c) => !c.isArchived) || mutableCats[0];
    }

    // If family has no category at all or named category does not exist, create one cleanly
    if (!cat) {
      const catName = rawCat.length >= 2 ? rawCat : 'Lain-lain';
      const catCode = sanitizeCode(catName, 'LAIN', 24);
      const newCatId = generateId('cat');
      cat = {
        id: newCatId,
        familyId: family.id,
        memberUids: family.memberUids,
        name: catName,
        code: catCode,
        description: 'Kategori dicipta automatik semasa import Excel.',
        icon: 'Folder',
        subcategories: [],
        isArchived: false,
        sortOrder: mutableCats.length + 1,
        createdBy: actor.uid,
      };
      ops.push((b) =>
        b.set(doc(db, 'categories', newCatId), {
          familyId: family.id,
          memberUids: family.memberUids,
          name: cat!.name,
          code: cat!.code,
          description: cat!.description,
          icon: 'Folder',
          subcategories: [],
          isArchived: false,
          sortOrder: cat!.sortOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor.uid,
        })
      );
      mutableCats.push(cat);
    }

    const rawCode = cleanText(pickCell(row, 'Kod Aset', 'assetCode', 'Kod'), 32);
    const rawStatus = cleanText(pickCell(row, 'Status', 'status'), 30);
    const status: AssetStatus =
      VALID_ASSET_STATUSES.find((s) => s.toLowerCase() === rawStatus.toLowerCase()) || 'Aktif';

    const price = Math.max(
      0,
      parseExcelNumber(pickCell(row, 'Harga Beli (RM)', 'Harga Beli', 'Harga (RM)', 'Harga', 'purchasePrice')) ?? 0
    );

    const subcategory = cleanText(pickCell(row, 'Subkategori', 'subcategory'), 60);
    const brand = cleanText(pickCell(row, 'Jenama', 'brand'), VALIDATION_LIMITS.assetBrandMax);
    const model = cleanText(pickCell(row, 'Model', 'model'), VALIDATION_LIMITS.assetModelMax);
    const serialNumber = cleanText(pickCell(row, 'No. Siri', 'No Siri', 'serialNumber'), VALIDATION_LIMITS.assetSerialMax);
    const purchaseDate = parseExcelDateToISO(pickCell(row, 'Tarikh Beli', 'Tarikh Pembelian', 'purchaseDate'));
    const warrantyStartDate = parseExcelDateToISO(pickCell(row, 'Mula Waranti', 'warrantyStartDate'));
    const warrantyExpiryDate = parseExcelDateToISO(pickCell(row, 'Tamat Waranti', 'warrantyExpiryDate'));
    const supplier = cleanText(pickCell(row, 'Pembekal', 'supplier'), VALIDATION_LIMITS.assetSupplierMax);
    const location = cleanText(pickCell(row, 'Lokasi', 'location'), VALIDATION_LIMITS.assetLocationMax);
    const ownerName = cleanText(pickCell(row, 'Pemilik', 'ownerName'), VALIDATION_LIMITS.assetOwnerMax);
    const description = cleanText(pickCell(row, 'Penerangan', 'description'), VALIDATION_LIMITS.assetDescMax);
    const notes = cleanText(pickCell(row, 'Catatan', 'notes'), VALIDATION_LIMITS.assetNotesMax);

    const existing = rawCode
      ? mutableAssets.find((a) => a.assetCode.toLowerCase() === rawCode.toLowerCase())
      : undefined;

    if (existing) {
      const canMemberUpdate =
        isAdmin ||
        (existing.status !== 'Diarkibkan' &&
          existing.status !== 'Dilupuskan' &&
          status !== 'Diarkibkan');
      if (!canMemberUpdate) {
        summary.skipped++;
        summary.warnings.push(`Aset baris ${rowNum} (${existing.assetCode}): Hanya pentadbir boleh mengemas kini aset diarkib/dilupuskan.`);
        continue;
      }
      const updatePayload: Record<string, unknown> = {
        name,
        categoryId: cat.id,
        categoryName: cat.name,
        purchasePrice: price,
        status,
        photoUrls: existing.photoUrls || [],
        updatedAt: serverTimestamp(),
      };
      if (subcategory) updatePayload.subcategory = subcategory;
      if (brand) updatePayload.brand = brand;
      if (model) updatePayload.model = model;
      if (serialNumber) updatePayload.serialNumber = serialNumber;
      if (purchaseDate) updatePayload.purchaseDate = purchaseDate;
      if (warrantyStartDate) updatePayload.warrantyStartDate = warrantyStartDate;
      if (warrantyExpiryDate) updatePayload.warrantyExpiryDate = warrantyExpiryDate;
      if (supplier) updatePayload.supplier = supplier;
      if (location) updatePayload.location = location;
      if (ownerName) updatePayload.ownerName = ownerName;
      if (description) updatePayload.description = description;
      if (notes) updatePayload.notes = notes;

      ops.push((b) => b.update(doc(db, 'assets', existing.id), updatePayload));
      existing.name = name;
      existing.categoryId = cat.id;
      existing.categoryName = cat.name;
      existing.status = status;
      summary.updated++;
    } else {
      const assetId = generateId('ast');
      const assetCode = rawCode.length >= 3 ? rawCode : generateAssetCode();
      const payload: Record<string, unknown> = {
        familyId: family.id,
        memberUids: family.memberUids,
        assetCode,
        name,
        categoryId: cat.id,
        categoryName: cat.name,
        purchasePrice: price,
        status,
        photoUrls: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      };
      if (subcategory) payload.subcategory = subcategory;
      if (brand) payload.brand = brand;
      if (model) payload.model = model;
      if (serialNumber) payload.serialNumber = serialNumber;
      if (purchaseDate) payload.purchaseDate = purchaseDate;
      if (warrantyStartDate) payload.warrantyStartDate = warrantyStartDate;
      if (warrantyExpiryDate) payload.warrantyExpiryDate = warrantyExpiryDate;
      if (supplier) payload.supplier = supplier;
      if (location) payload.location = location;
      if (ownerName) payload.ownerName = ownerName;
      if (description) payload.description = description;
      if (notes) payload.notes = notes;

      ops.push((b) => b.set(doc(db, 'assets', assetId), payload));
      mutableAssets.push({
        id: assetId,
        familyId: family.id,
        memberUids: family.memberUids,
        assetCode,
        name,
        categoryId: cat.id,
        categoryName: cat.name,
        purchasePrice: price,
        status,
        createdBy: actor.uid,
      });
      summary.created++;
    }
  }

  if (summary.created + summary.updated > 0) {
    ops.push((b) =>
      b.set(doc(db, 'auditLogs', generateId('log')), {
        familyId: family.id,
        superAdminUids: [family.ownerUid],
        actorUid: actor.uid,
        actorUserId: actor.userId,
        action: 'IMPORT_ASET_EXCEL',
        targetCollection: 'assets',
        targetId: family.id,
        details: `Import Excel aset: ${summary.created} baharu, ${summary.updated} dikemas kini.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      })
    );
    await commitBatchedOps(ops, 'assets');
  }

  return { summary, allAssets: mutableAssets, allCategories: mutableCats };
}

async function importPurchaseRows(
  rows: Array<Record<string, unknown>>,
  family: Family,
  actor: UserProfile,
  existingPurchases: Purchase[],
  categories: Category[],
  assets: Asset[]
): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, warnings: [] };
  const mutablePurchases = [...existingPurchases];
  const ops: Array<(batch: WriteBatch) => void> = [];
  const isAdmin = actor.role === 'SUPER_ADMIN' || actor.role === 'FAMILY_ADMIN';

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = idx + 2;

    const itemName = cleanText(
      pickCell(row, 'Nama Item', 'Item', 'itemName', 'Perkara'),
      120
    );
    if (itemName.length < 2) {
      summary.skipped++;
      summary.warnings.push(`Pembelian baris ${rowNum}: Nama item kosong atau kurang 2 aksara.`);
      continue;
    }

    const purchaseDate =
      parseExcelDateToISO(pickCell(row, 'Tarikh Pembelian', 'Tarikh', 'purchaseDate')) ||
      toISODate(new Date());
    const quantity = Math.max(
      1,
      Math.round(parseExcelNumber(pickCell(row, 'Kuantiti', 'Ktt', 'quantity')) ?? 1)
    );
    const parsedUnit = parseExcelNumber(
      pickCell(row, 'Harga Seunit (RM)', 'Harga Seunit', 'unitPrice')
    );
    const parsedTotal = parseExcelNumber(
      pickCell(row, 'Jumlah Harga (RM)', 'Jumlah (RM)', 'Jumlah', 'totalPrice')
    );
    const unitPrice = Math.max(
      0,
      parsedUnit ?? (parsedTotal !== undefined ? parsedTotal / quantity : 0)
    );
    const totalPrice = Math.max(0, parsedTotal ?? quantity * unitPrice);

    const rawCat = cleanText(pickCell(row, 'Kategori', 'category'), 60);
    const matchedCat = rawCat ? resolveCategoryMatch(rawCat, categories) : undefined;
    const subcategory = cleanText(pickCell(row, 'Subkategori', 'subcategory'), 60);
    const rawAssetCode = cleanText(pickCell(row, 'Kod Aset', 'assetCode'), 32);
    const rawAssetName = cleanText(pickCell(row, 'Aset Berkaitan', 'Nama Aset', 'assetName'), 120);
    const matchedAsset = resolveAssetMatch(rawAssetCode, rawAssetName, assets);

    const supplier = cleanText(pickCell(row, 'Pembekal', 'Kedai', 'supplier'), 100);
    const paymentMethod = cleanText(pickCell(row, 'Kaedah Bayaran', 'paymentMethod'), 40);
    const paidByUserId = cleanText(
      pickCell(row, 'Dibayar Oleh (ID Pengguna)', 'Dibayar Oleh', 'paidByUserId'),
      32
    );
    const warrantyMonths = parseExcelNumber(
      pickCell(row, 'Waranti (Bulan)', 'Tempoh Waranti', 'warrantyMonths')
    );
    const receiptNumber = cleanText(pickCell(row, 'No. Resit', 'Nombor Resit', 'receiptNumber'), 60);
    const receiptUrl = cleanText(pickCell(row, 'Pautan Resit', 'receiptUrl'), 500);
    const notes = cleanText(pickCell(row, 'Catatan', 'notes'), 500);
    const rawCode = cleanText(pickCell(row, 'Kod Pembelian', 'purchaseCode', 'Kod'), 32);

    const existing = rawCode
      ? mutablePurchases.find((p) => p.purchaseCode.toLowerCase() === rawCode.toLowerCase())
      : undefined;

    if (existing) {
      if (!isAdmin && existing.createdBy !== actor.uid) {
        summary.skipped++;
        summary.warnings.push(
          `Pembelian baris ${rowNum} (${existing.purchaseCode}): Anda tidak mempunyai kebenaran mengemas kini rekod pengguna lain.`
        );
        continue;
      }
      const updatePayload: Record<string, unknown> = {
        itemName,
        purchaseDate,
        quantity,
        unitPrice,
        totalPrice,
        updatedAt: serverTimestamp(),
      };
      if (matchedAsset) updatePayload.assetId = matchedAsset.id;
      if (matchedCat) updatePayload.categoryId = matchedCat.id;
      if (subcategory) updatePayload.subcategory = subcategory;
      if (supplier) updatePayload.supplier = supplier;
      if (paymentMethod) updatePayload.paymentMethod = paymentMethod;
      if (paidByUserId) updatePayload.paidByUserId = paidByUserId;
      if (warrantyMonths !== undefined && warrantyMonths >= 0) {
        updatePayload.warrantyMonths = warrantyMonths;
      }
      if (receiptNumber) updatePayload.receiptNumber = receiptNumber;
      if (receiptUrl) updatePayload.receiptUrl = receiptUrl;
      if (notes) updatePayload.notes = notes;

      ops.push((b) => b.update(doc(db, 'purchases', existing.id), updatePayload));
      summary.updated++;
    } else {
      const purchaseId = generateId('bli');
      const purchaseCode = rawCode.length >= 3 ? rawCode : generateCode('BLI');
      const payload: Record<string, unknown> = {
        familyId: family.id,
        memberUids: family.memberUids,
        purchaseCode,
        itemName,
        purchaseDate,
        quantity,
        unitPrice,
        totalPrice,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      };
      if (matchedAsset) payload.assetId = matchedAsset.id;
      if (matchedCat) payload.categoryId = matchedCat.id;
      if (subcategory) payload.subcategory = subcategory;
      if (supplier) payload.supplier = supplier;
      if (paymentMethod) payload.paymentMethod = paymentMethod;
      if (paidByUserId) payload.paidByUserId = paidByUserId;
      if (warrantyMonths !== undefined && warrantyMonths >= 0) {
        payload.warrantyMonths = warrantyMonths;
      }
      if (receiptNumber) payload.receiptNumber = receiptNumber;
      if (receiptUrl) payload.receiptUrl = receiptUrl;
      if (notes) payload.notes = notes;

      ops.push((b) => b.set(doc(db, 'purchases', purchaseId), payload));
      summary.created++;
    }
  }

  if (summary.created + summary.updated > 0) {
    ops.push((b) =>
      b.set(doc(db, 'auditLogs', generateId('log')), {
        familyId: family.id,
        superAdminUids: [family.ownerUid],
        actorUid: actor.uid,
        actorUserId: actor.userId,
        action: 'IMPORT_PEMBELIAN_EXCEL',
        targetCollection: 'purchases',
        targetId: family.id,
        details: `Import Excel pembelian: ${summary.created} baharu, ${summary.updated} dikemas kini.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      })
    );
    await commitBatchedOps(ops, 'purchases');
  }

  return summary;
}

async function importMaintenanceRows(
  rows: Array<Record<string, unknown>>,
  family: Family,
  actor: UserProfile,
  existingRecords: MaintenanceRecord[],
  assets: Asset[]
): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, warnings: [] };
  const ops: Array<(batch: WriteBatch) => void> = [];
  const isAdmin = actor.role === 'SUPER_ADMIN' || actor.role === 'FAMILY_ADMIN';

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = idx + 2;

    const rawAssetCode = cleanText(pickCell(row, 'Kod Aset', 'assetCode'), 32);
    const rawAssetName = cleanText(pickCell(row, 'Nama Aset', 'Aset', 'assetName'), 120);
    const matchedAsset = resolveAssetMatch(rawAssetCode, rawAssetName, assets);

    if (!matchedAsset) {
      summary.skipped++;
      summary.warnings.push(
        `Servis baris ${rowNum}: Aset "${rawAssetName || rawAssetCode || 'Tiada'}" tidak ditemui dalam senarai aset.`
      );
      continue;
    }

    const maintenanceType = cleanText(
      pickCell(row, 'Jenis Servis', 'maintenanceType', 'Servis'),
      60
    );
    if (maintenanceType.length < 2) {
      summary.skipped++;
      summary.warnings.push(`Servis baris ${rowNum}: Jenis servis kosong atau kurang 2 aksara.`);
      continue;
    }

    const maintenanceDate =
      parseExcelDateToISO(pickCell(row, 'Tarikh Servis', 'Tarikh', 'maintenanceDate')) ||
      toISODate(new Date());
    const cost = Math.max(0, parseExcelNumber(pickCell(row, 'Kos (RM)', 'Kos', 'cost')) ?? 0);
    const partsReplaced = cleanText(pickCell(row, 'Alat Ganti', 'partsReplaced'), 300);
    const serviceProvider = cleanText(
      pickCell(row, 'Bengkel / Penyedia', 'Bengkel', 'Penyedia Servis', 'serviceProvider'),
      100
    );
    const odometer = parseExcelNumber(pickCell(row, 'Odometer (km)', 'Odometer', 'odometer'));
    const nextServiceDate = parseExcelDateToISO(
      pickCell(row, 'Servis Seterusnya', 'Tarikh Servis Seterusnya', 'nextServiceDate')
    );
    const nextServiceOdometer = parseExcelNumber(
      pickCell(row, 'Odometer Seterusnya (km)', 'Odometer Seterusnya', 'nextServiceOdometer')
    );
    const description = cleanText(pickCell(row, 'Keterangan', 'Penerangan', 'description'), 500);
    const receiptUrl = cleanText(pickCell(row, 'Pautan Resit', 'receiptUrl'), 500);
    const notes = cleanText(pickCell(row, 'Catatan', 'notes'), 500);
    const rawCode = cleanText(pickCell(row, 'Kod Servis', 'maintenanceCode', 'Kod'), 32);

    const existing = rawCode
      ? existingRecords.find((m) => m.maintenanceCode.toLowerCase() === rawCode.toLowerCase())
      : undefined;

    if (existing && existing.assetId === matchedAsset.id) {
      if (!isAdmin && existing.createdBy !== actor.uid) {
        summary.skipped++;
        summary.warnings.push(
          `Servis baris ${rowNum} (${existing.maintenanceCode}): Tiada kebenaran mengemas kini rekod pengguna lain.`
        );
        continue;
      }
      const updatePayload: Record<string, unknown> = {
        maintenanceDate,
        maintenanceType,
        cost,
        updatedAt: serverTimestamp(),
      };
      if (description) updatePayload.description = description;
      if (partsReplaced) updatePayload.partsReplaced = partsReplaced;
      if (serviceProvider) updatePayload.serviceProvider = serviceProvider;
      if (odometer !== undefined && odometer >= 0) updatePayload.odometer = odometer;
      if (nextServiceDate) updatePayload.nextServiceDate = nextServiceDate;
      if (nextServiceOdometer !== undefined && nextServiceOdometer >= 0) {
        updatePayload.nextServiceOdometer = nextServiceOdometer;
      }
      if (receiptUrl) updatePayload.receiptUrl = receiptUrl;
      if (notes) updatePayload.notes = notes;

      ops.push((b) => b.update(doc(db, 'maintenance', existing.id), updatePayload));
      summary.updated++;
    } else {
      const maintenanceId = generateId('srv');
      const maintenanceCode = rawCode.length >= 3 && !existing ? rawCode : generateCode('SRV');
      const payload: Record<string, unknown> = {
        familyId: family.id,
        memberUids: family.memberUids,
        maintenanceCode,
        assetId: matchedAsset.id,
        maintenanceDate,
        maintenanceType,
        cost,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      };
      if (description) payload.description = description;
      if (partsReplaced) payload.partsReplaced = partsReplaced;
      if (serviceProvider) payload.serviceProvider = serviceProvider;
      if (odometer !== undefined && odometer >= 0) payload.odometer = odometer;
      if (nextServiceDate) payload.nextServiceDate = nextServiceDate;
      if (nextServiceOdometer !== undefined && nextServiceOdometer >= 0) {
        payload.nextServiceOdometer = nextServiceOdometer;
      }
      if (receiptUrl) payload.receiptUrl = receiptUrl;
      if (notes) payload.notes = notes;

      ops.push((b) => b.set(doc(db, 'maintenance', maintenanceId), payload));
      summary.created++;
    }
  }

  if (summary.created + summary.updated > 0) {
    ops.push((b) =>
      b.set(doc(db, 'auditLogs', generateId('log')), {
        familyId: family.id,
        superAdminUids: [family.ownerUid],
        actorUid: actor.uid,
        actorUserId: actor.userId,
        action: 'IMPORT_SERVIS_EXCEL',
        targetCollection: 'maintenance',
        targetId: family.id,
        details: `Import Excel servis: ${summary.created} baharu, ${summary.updated} dikemas kini.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      })
    );
    await commitBatchedOps(ops, 'maintenance');
  }

  return summary;
}

async function importUsageLogRows(
  rows: Array<Record<string, unknown>>,
  family: Family,
  actor: UserProfile,
  existingLogs: UsageLog[],
  assets: Asset[]
): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, warnings: [] };
  const ops: Array<(batch: WriteBatch) => void> = [];
  const isAdmin = actor.role === 'SUPER_ADMIN' || actor.role === 'FAMILY_ADMIN';

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = idx + 2;

    const rawUsageType = cleanText(
      pickCell(row, 'Jenis Penggunaan', 'Jenis', 'usageType'),
      30
    ).toUpperCase();
    let usageType: UsageType = 'LAIN';
    if (VALID_USAGE_TYPES.includes(rawUsageType as UsageType)) {
      usageType = rawUsageType as UsageType;
    } else if (rawUsageType.includes('GAS') || rawUsageType.includes('LPG')) {
      usageType = 'GAS_LPG';
    } else if (rawUsageType.includes('KENDERAAN') || rawUsageType.includes('MOTOR') || rawUsageType.includes('KERETA')) {
      usageType = 'KENDERAAN';
    } else if (rawUsageType.includes('PERALATAN') || rawUsageType.includes('ELEKTRIK')) {
      usageType = 'PERALATAN';
    }

    const rawAssetCode = cleanText(pickCell(row, 'Kod Aset', 'assetCode'), 32);
    const rawAssetName = cleanText(pickCell(row, 'Nama Aset', 'Aset', 'assetName'), 120);
    const matchedAsset = resolveAssetMatch(rawAssetCode, rawAssetName, assets);

    let resolvedAssetId = matchedAsset?.id;
    if (!resolvedAssetId && (usageType === 'GAS_LPG' || rawAssetCode === 'LPG_DEFAULT')) {
      resolvedAssetId = 'lpg_tong_gas_default';
    }

    if (!resolvedAssetId) {
      summary.skipped++;
      summary.warnings.push(
        `Penggunaan baris ${rowNum}: Aset "${rawAssetName || rawAssetCode || 'Tiada'}" tidak ditemui.`
      );
      continue;
    }

    const usageDate =
      parseExcelDateToISO(pickCell(row, 'Tarikh Mula / Guna', 'Tarikh Mula', 'Tarikh', 'usageDate')) ||
      toISODate(new Date());
    const replacedDate = parseExcelDateToISO(
      pickCell(row, 'Tarikh Ditukar', 'Tarikh Tamat', 'replacedDate')
    );
    const quantity = Math.max(0, parseExcelNumber(pickCell(row, 'Kuantiti', 'quantity')) ?? 1);
    const unit =
      cleanText(pickCell(row, 'Unit', 'unit'), 32) ||
      (usageType === 'GAS_LPG' ? 'Tong' : usageType === 'KENDERAAN' ? 'Kilometer (km)' : 'Unit');
    const cost = parseExcelNumber(pickCell(row, 'Kos (RM)', 'Kos', 'cost'));
    const odometer = parseExcelNumber(pickCell(row, 'Odometer (km)', 'Odometer', 'odometer'));
    const parsedDuration = parseExcelNumber(pickCell(row, 'Tempoh (Hari)', 'Tempoh', 'durationDays'));
    const durationDays =
      parsedDuration !== undefined && parsedDuration >= 0
        ? Math.round(parsedDuration)
        : calculateDaysBetween(usageDate, replacedDate);
    const notes = cleanText(pickCell(row, 'Catatan', 'notes'), 500);
    const rawId = sanitizeValidId(cleanText(pickCell(row, 'ID Rekod', 'id'), 128));

    const existing = rawId ? existingLogs.find((u) => u.id === rawId) : undefined;
    if (existing && existing.assetId === resolvedAssetId && existing.usageType === usageType) {
      if (!isAdmin && existing.createdBy !== actor.uid) {
        summary.skipped++;
        summary.warnings.push(`Penggunaan baris ${rowNum}: Tiada kebenaran mengemas kini rekod pengguna lain.`);
        continue;
      }
      const updatePayload: Record<string, unknown> = {
        usageDate,
        quantity,
        unit,
        updatedAt: serverTimestamp(),
      };
      if (replacedDate) updatePayload.replacedDate = replacedDate;
      if (cost !== undefined && cost >= 0) updatePayload.cost = cost;
      if (odometer !== undefined && odometer >= 0) updatePayload.odometer = odometer;
      if (durationDays !== undefined && durationDays >= 0) updatePayload.durationDays = durationDays;
      if (notes) updatePayload.notes = notes;

      ops.push((b) => b.update(doc(db, 'usageLogs', existing.id), updatePayload));
      summary.updated++;
    } else {
      const usageId = generateId('usg');
      const payload: Record<string, unknown> = {
        familyId: family.id,
        memberUids: family.memberUids,
        assetId: resolvedAssetId,
        usageType,
        usageDate,
        quantity,
        unit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      };
      if (replacedDate) payload.replacedDate = replacedDate;
      if (cost !== undefined && cost >= 0) payload.cost = cost;
      if (odometer !== undefined && odometer >= 0) payload.odometer = odometer;
      if (durationDays !== undefined && durationDays >= 0) payload.durationDays = durationDays;
      if (notes) payload.notes = notes;

      ops.push((b) => b.set(doc(db, 'usageLogs', usageId), payload));
      summary.created++;
    }
  }

  if (summary.created + summary.updated > 0) {
    ops.push((b) =>
      b.set(doc(db, 'auditLogs', generateId('log')), {
        familyId: family.id,
        superAdminUids: [family.ownerUid],
        actorUid: actor.uid,
        actorUserId: actor.userId,
        action: 'IMPORT_PENGGUNAAN_EXCEL',
        targetCollection: 'usageLogs',
        targetId: family.id,
        details: `Import Excel penggunaan: ${summary.created} baharu, ${summary.updated} dikemas kini.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      })
    );
    await commitBatchedOps(ops, 'usageLogs');
  }

  return summary;
}

async function importReminderRows(
  rows: Array<Record<string, unknown>>,
  family: Family,
  actor: UserProfile,
  existingReminders: Reminder[],
  assets: Asset[]
): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, warnings: [] };
  const ops: Array<(batch: WriteBatch) => void> = [];
  const isAdmin = actor.role === 'SUPER_ADMIN' || actor.role === 'FAMILY_ADMIN';

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = idx + 2;

    const title = cleanText(pickCell(row, 'Tajuk', 'Tajuk Peringatan', 'title'), 120);
    if (title.length < 2) {
      summary.skipped++;
      summary.warnings.push(`Peringatan baris ${rowNum}: Tajuk kosong atau kurang 2 aksara.`);
      continue;
    }

    const dueDate =
      parseExcelDateToISO(pickCell(row, 'Tarikh Akhir', 'Tarikh', 'dueDate')) ||
      toISODate(new Date());
    const rawPriority = cleanText(pickCell(row, 'Keutamaan', 'priority'), 20).toUpperCase();
    const priority: ReminderPriority =
      VALID_PRIORITIES.find((p) => p === rawPriority) ||
      (rawPriority.includes('TINGGI') ? 'TINGGI' : rawPriority.includes('RENDAH') ? 'RENDAH' : 'SEDERHANA');

    const rawStatus = cleanText(pickCell(row, 'Status', 'status'), 30).toUpperCase().replace(/\s+/g, '_');
    const status: ReminderStatus =
      VALID_REMINDER_STATUSES.find((s) => s === rawStatus) ||
      (rawStatus.includes('SELESAI') && !rawStatus.includes('BELUM')
        ? 'SELESAI'
        : rawStatus.includes('DITUNDA') || rawStatus.includes('TUNDA')
          ? 'DITUNDA'
          : 'BELUM_SELESAI');

    const description = cleanText(pickCell(row, 'Keterangan', 'Catatan', 'description'), 400);
    const rawAssetCode = cleanText(pickCell(row, 'Kod Aset', 'assetCode'), 32);
    const rawAssetName = cleanText(pickCell(row, 'Nama Aset', 'Aset', 'assetName'), 120);
    const matchedAsset = resolveAssetMatch(rawAssetCode, rawAssetName, assets);

    const rawId = sanitizeValidId(cleanText(pickCell(row, 'ID Rekod', 'id'), 128));
    const existing = rawId ? existingReminders.find((r) => r.id === rawId) : undefined;

    if (existing && isAdmin) {
      const updatePayload: Record<string, unknown> = {
        title,
        dueDate,
        priority,
        status,
        updatedAt: serverTimestamp(),
      };
      if (matchedAsset) updatePayload.assetId = matchedAsset.id;
      if (description) updatePayload.description = description;

      ops.push((b) => b.update(doc(db, 'reminders', existing.id), updatePayload));
      summary.updated++;
    } else {
      const remId = generateId('rem');
      const payload: Record<string, unknown> = {
        familyId: family.id,
        memberUids: family.memberUids,
        title,
        dueDate,
        priority,
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      };
      if (matchedAsset) payload.assetId = matchedAsset.id;
      if (description) payload.description = description;

      ops.push((b) => b.set(doc(db, 'reminders', remId), payload));
      summary.created++;
    }
  }

  if (summary.created + summary.updated > 0) {
    ops.push((b) =>
      b.set(doc(db, 'auditLogs', generateId('log')), {
        familyId: family.id,
        superAdminUids: [family.ownerUid],
        actorUid: actor.uid,
        actorUserId: actor.userId,
        action: 'IMPORT_PERINGATAN_EXCEL',
        targetCollection: 'reminders',
        targetId: family.id,
        details: `Import Excel peringatan: ${summary.created} baharu, ${summary.updated} dikemas kini.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      })
    );
    await commitBatchedOps(ops, 'reminders');
  }

  return summary;
}

// ============================================================================
// PUBLIC SINGLE-PAGE & ALL-IN-ONE IMPORT ENTRYPOINTS
// ============================================================================

export async function importCategoriesFromFile(
  file: File,
  family: Family,
  actor: UserProfile,
  existingCategories: Category[]
): Promise<ImportSummary> {
  const wb = await readWorkbookFromFile(file);
  const ws = findMatchingSheet(wb, ['Kategori Aset', 'Kategori']) || wb.Sheets[wb.SheetNames[0]];
  const rows = sheetToRows(ws);
  if (rows.length === 0) throw new Error('Fail Excel tidak mengandungi baris data kategori yang sah.');
  const { summary } = await importCategoryRows(rows, family, actor, existingCategories);
  return summary;
}

export async function importAssetsFromFile(
  file: File,
  family: Family,
  actor: UserProfile,
  existingAssets: Asset[],
  existingCategories: Category[]
): Promise<ImportSummary> {
  const wb = await readWorkbookFromFile(file);
  const ws = findMatchingSheet(wb, ['Pengurusan Aset', 'Inventori Aset', 'Aset']) || wb.Sheets[wb.SheetNames[0]];
  const rows = sheetToRows(ws);
  if (rows.length === 0) throw new Error('Fail Excel tidak mengandungi baris data aset yang sah.');
  const { summary } = await importAssetRows(rows, family, actor, existingAssets, existingCategories);
  return summary;
}

export async function importPurchasesFromFile(
  file: File,
  family: Family,
  actor: UserProfile,
  existingPurchases: Purchase[],
  categories: Category[],
  assets: Asset[]
): Promise<ImportSummary> {
  const wb = await readWorkbookFromFile(file);
  const ws = findMatchingSheet(wb, ['Rekod Pembelian', 'Pembelian']) || wb.Sheets[wb.SheetNames[0]];
  const rows = sheetToRows(ws);
  if (rows.length === 0) throw new Error('Fail Excel tidak mengandungi baris data pembelian yang sah.');
  return importPurchaseRows(rows, family, actor, existingPurchases, categories, assets);
}

export async function importMaintenanceFromFile(
  file: File,
  family: Family,
  actor: UserProfile,
  existingRecords: MaintenanceRecord[],
  assets: Asset[]
): Promise<ImportSummary> {
  const wb = await readWorkbookFromFile(file);
  const ws =
    findMatchingSheet(wb, ['Servis & Penyelenggaraan', 'Servis', 'Penyelenggaraan']) ||
    wb.Sheets[wb.SheetNames[0]];
  const rows = sheetToRows(ws);
  if (rows.length === 0) throw new Error('Fail Excel tidak mengandungi baris data servis yang sah.');
  return importMaintenanceRows(rows, family, actor, existingRecords, assets);
}

export async function importUsageLogsFromFile(
  file: File,
  family: Family,
  actor: UserProfile,
  existingLogs: UsageLog[],
  assets: Asset[]
): Promise<ImportSummary> {
  const wb = await readWorkbookFromFile(file);
  const ws =
    findMatchingSheet(wb, ['Rekod Penggunaan', 'Penggunaan & LPG', 'Penggunaan']) ||
    wb.Sheets[wb.SheetNames[0]];
  const rows = sheetToRows(ws);
  if (rows.length === 0) throw new Error('Fail Excel tidak mengandungi baris data penggunaan yang sah.');
  return importUsageLogRows(rows, family, actor, existingLogs, assets);
}

export async function importRemindersFromFile(
  file: File,
  family: Family,
  actor: UserProfile,
  existingReminders: Reminder[],
  assets: Asset[]
): Promise<ImportSummary> {
  const wb = await readWorkbookFromFile(file);
  const ws = findMatchingSheet(wb, ['Peringatan']) || wb.Sheets[wb.SheetNames[0]];
  const rows = sheetToRows(ws);
  if (rows.length === 0) throw new Error('Fail Excel tidak mengandungi baris data peringatan yang sah.');
  return importReminderRows(rows, family, actor, existingReminders, assets);
}

export async function importAllModulesFromFile(params: {
  file: File;
  family: Family;
  actor: UserProfile;
  existingCategories: Category[];
  existingAssets: Asset[];
  existingPurchases: Purchase[];
  existingMaintenance: MaintenanceRecord[];
  existingUsageLogs: UsageLog[];
  existingReminders: Reminder[];
}): Promise<BulkAllModulesImportSummary> {
  const wb = await readWorkbookFromFile(params.file);

  const catSheet = findMatchingSheet(wb, ['Kategori Aset', 'Kategori']);
  const assetSheet = findMatchingSheet(wb, ['Pengurusan Aset', 'Inventori Aset', 'Aset']);
  const purchaseSheet = findMatchingSheet(wb, ['Rekod Pembelian', 'Pembelian']);
  const maintSheet = findMatchingSheet(wb, ['Servis & Penyelenggaraan', 'Servis', 'Penyelenggaraan']);
  const usageSheet = findMatchingSheet(wb, ['Rekod Penggunaan', 'Penggunaan & LPG', 'Penggunaan']);
  const remSheet = findMatchingSheet(wb, ['Peringatan']);

  if (!catSheet && !assetSheet && !purchaseSheet && !maintSheet && !usageSheet && !remSheet) {
    throw new Error(
      'Tiada helaian (sheet) modul yang dikenali dalam fail Excel ini. Sila gunakan fail yang dimuat turun daripada MyAset-Ku.'
    );
  }

  let currentCategories = [...params.existingCategories];
  let currentAssets = [...params.existingAssets];

  const catRows = sheetToRows(catSheet);
  const catResult = catRows.length
    ? await importCategoryRows(catRows, params.family, params.actor, currentCategories)
    : { summary: { created: 0, updated: 0, skipped: 0, warnings: [] }, allCategories: currentCategories };
  currentCategories = catResult.allCategories;

  const assetRows = sheetToRows(assetSheet);
  const assetResult = assetRows.length
    ? await importAssetRows(assetRows, params.family, params.actor, currentAssets, currentCategories)
    : {
        summary: { created: 0, updated: 0, skipped: 0, warnings: [] },
        allAssets: currentAssets,
        allCategories: currentCategories,
      };
  currentAssets = assetResult.allAssets;
  currentCategories = assetResult.allCategories;

  const purchaseRows = sheetToRows(purchaseSheet);
  const purchaseSummary = purchaseRows.length
    ? await importPurchaseRows(
        purchaseRows,
        params.family,
        params.actor,
        params.existingPurchases,
        currentCategories,
        currentAssets
      )
    : { created: 0, updated: 0, skipped: 0, warnings: [] };

  const maintRows = sheetToRows(maintSheet);
  const maintSummary = maintRows.length
    ? await importMaintenanceRows(
        maintRows,
        params.family,
        params.actor,
        params.existingMaintenance,
        currentAssets
      )
    : { created: 0, updated: 0, skipped: 0, warnings: [] };

  const usageRows = sheetToRows(usageSheet);
  const usageSummary = usageRows.length
    ? await importUsageLogRows(
        usageRows,
        params.family,
        params.actor,
        params.existingUsageLogs,
        currentAssets
      )
    : { created: 0, updated: 0, skipped: 0, warnings: [] };

  const remRows = sheetToRows(remSheet);
  const remSummary = remRows.length
    ? await importReminderRows(
        remRows,
        params.family,
        params.actor,
        params.existingReminders,
        currentAssets
      )
    : { created: 0, updated: 0, skipped: 0, warnings: [] };

  return {
    categories: catResult.summary,
    assets: assetResult.summary,
    purchases: purchaseSummary,
    maintenance: maintSummary,
    usageLogs: usageSummary,
    reminders: remSummary,
  };
}

export function formatImportSummaryMessage(label: string, s: ImportSummary): string {
  const base = `Muat naik ${label} selesai: ${s.created} rekod baharu ditambah, ${s.updated} dikemas kini`;
  const skipPart = s.skipped > 0 ? `, ${s.skipped} dilangkau` : '';
  const warnPart = s.warnings.length > 0 ? ` (${s.warnings.slice(0, 2).join('; ')})` : '';
  return `${base}${skipPart}.${warnPart}`;
}
