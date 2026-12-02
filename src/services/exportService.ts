import * as XLSX from 'xlsx';
import type {
  Asset,
  Category,
  MaintenanceRecord,
  Purchase,
  Reminder,
  UsageLog,
} from '../types';
import { formatDateMY, toISODate } from '../utils/formatters';
import { calculateDaysBetween } from './transactionService';

function safeExcelValue(val: unknown): string | number {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const str = String(val);
  // Prevent CSV/Excel formula injection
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
    return { wch: Math.min(42, Math.max(12, maxLen)) };
  });
  return ws;
}

export interface MonthlySummaryExportRow {
  Bulan: string;
  BilanganPembelian: number;
  JumlahPembelianRM: number;
  BilanganServis: number;
  KosServisRM: number;
  KosGasLpgRM: number;
  JumlahKeseluruhanRM: number;
}

export function exportFullFamilyWorkbook(params: {
  familyName: string;
  periodLabel: string;
  monthlySummary: MonthlySummaryExportRow[];
  assets: Asset[];
  categories: Category[];
  purchases: Purchase[];
  maintenance: MaintenanceRecord[];
  usageLogs: UsageLog[];
  reminders: Reminder[];
}): void {
  const catMap = new Map(params.categories.map((c) => [c.id, c.name]));
  const assetMap = new Map(params.assets.map((a) => [a.id, a]));

  const wb = XLSX.utils.book_new();

  // 1. Ringkasan Bulanan
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      params.monthlySummary.map((m) => ({
        Bulan: m.Bulan,
        'Bil. Pembelian': m.BilanganPembelian,
        'Pembelian (RM)': Number(m.JumlahPembelianRM.toFixed(2)),
        'Bil. Servis': m.BilanganServis,
        'Servis (RM)': Number(m.KosServisRM.toFixed(2)),
        'Gas LPG (RM)': Number(m.KosGasLpgRM.toFixed(2)),
        'Jumlah Keseluruhan (RM)': Number(m.JumlahKeseluruhanRM.toFixed(2)),
      })),
      'Tiada data ringkasan bulanan dalam julat dipilih.'
    ),
    'Ringkasan Bulanan'
  );

  // 2. Inventori Aset
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      params.assets.map((a) => ({
        'Kod Aset': a.assetCode,
        'Nama Aset': a.name,
        Kategori: catMap.get(a.categoryId) || a.categoryName || '-',
        Subkategori: a.subcategory || '-',
        Jenama: a.brand || '-',
        Model: a.model || '-',
        'No. Siri': a.serialNumber || '-',
        'Tarikh Beli': formatDateMY(a.purchaseDate),
        'Harga Beli (RM)': Number((a.purchasePrice || 0).toFixed(2)),
        'Tamat Waranti': formatDateMY(a.warrantyExpiryDate),
        Lokasi: a.location || '-',
        Pemilik: a.ownerName || '-',
        Status: a.status,
      })),
      'Tiada rekod aset.'
    ),
    'Inventori Aset'
  );

  // 3. Rekod Pembelian
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      params.purchases.map((p) => ({
        'Kod Pembelian': p.purchaseCode,
        Tarikh: formatDateMY(p.purchaseDate),
        'Nama Item': p.itemName,
        Kategori: (p.categoryId && catMap.get(p.categoryId)) || '-',
        'Aset Berkaitan': (p.assetId && assetMap.get(p.assetId)?.name) || '-',
        Kuantiti: p.quantity,
        'Harga Seunit (RM)': Number((p.unitPrice || 0).toFixed(2)),
        'Jumlah (RM)': Number((p.totalPrice || 0).toFixed(2)),
        Pembekal: p.supplier || '-',
        'Kaedah Bayaran': p.paymentMethod || '-',
        'No. Resit': p.receiptNumber || '-',
      })),
      'Tiada rekod pembelian dalam julat dipilih.'
    ),
    'Rekod Pembelian'
  );

  // 4. Servis & Penyelenggaraan
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      params.maintenance.map((m) => ({
        'Kod Servis': m.maintenanceCode,
        Tarikh: formatDateMY(m.maintenanceDate),
        Aset: assetMap.get(m.assetId)?.name || '-',
        'Jenis Servis': m.maintenanceType,
        'Alat Ganti': m.partsReplaced || '-',
        'Bengkel / Penyedia': m.serviceProvider || '-',
        'Odometer (km)': m.odometer ?? '-',
        'Servis Seterusnya': formatDateMY(m.nextServiceDate),
        'Odometer Seterusnya (km)': m.nextServiceOdometer ?? '-',
        'Kos (RM)': Number((m.cost || 0).toFixed(2)),
      })),
      'Tiada rekod servis dalam julat dipilih.'
    ),
    'Servis & Penyelenggaraan'
  );

  // 5. Penggunaan & Tong Gas LPG
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      params.usageLogs.map((u) => {
        const dur =
          u.durationDays !== undefined && u.durationDays !== null
            ? u.durationDays
            : calculateDaysBetween(u.usageDate, u.replacedDate);
        return {
          'Tarikh Mula / Guna': formatDateMY(u.usageDate),
          'Tarikh Ditukar': formatDateMY(u.replacedDate),
          'Tempoh (Hari)': dur ?? '-',
          Aset: assetMap.get(u.assetId)?.name || '-',
          Jenis: u.usageType,
          Kuantiti: u.quantity,
          Unit: u.unit,
          'Odometer (km)': u.odometer ?? '-',
          'Kos (RM)': u.cost !== undefined ? Number(u.cost.toFixed(2)) : 0,
          Catatan: u.notes || '-',
        };
      }),
      'Tiada rekod penggunaan dalam julat dipilih.'
    ),
    'Penggunaan & LPG'
  );

  // 6. Peringatan
  XLSX.utils.book_append_sheet(
    wb,
    buildSheet(
      params.reminders.map((r) => ({
        Tajuk: r.title,
        Aset: (r.assetId && assetMap.get(r.assetId)?.name) || '-',
        'Tarikh Akhir': formatDateMY(r.dueDate),
        Keutamaan: r.priority,
        Status: r.status,
        Keterangan: r.description || '-',
      })),
      'Tiada rekod peringatan.'
    ),
    'Peringatan'
  );

  const safeFamily = params.familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) || 'MyAsetKu';
  const fileName = `Laporan_Lengkap_${safeFamily}_${toISODate(new Date())}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

export function exportSingleSheetWorkbook(params: {
  sheetName: string;
  fileNamePrefix: string;
  rows: Array<Record<string, unknown>>;
  emptyLabel: string;
}): void {
  const wb = XLSX.utils.book_new();
  const ws = buildSheet(params.rows, params.emptyLabel);
  XLSX.utils.book_append_sheet(wb, ws, params.sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${params.fileNamePrefix}_${toISODate(new Date())}.xlsx`);
}
