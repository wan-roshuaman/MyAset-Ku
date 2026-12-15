import * as XLSX from 'xlsx';
import type { PaymentRecord } from '../types';
import { formatDateMY, toISODate } from '../utils/formatters';

function safeCell(val: unknown): string | number {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) return `'${str}`;
  return str;
}

function buildRows(
  records: PaymentRecord[],
  resolvePayerLabel: (userId?: string) => string,
  resolveAssetLabel?: (assetId?: string) => string
): Array<Record<string, string | number>> {
  return records.map((r) => ({
    'ID Rekod': safeCell(r.paymentId),
    'Nama Pembayaran': safeCell(r.paymentName),
    'Kategori Utama': safeCell(r.category),
    Subkategori: safeCell(r.subcategory),
    'Nama Penyedia': safeCell(r.provider),
    'No. Akaun / Rujukan': safeCell(r.accountNumber || '-'),
    'Aset Berkaitan': safeCell(
      resolveAssetLabel ? resolveAssetLabel(r.assetId) : r.assetId || '-'
    ),
    'Bulan Bil': safeCell(r.billingMonth),
    'Jumlah (RM)': Number((r.amount || 0).toFixed(2)),
    'Jumlah Dibayar (RM)': Number(
      ((r.status === 'Sudah Bayar' ? r.paidAmount ?? r.amount : r.paidAmount ?? 0) || 0).toFixed(2)
    ),
    'Tarikh Bil': safeCell(r.billDate ? formatDateMY(r.billDate) : '-'),
    'Tarikh Akhir': safeCell(formatDateMY(r.dueDate)),
    'Tarikh Pembayaran': safeCell(r.paymentDate ? formatDateMY(r.paymentDate) : '-'),
    Status: safeCell(r.status),
    'Kaedah Pembayaran': safeCell(r.paymentMethod),
    'Dibayar Oleh': safeCell(resolvePayerLabel(r.paidByUserId)),
    Berulang: r.isRecurring ? safeCell(r.recurrenceFrequency || 'Ya') : 'Tidak',
    Catatan: safeCell(r.notes || '-'),
  }));
}

export function exportPaymentRecordsExcel(params: {
  familyName: string;
  records: PaymentRecord[];
  resolvePayerLabel: (userId?: string) => string;
  resolveAssetLabel?: (assetId?: string) => string;
  filePrefix?: string;
}): void {
  const wb = XLSX.utils.book_new();
  const rows = buildRows(params.records, params.resolvePayerLabel, params.resolveAssetLabel);

  const wsMain =
    rows.length === 0
      ? XLSX.utils.json_to_sheet([{ Maklumat: 'Tiada rekod pembayaran untuk dieksport.' }])
      : XLSX.utils.json_to_sheet(rows);

  if (rows.length > 0) {
    const keys = Object.keys(rows[0]);
    wsMain['!cols'] = keys.map((k) => {
      const maxLen = Math.max(k.length + 2, ...rows.map((r) => String(r[k] ?? '').length + 2));
      return { wch: Math.min(40, Math.max(12, maxLen)) };
    });
  }
  XLSX.utils.book_append_sheet(wb, wsMain, 'Senarai Pembayaran');

  // Ringkasan Kategori
  const byCategory = new Map<string, { bil: number; jumlah: number; sudahBayar: number; belumBayar: number }>();
  params.records.forEach((r) => {
    const cur = byCategory.get(r.category) || { bil: 0, jumlah: 0, sudahBayar: 0, belumBayar: 0 };
    cur.bil += 1;
    cur.jumlah += r.amount || 0;
    if (r.status === 'Sudah Bayar') cur.sudahBayar += r.amount || 0;
    else cur.belumBayar += Math.max(0, (r.amount || 0) - (r.paidAmount || 0));
    byCategory.set(r.category, cur);
  });
  const catRows = Array.from(byCategory.entries()).map(([cat, v]) => ({
    'Kategori Utama': safeCell(cat),
    'Bilangan Rekod': v.bil,
    'Jumlah Komitmen (RM)': Number(v.jumlah.toFixed(2)),
    'Sudah Dibayar (RM)': Number(v.sudahBayar.toFixed(2)),
    'Baki Belum Bayar (RM)': Number(v.belumBayar.toFixed(2)),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    catRows.length > 0
      ? XLSX.utils.json_to_sheet(catRows)
      : XLSX.utils.json_to_sheet([{ Maklumat: 'Tiada ringkasan kategori.' }]),
    'Ringkasan Kategori'
  );

  // Ringkasan Ahli Keluarga
  const byMember = new Map<string, { bil: number; jumlah: number; sudahBayar: number }>();
  params.records.forEach((r) => {
    const label = params.resolvePayerLabel(r.paidByUserId);
    const cur = byMember.get(label) || { bil: 0, jumlah: 0, sudahBayar: 0 };
    cur.bil += 1;
    cur.jumlah += r.amount || 0;
    if (r.status === 'Sudah Bayar') cur.sudahBayar += r.amount || 0;
    byMember.set(label, cur);
  });
  const memberRows = Array.from(byMember.entries()).map(([member, v]) => ({
    'Ahli Keluarga (ID Pengguna)': safeCell(member),
    'Bilangan Rekod': v.bil,
    'Jumlah Bil & Ansuran (RM)': Number(v.jumlah.toFixed(2)),
    'Sudah Dibayar (RM)': Number(v.sudahBayar.toFixed(2)),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    memberRows.length > 0
      ? XLSX.utils.json_to_sheet(memberRows)
      : XLSX.utils.json_to_sheet([{ Maklumat: 'Tiada ringkasan ahli keluarga.' }]),
    'Mengikut Ahli'
  );

  const safeFamily = params.familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) || 'MyAsetKu';
  const prefix = params.filePrefix || `Pembayaran_Bil_Ansuran_${safeFamily}`;
  XLSX.writeFile(wb, `${prefix}_${toISODate(new Date())}.xlsx`);
}

export function exportPaymentRecordsCsv(params: {
  familyName: string;
  records: PaymentRecord[];
  resolvePayerLabel: (userId?: string) => string;
  resolveAssetLabel?: (assetId?: string) => string;
}): void {
  const rows = buildRows(params.records, params.resolvePayerLabel, params.resolveAssetLabel);
  if (rows.length === 0) return;

  const headers = Object.keys(rows[0]);
  const escapeCsv = (v: unknown) => {
    const s = String(v ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => headers.map((h) => escapeCsv(row[h])).join(',')),
  ];

  // UTF-8 BOM untuk sokongan aksara Bahasa Melayu dalam Excel
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeFamily = params.familyName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) || 'MyAsetKu';
  a.href = url;
  a.download = `Pembayaran_Bil_Ansuran_${safeFamily}_${toISODate(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
