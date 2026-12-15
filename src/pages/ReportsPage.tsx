import React, { useEffect, useMemo, useState } from 'react';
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
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Printer,
} from 'lucide-react';
import { SortableTh, toggleSort, type SortState } from '../components/SortableTh';
import { useAuth } from '../contexts/AuthContext';
import {
  exportFullFamilyWorkbook,
  exportSingleSheetWorkbook,
  type MonthlySummaryExportRow,
} from '../services/exportService';
import { subscribeDashboardData } from '../services/firestoreService';
import { calculateDaysBetween } from '../services/transactionService';
import type {
  Asset,
  Category,
  MaintenanceRecord,
  Purchase,
  Reminder,
  UsageLog,
} from '../types';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';

type MonthlyReportSortKey =
  | 'monthIndex'
  | 'BilanganPembelian'
  | 'JumlahPembelianRM'
  | 'BilanganServis'
  | 'KosServisRM'
  | 'KosGasLpgRM'
  | 'JumlahKeseluruhanRM';
type AnnualReportSortKey = 'tahun' | 'pembelian' | 'servis' | 'lpg' | 'jumlah';
type AssetReportSortKey =
  | 'assetCode'
  | 'name'
  | 'category'
  | 'purchaseDate'
  | 'warrantyExpiryDate'
  | 'status'
  | 'purchasePrice';
type PurchaseReportSortKey =
  | 'purchaseDate'
  | 'purchaseCode'
  | 'itemName'
  | 'supplier'
  | 'quantity'
  | 'totalPrice';
type MaintReportSortKey =
  | 'maintenanceDate'
  | 'assetName'
  | 'maintenanceType'
  | 'partsReplaced'
  | 'odometer'
  | 'cost';
type UsageReportSortKey =
  | 'usageDate'
  | 'replacedDate'
  | 'assetName'
  | 'usageType'
  | 'quantity'
  | 'duration'
  | 'cost';

const MONTH_NAMES_MY = [
  'Januari',
  'Februari',
  'Mac',
  'April',
  'Mei',
  'Jun',
  'Julai',
  'Ogos',
  'September',
  'Oktober',
  'November',
  'Disember',
];
const MONTH_SHORT_MY = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];

type ReportTab = 'RINGKASAN' | 'ASET' | 'PEMBELIAN' | 'SERVIS' | 'PENGGUNAAN';

export function ReportsPage() {
  const { family, profile } = useAuth();
  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  const [assets, setAssets] = useState<Asset[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ReportTab>('RINGKASAN');
  const [dateMode, setDateMode] = useState<'TAHUN_BULAN' | 'TERSUI'>('TAHUN_BULAN');
  const [selectedYear, setSelectedYear] = useState(String(new Date().getFullYear()));
  const [selectedMonth, setSelectedMonth] = useState('SEMUA'); // 'SEMUA' or '01'..'12'
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-01-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => toISODate(new Date()));
  const [categoryFilter, setCategoryFilter] = useState('SEMUA');

  const [monthlySort, setMonthlySort] = useState<SortState<MonthlyReportSortKey>>({
    key: 'monthIndex',
    dir: 'asc',
  });
  const [annualSort, setAnnualSort] = useState<SortState<AnnualReportSortKey>>({
    key: 'tahun',
    dir: 'desc',
  });
  const [assetSort, setAssetSort] = useState<SortState<AssetReportSortKey>>({
    key: 'name',
    dir: 'asc',
  });
  const [purchaseSort, setPurchaseSort] = useState<SortState<PurchaseReportSortKey>>({
    key: 'purchaseDate',
    dir: 'desc',
  });
  const [maintSort, setMaintSort] = useState<SortState<MaintReportSortKey>>({
    key: 'maintenanceDate',
    dir: 'desc',
  });
  const [usageSort, setUsageSort] = useState<SortState<UsageReportSortKey>>({
    key: 'usageDate',
    dir: 'desc',
  });

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsub = subscribeDashboardData(family.id, profile.uid, {
      onAssets: (items) => {
        setAssets(items);
        setLoading(false);
      },
      onPurchases: setPurchases,
      onMaintenance: setMaintenance,
      onUsageLogs: setUsageLogs,
      onReminders: setReminders,
      onCategories: setCategories,
    });
    return () => unsub();
  }, [family, profile]);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const availableYears = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear())]);
    purchases.forEach((p) => p.purchaseDate && years.add(p.purchaseDate.slice(0, 4)));
    maintenance.forEach((m) => m.maintenanceDate && years.add(m.maintenanceDate.slice(0, 4)));
    usageLogs.forEach((u) => u.usageDate && years.add(u.usageDate.slice(0, 4)));
    return Array.from(years).filter((y) => /^\d{4}$/.test(y)).sort((a, b) => b.localeCompare(a));
  }, [purchases, maintenance, usageLogs]);

  const dateBounds = useMemo(() => {
    if (dateMode === 'TERSUI') {
      return {
        start: customStart || '1900-01-01',
        end: customEnd || '2999-12-31',
        label: `${formatDateMY(customStart)} – ${formatDateMY(customEnd)}`,
      };
    }
    if (selectedYear === 'SEMUA') {
      return { start: '1900-01-01', end: '2999-12-31', label: 'Semua Tahun' };
    }
    if (selectedMonth === 'SEMUA') {
      return {
        start: `${selectedYear}-01-01`,
        end: `${selectedYear}-12-31`,
        label: `Tahun ${selectedYear}`,
      };
    }
    const mIdx = Number(selectedMonth) - 1;
    const lastDay = new Date(Number(selectedYear), Number(selectedMonth), 0).getDate();
    return {
      start: `${selectedYear}-${selectedMonth}-01`,
      end: `${selectedYear}-${selectedMonth}-${String(lastDay).padStart(2, '0')}`,
      label: `${MONTH_NAMES_MY[mIdx] || selectedMonth} ${selectedYear}`,
    };
  }, [dateMode, selectedYear, selectedMonth, customStart, customEnd]);

  const inRange = (dateStr?: string) => {
    if (!dateStr) return false;
    return dateStr >= dateBounds.start && dateStr <= dateBounds.end;
  };

  // Filtered & sorted datasets
  const filteredAssets = useMemo(() => {
    const dir = assetSort.dir === 'asc' ? 1 : -1;
    return assets
      .filter((a) => a.status !== 'Diarkibkan')
      .filter((a) => categoryFilter === 'SEMUA' || a.categoryId === categoryFilter)
      .sort((a, b) => {
        switch (assetSort.key) {
          case 'assetCode':
            return a.assetCode.localeCompare(b.assetCode, 'ms') * dir;
          case 'category': {
            const catA = categoryMap.get(a.categoryId) || a.categoryName || '';
            const catB = categoryMap.get(b.categoryId) || b.categoryName || '';
            return catA.localeCompare(catB, 'ms') * dir;
          }
          case 'purchaseDate':
            return (a.purchaseDate || '').localeCompare(b.purchaseDate || '') * dir;
          case 'warrantyExpiryDate':
            return (a.warrantyExpiryDate || '').localeCompare(b.warrantyExpiryDate || '') * dir;
          case 'status':
            return a.status.localeCompare(b.status, 'ms') * dir;
          case 'purchasePrice':
            return ((a.purchasePrice || 0) - (b.purchasePrice || 0)) * dir;
          case 'name':
          default:
            return a.name.localeCompare(b.name, 'ms') * dir;
        }
      });
  }, [assets, categoryFilter, assetSort, categoryMap]);

  const filteredPurchases = useMemo(() => {
    const dir = purchaseSort.dir === 'asc' ? 1 : -1;
    return purchases
      .filter((p) => inRange(p.purchaseDate))
      .filter((p) => {
        if (categoryFilter === 'SEMUA') return true;
        const resolvedCat =
          p.categoryId || (p.assetId ? assetMap.get(p.assetId)?.categoryId : '');
        return resolvedCat === categoryFilter;
      })
      .sort((a, b) => {
        switch (purchaseSort.key) {
          case 'purchaseCode':
            return a.purchaseCode.localeCompare(b.purchaseCode, 'ms') * dir;
          case 'itemName':
            return a.itemName.localeCompare(b.itemName, 'ms') * dir;
          case 'supplier':
            return (a.supplier || '').localeCompare(b.supplier || '', 'ms') * dir;
          case 'quantity':
            return ((a.quantity || 0) - (b.quantity || 0)) * dir;
          case 'totalPrice':
            return ((a.totalPrice || 0) - (b.totalPrice || 0)) * dir;
          case 'purchaseDate':
          default:
            return (a.purchaseDate || '').localeCompare(b.purchaseDate || '') * dir;
        }
      });
  }, [purchases, dateBounds, categoryFilter, assetMap, purchaseSort]);

  const filteredMaintenance = useMemo(() => {
    const dir = maintSort.dir === 'asc' ? 1 : -1;
    return maintenance
      .filter((m) => inRange(m.maintenanceDate))
      .filter((m) => {
        if (categoryFilter === 'SEMUA') return true;
        return assetMap.get(m.assetId)?.categoryId === categoryFilter;
      })
      .sort((a, b) => {
        switch (maintSort.key) {
          case 'assetName':
            return (
              (assetMap.get(a.assetId)?.name || '').localeCompare(
                assetMap.get(b.assetId)?.name || '',
                'ms'
              ) * dir
            );
          case 'maintenanceType':
            return a.maintenanceType.localeCompare(b.maintenanceType, 'ms') * dir;
          case 'partsReplaced':
            return (a.partsReplaced || '').localeCompare(b.partsReplaced || '', 'ms') * dir;
          case 'odometer':
            return ((a.odometer ?? -1) - (b.odometer ?? -1)) * dir;
          case 'cost':
            return ((a.cost || 0) - (b.cost || 0)) * dir;
          case 'maintenanceDate':
          default:
            return (a.maintenanceDate || '').localeCompare(b.maintenanceDate || '') * dir;
        }
      });
  }, [maintenance, dateBounds, categoryFilter, assetMap, maintSort]);

  const filteredUsage = useMemo(() => {
    const dir = usageSort.dir === 'asc' ? 1 : -1;
    const getDur = (u: UsageLog) =>
      u.durationDays !== undefined && u.durationDays !== null
        ? u.durationDays
        : (calculateDaysBetween(u.usageDate, u.replacedDate) ?? -1);

    return usageLogs
      .filter((u) => inRange(u.usageDate))
      .filter((u) => {
        if (categoryFilter === 'SEMUA') return true;
        return assetMap.get(u.assetId)?.categoryId === categoryFilter;
      })
      .sort((a, b) => {
        switch (usageSort.key) {
          case 'replacedDate':
            return (a.replacedDate || '').localeCompare(b.replacedDate || '') * dir;
          case 'assetName':
            return (
              (assetMap.get(a.assetId)?.name || '').localeCompare(
                assetMap.get(b.assetId)?.name || '',
                'ms'
              ) * dir
            );
          case 'usageType':
            return a.usageType.localeCompare(b.usageType, 'ms') * dir;
          case 'quantity':
            return ((a.quantity || 0) - (b.quantity || 0)) * dir;
          case 'duration':
            return (getDur(a) - getDur(b)) * dir;
          case 'cost':
            return ((a.cost ?? -1) - (b.cost ?? -1)) * dir;
          case 'usageDate':
          default:
            return (a.usageDate || '').localeCompare(b.usageDate || '') * dir;
        }
      });
  }, [usageLogs, dateBounds, categoryFilter, assetMap, usageSort]);

  // Executive KPI Totals
  const totals = useMemo(() => {
    const assetValue = filteredAssets.reduce((s, a) => s + (a.purchasePrice || 0), 0);
    const purchaseTotal = filteredPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);
    const maintTotal = filteredMaintenance.reduce((s, m) => s + (m.cost || 0), 0);
    const usageTotal = filteredUsage.reduce((s, u) => s + (u.cost || 0), 0);

    const lpgLogs = filteredUsage.filter((u) => u.usageType === 'GAS_LPG');
    const lpgTotal = lpgLogs.reduce((s, u) => s + (u.cost || 0), 0);
    const lpgCylinders = lpgLogs.reduce((s, u) => s + (u.quantity || 1), 0);
    const lpgDurations = lpgLogs
      .map((l) =>
        l.durationDays !== undefined && l.durationDays !== null
          ? l.durationDays
          : calculateDaysBetween(l.usageDate, l.replacedDate)
      )
      .filter((d): d is number => d !== undefined);
    const avgLpgDays =
      lpgDurations.length > 0
        ? Math.round(lpgDurations.reduce((s, d) => s + d, 0) / lpgDurations.length)
        : null;

    return {
      assetValue,
      purchaseTotal,
      maintTotal,
      usageTotal,
      combinedSpend: purchaseTotal + maintTotal + usageTotal,
      lpgTotal,
      lpgCylinders,
      avgLpgDays,
    };
  }, [filteredAssets, filteredPurchases, filteredMaintenance, filteredUsage]);

  // Monthly Summary Table for Selected Year (or current year if SEMUA)
  const summaryYear =
    dateMode === 'TAHUN_BULAN' && selectedYear !== 'SEMUA'
      ? selectedYear
      : String(new Date().getFullYear());

  const monthlySummaryRows: Array<MonthlySummaryExportRow & { short: string; monthIndex: number }> = useMemo(() => {
    return MONTH_NAMES_MY.map((monthName, idx) => {
      const mPrefix = `${summaryYear}-${String(idx + 1).padStart(2, '0')}`;

      const monthPurchases = purchases.filter((p) => {
        if (!(p.purchaseDate || '').startsWith(mPrefix)) return false;
        if (categoryFilter === 'SEMUA') return true;
        const resolvedCat =
          p.categoryId || (p.assetId ? assetMap.get(p.assetId)?.categoryId : '');
        return resolvedCat === categoryFilter;
      });

      const monthMaint = maintenance.filter((m) => {
        if (!(m.maintenanceDate || '').startsWith(mPrefix)) return false;
        if (categoryFilter === 'SEMUA') return true;
        return assetMap.get(m.assetId)?.categoryId === categoryFilter;
      });

      const monthLpg = usageLogs.filter((u) => {
        if (u.usageType !== 'GAS_LPG') return false;
        if (!(u.replacedDate || u.usageDate || '').startsWith(mPrefix)) return false;
        if (categoryFilter === 'SEMUA') return true;
        return assetMap.get(u.assetId)?.categoryId === categoryFilter;
      });

      const pSum = monthPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);
      const mSum = monthMaint.reduce((s, m) => s + (m.cost || 0), 0);
      const gSum = monthLpg.reduce((s, u) => s + (u.cost || 0), 0);

      return {
        monthIndex: idx,
        Bulan: monthName,
        short: MONTH_SHORT_MY[idx],
        BilanganPembelian: monthPurchases.length,
        JumlahPembelianRM: pSum,
        BilanganServis: monthMaint.length,
        KosServisRM: mSum,
        KosGasLpgRM: gSum,
        JumlahKeseluruhanRM: pSum + mSum + gSum,
      };
    });
  }, [purchases, maintenance, usageLogs, summaryYear, categoryFilter, assetMap]);

  const sortedMonthlySummaryRows = useMemo(() => {
    const dir = monthlySort.dir === 'asc' ? 1 : -1;
    return [...monthlySummaryRows].sort((a, b) => {
      switch (monthlySort.key) {
        case 'BilanganPembelian':
          return (a.BilanganPembelian - b.BilanganPembelian) * dir;
        case 'JumlahPembelianRM':
          return (a.JumlahPembelianRM - b.JumlahPembelianRM) * dir;
        case 'BilanganServis':
          return (a.BilanganServis - b.BilanganServis) * dir;
        case 'KosServisRM':
          return (a.KosServisRM - b.KosServisRM) * dir;
        case 'KosGasLpgRM':
          return (a.KosGasLpgRM - b.KosGasLpgRM) * dir;
        case 'JumlahKeseluruhanRM':
          return (a.JumlahKeseluruhanRM - b.JumlahKeseluruhanRM) * dir;
        case 'monthIndex':
        default:
          return (a.monthIndex - b.monthIndex) * dir;
      }
    });
  }, [monthlySummaryRows, monthlySort]);

  // Annual Comparison Table
  const annualSummaryRows = useMemo(() => {
    const dir = annualSort.dir === 'asc' ? 1 : -1;
    return availableYears
      .map((yr) => {
        const yrPurchases = purchases.filter((p) => (p.purchaseDate || '').startsWith(yr));
        const yrMaint = maintenance.filter((m) => (m.maintenanceDate || '').startsWith(yr));
        const yrLpg = usageLogs.filter(
          (u) => u.usageType === 'GAS_LPG' && (u.replacedDate || u.usageDate || '').startsWith(yr)
        );
        const pSum = yrPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);
        const mSum = yrMaint.reduce((s, m) => s + (m.cost || 0), 0);
        const gSum = yrLpg.reduce((s, u) => s + (u.cost || 0), 0);
        return {
          tahun: yr,
          pembelian: pSum,
          servis: mSum,
          lpg: gSum,
          jumlah: pSum + mSum + gSum,
        };
      })
      .sort((a, b) => {
        switch (annualSort.key) {
          case 'pembelian':
            return (a.pembelian - b.pembelian) * dir;
          case 'servis':
            return (a.servis - b.servis) * dir;
          case 'lpg':
            return (a.lpg - b.lpg) * dir;
          case 'jumlah':
            return (a.jumlah - b.jumlah) * dir;
          case 'tahun':
          default:
            return a.tahun.localeCompare(b.tahun) * dir;
        }
      });
  }, [availableYears, purchases, maintenance, usageLogs, annualSort]);

  const handleExportFullExcel = () => {
    if (!family || !isAdmin) return;
    exportFullFamilyWorkbook({
      familyName: family.name,
      periodLabel: dateBounds.label,
      monthlySummary: monthlySummaryRows.map(({ short: _s, monthIndex: _m, ...rest }) => rest),
      assets: filteredAssets,
      categories,
      purchases: filteredPurchases,
      maintenance: filteredMaintenance,
      usageLogs: filteredUsage,
      reminders,
    });
  };

  const handlePrintReport = () => {
    if (!isAdmin) return;
    window.print();
  };

  const handleExportActiveTabExcel = () => {
    if (!isAdmin) return;
    if (activeTab === 'RINGKASAN') {
      exportSingleSheetWorkbook({
        sheetName: `Ringkasan_${summaryYear}`,
        fileNamePrefix: `Laporan_Ringkasan_${summaryYear}`,
        rows: monthlySummaryRows.map((m) => ({
          Bulan: m.Bulan,
          'Bil. Pembelian': m.BilanganPembelian,
          'Pembelian (RM)': Number(m.JumlahPembelianRM.toFixed(2)),
          'Bil. Servis': m.BilanganServis,
          'Kos Servis (RM)': Number(m.KosServisRM.toFixed(2)),
          'Kos Gas LPG (RM)': Number(m.KosGasLpgRM.toFixed(2)),
          'Jumlah (RM)': Number(m.JumlahKeseluruhanRM.toFixed(2)),
        })),
        emptyLabel: 'Tiada data ringkasan bulanan.',
      });
    } else if (activeTab === 'ASET') {
      exportSingleSheetWorkbook({
        sheetName: 'Inventori_Aset',
        fileNamePrefix: 'Laporan_Inventori_Aset',
        rows: filteredAssets.map((a) => ({
          'Kod Aset': a.assetCode,
          'Nama Aset': a.name,
          Kategori: categoryMap.get(a.categoryId) || a.categoryName || '-',
          Jenama: a.brand || '-',
          Model: a.model || '-',
          'Tarikh Beli': formatDateMY(a.purchaseDate),
          'Harga Beli (RM)': Number((a.purchasePrice || 0).toFixed(2)),
          'Tamat Waranti': formatDateMY(a.warrantyExpiryDate),
          Lokasi: a.location || '-',
          Status: a.status,
        })),
        emptyLabel: 'Tiada aset dalam penapis dipilih.',
      });
    } else if (activeTab === 'PEMBELIAN') {
      exportSingleSheetWorkbook({
        sheetName: 'Laporan_Pembelian',
        fileNamePrefix: 'Laporan_Pembelian',
        rows: filteredPurchases.map((p) => ({
          Kod: p.purchaseCode,
          Tarikh: formatDateMY(p.purchaseDate),
          Item: p.itemName,
          Kategori: (p.categoryId && categoryMap.get(p.categoryId)) || '-',
          Kuantiti: p.quantity,
          'Harga Seunit (RM)': Number((p.unitPrice || 0).toFixed(2)),
          'Jumlah (RM)': Number((p.totalPrice || 0).toFixed(2)),
          Pembekal: p.supplier || '-',
          Bayaran: p.paymentMethod || '-',
          'No. Resit': p.receiptNumber || '-',
        })),
        emptyLabel: 'Tiada rekod pembelian dalam tempoh dipilih.',
      });
    } else if (activeTab === 'SERVIS') {
      exportSingleSheetWorkbook({
        sheetName: 'Laporan_Servis',
        fileNamePrefix: 'Laporan_Servis_Penyelenggaraan',
        rows: filteredMaintenance.map((m) => ({
          Kod: m.maintenanceCode,
          Tarikh: formatDateMY(m.maintenanceDate),
          Aset: assetMap.get(m.assetId)?.name || '-',
          'Jenis Servis': m.maintenanceType,
          'Alat Ganti': m.partsReplaced || '-',
          Bengkel: m.serviceProvider || '-',
          'Odometer (km)': m.odometer ?? '-',
          'Servis Seterusnya': formatDateMY(m.nextServiceDate),
          'Kos (RM)': Number((m.cost || 0).toFixed(2)),
        })),
        emptyLabel: 'Tiada rekod servis dalam tempoh dipilih.',
      });
    } else {
      exportSingleSheetWorkbook({
        sheetName: 'Laporan_Penggunaan_LPG',
        fileNamePrefix: 'Laporan_Penggunaan_Gas_LPG',
        rows: filteredUsage.map((u) => {
          const dur =
            u.durationDays !== undefined && u.durationDays !== null
              ? u.durationDays
              : calculateDaysBetween(u.usageDate, u.replacedDate);
          return {
            'Tarikh Mula': formatDateMY(u.usageDate),
            'Tarikh Ditukar': formatDateMY(u.replacedDate),
            'Tempoh (Hari)': dur ?? '-',
            Aset: assetMap.get(u.assetId)?.name || '-',
            Jenis: u.usageType,
            Kuantiti: u.quantity,
            Unit: u.unit,
            'Odometer (km)': u.odometer ?? '-',
            'Kos (RM)': u.cost !== undefined ? Number(u.cost.toFixed(2)) : 0,
          };
        }),
        emptyLabel: 'Tiada rekod penggunaan dalam tempoh dipilih.',
      });
    }
  };

  if (!family || !profile) return null;

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Laporan &amp; Analisis Kewangan Aset
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {family.name} · Julat Laporan: <span className="font-medium text-slate-800">{dateBounds.label}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handlePrintReport}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold min-h-[44px]"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak / PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportActiveTabExcel}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold min-h-[44px]"
              >
                <Download className="w-4 h-4" />
                <span>Eksport Tab (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={handleExportFullExcel}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px]"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Eksport Laporan Lengkap (.xlsx)</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Mod Penapis Tarikh
            </label>
            <select
              value={dateMode}
              onChange={(e) => setDateMode(e.target.value as 'TAHUN_BULAN' | 'TERSUI')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
            >
              <option value="TAHUN_BULAN">Mengikut Tahun &amp; Bulan</option>
              <option value="TERSUI">Julat Tarikh Tersuai</option>
            </select>
          </div>

          {dateMode === 'TAHUN_BULAN' ? (
            <>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Tahun</label>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                >
                  <option value="SEMUA">Semua Tahun</option>
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      Tahun {yr}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Bulan</label>
                <select
                  disabled={selectedYear === 'SEMUA'}
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 min-h-[42px]"
                >
                  <option value="SEMUA">Semua Bulan (12 Bulan)</option>
                  {MONTH_NAMES_MY.map((name, idx) => (
                    <option key={name} value={String(idx + 1).padStart(2, '0')}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Tarikh Mula
                </label>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg min-h-[42px]"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Tarikh Akhir
                </label>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg min-h-[42px]"
                />
              </div>
            </>
          )}

          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Kategori Aset
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
            >
              <option value="SEMUA">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Executive KPI Row */}
      {/* Executive KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-indigo-100">Nilai Inventori Aset</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {loading ? '—' : formatRM(totals.assetValue)}
          </div>
          <div className="text-[11px] text-indigo-100/90 mt-0.5 tabular-nums">
            {filteredAssets.length} aset aktif
          </div>
        </div>
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-emerald-100">Pembelian Dalam Tempoh</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {loading ? '—' : formatRM(totals.purchaseTotal)}
          </div>
          <div className="text-[11px] text-emerald-100/90 mt-0.5 tabular-nums">
            {filteredPurchases.length} transaksi
          </div>
        </div>
        <div className="bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-purple-100">Kos Servis Dalam Tempoh</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {loading ? '—' : formatRM(totals.maintTotal)}
          </div>
          <div className="text-[11px] text-purple-100/90 mt-0.5 tabular-nums">
            {filteredMaintenance.length} rekod servis
          </div>
        </div>
        <div className="bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-amber-100">Jumlah Perbelanjaan Tempoh</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {loading ? '—' : formatRM(totals.combinedSpend)}
          </div>
          <div className="text-[11px] text-amber-100/90 mt-0.5 tabular-nums">
            Termasuk Gas LPG {formatRM(totals.lpgTotal)}
          </div>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 no-print">
        {(
          [
            { id: 'RINGKASAN', label: 'Ringkasan Bulanan & Tahunan' },
            { id: 'ASET', label: `Inventori Aset (${filteredAssets.length})` },
            { id: 'PEMBELIAN', label: `Pembelian (${filteredPurchases.length})` },
            { id: 'SERVIS', label: `Servis & Kenderaan (${filteredMaintenance.length})` },
            { id: 'PENGGUNAAN', label: `Penggunaan & LPG (${filteredUsage.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors min-h-[44px] ${
              activeTab === tab.id
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Active Tab Content */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Menjana laporan daripada rekod Firestore...
        </div>
      ) : activeTab === 'RINGKASAN' ? (
        <div className="space-y-6">
          {/* Monthly Comparison Chart */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Pecahan Perbelanjaan Bulanan Tahun {summaryYear}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan pembelian, penyelenggaraan dan gas LPG mengikut bulan (RM).
              </p>
            </div>
            {monthlySummaryRows.every((m) => m.JumlahKeseluruhanRM === 0) ? (
              <div className="h-56 flex flex-col items-center justify-center border border-dashed border-slate-200 rounded-lg text-center px-4">
                <BarChart3 className="w-8 h-8 text-slate-300 mb-2" />
                <p className="text-xs font-semibold text-slate-700">
                  Tiada Rekod Perbelanjaan bagi Tahun {summaryYear}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tambah rekod pembelian, servis atau gas LPG untuk menjana carta analisis ini.
                </p>
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlySummaryRows} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="short" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip formatter={(v) => formatRM(Number(v ?? 0))} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="JumlahPembelianRM" name="Pembelian" fill="#0F172A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="KosServisRM" name="Servis" fill="#16A34A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="KosGasLpgRM" name="Gas LPG" fill="#D97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* 12-Month Breakdown Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Jadual Perbelanjaan Bulanan ({summaryYear})
              </h3>
            </div>
            <p className="lg:hidden px-4 py-2 text-[11px] text-slate-500 bg-slate-50 border-b border-slate-100">
              Leret jadual ke kiri/kanan untuk melihat semua lajur.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse whitespace-nowrap">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/50">
                    <SortableTh
                      label="Bulan"
                      sortKey="monthIndex"
                      currentSort={monthlySort}
                      onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Bil. Belian"
                      sortKey="BilanganPembelian"
                      align="right"
                      currentSort={monthlySort}
                      onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Pembelian (RM)"
                      sortKey="JumlahPembelianRM"
                      align="right"
                      currentSort={monthlySort}
                      onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Bil. Servis"
                      sortKey="BilanganServis"
                      align="right"
                      currentSort={monthlySort}
                      onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Servis (RM)"
                      sortKey="KosServisRM"
                      align="right"
                      currentSort={monthlySort}
                      onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Gas LPG (RM)"
                      sortKey="KosGasLpgRM"
                      align="right"
                      currentSort={monthlySort}
                      onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Jumlah (RM)"
                      sortKey="JumlahKeseluruhanRM"
                      align="right"
                      currentSort={monthlySort}
                      onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedMonthlySummaryRows.map((m) => (
                    <tr key={m.Bulan}>
                      <td className="py-2.5 px-4 font-medium text-slate-800">{m.Bulan}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {m.BilanganPembelian}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatRM(m.JumlahPembelianRM)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {m.BilanganServis}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatRM(m.KosServisRM)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatRM(m.KosGasLpgRM)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                        {formatRM(m.JumlahKeseluruhanRM)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold">
                    <td className="py-3 px-4 text-slate-900">Jumlah Tahun {summaryYear}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {monthlySummaryRows.reduce((s, r) => s + r.BilanganPembelian, 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatRM(monthlySummaryRows.reduce((s, r) => s + r.JumlahPembelianRM, 0))}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {monthlySummaryRows.reduce((s, r) => s + r.BilanganServis, 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatRM(monthlySummaryRows.reduce((s, r) => s + r.KosServisRM, 0))}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatRM(monthlySummaryRows.reduce((s, r) => s + r.KosGasLpgRM, 0))}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatRM(monthlySummaryRows.reduce((s, r) => s + r.JumlahKeseluruhanRM, 0))}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Annual Summary */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Ringkasan Perbelanjaan Tahunan
              </h3>
            </div>
            <p className="lg:hidden px-4 py-2 text-[11px] text-slate-500 bg-slate-50 border-b border-slate-100">
              Leret jadual ke kiri/kanan untuk melihat semua lajur.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse whitespace-nowrap">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <SortableTh
                      label="Tahun"
                      sortKey="tahun"
                      currentSort={annualSort}
                      onSort={(k) => setAnnualSort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Pembelian (RM)"
                      sortKey="pembelian"
                      align="right"
                      currentSort={annualSort}
                      onSort={(k) => setAnnualSort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Servis (RM)"
                      sortKey="servis"
                      align="right"
                      currentSort={annualSort}
                      onSort={(k) => setAnnualSort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Gas LPG (RM)"
                      sortKey="lpg"
                      align="right"
                      currentSort={annualSort}
                      onSort={(k) => setAnnualSort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                    <SortableTh
                      label="Jumlah Keseluruhan (RM)"
                      sortKey="jumlah"
                      align="right"
                      currentSort={annualSort}
                      onSort={(k) => setAnnualSort((prev) => toggleSort(prev, k, 'desc'))}
                      className="py-2.5"
                    />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {annualSummaryRows.map((y) => (
                    <tr key={y.tahun}>
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-900">{y.tahun}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatRM(y.pembelian)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatRM(y.servis)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatRM(y.lpg)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {formatRM(y.jumlah)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activeTab === 'ASET' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredAssets.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Tiada rekod aset aktif untuk dilaporkan.
            </div>
          ) : (
            <>
              <div className="lg:hidden divide-y divide-slate-200">
                {filteredAssets.map((a) => (
                  <div key={a.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">{a.name}</div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {a.assetCode} · {categoryMap.get(a.categoryId) || a.categoryName || '-'}
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums shrink-0">
                        {formatRM(a.purchasePrice)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>Beli: {formatDateMY(a.purchaseDate)}</span>
                      <span>Waranti: {formatDateMY(a.warrantyExpiryDate)}</span>
                      <span className="font-medium text-emerald-700">{a.status}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase text-[11px]">
                      <SortableTh
                        label="Kod"
                        sortKey="assetCode"
                        currentSort={assetSort}
                        onSort={(k) => setAssetSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Nama Aset"
                        sortKey="name"
                        currentSort={assetSort}
                        onSort={(k) => setAssetSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Kategori"
                        sortKey="category"
                        currentSort={assetSort}
                        onSort={(k) => setAssetSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Tarikh Beli"
                        sortKey="purchaseDate"
                        currentSort={assetSort}
                        onSort={(k) => setAssetSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Tamat Waranti"
                        sortKey="warrantyExpiryDate"
                        currentSort={assetSort}
                        onSort={(k) => setAssetSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Status"
                        sortKey="status"
                        currentSort={assetSort}
                        onSort={(k) => setAssetSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Harga Beli (RM)"
                        sortKey="purchasePrice"
                        align="right"
                        currentSort={assetSort}
                        onSort={(k) => setAssetSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAssets.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 px-4 font-mono text-slate-600">{a.assetCode}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">{a.name}</td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {categoryMap.get(a.categoryId) || a.categoryName || '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">
                          {formatDateMY(a.purchaseDate)}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">
                          {formatDateMY(a.warrantyExpiryDate)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{a.status}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                          {formatRM(a.purchasePrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : activeTab === 'PEMBELIAN' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredPurchases.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Tiada transaksi pembelian dalam tempoh yang dipilih.
            </div>
          ) : (
            <>
              <div className="lg:hidden divide-y divide-slate-200">
                {filteredPurchases.map((p) => (
                  <div key={p.id} className="p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">{p.itemName}</div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {formatDateMY(p.purchaseDate)} · {p.purchaseCode}
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums shrink-0">
                        {formatRM(p.totalPrice)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>Pembekal: {p.supplier || '-'}</span>
                      <span className="font-mono">Kuantiti: {p.quantity}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase text-[11px]">
                      <SortableTh
                        label="Tarikh"
                        sortKey="purchaseDate"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Kod"
                        sortKey="purchaseCode"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Nama Item"
                        sortKey="itemName"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Pembekal"
                        sortKey="supplier"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Kuantiti"
                        sortKey="quantity"
                        align="right"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Jumlah (RM)"
                        sortKey="totalPrice"
                        align="right"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPurchases.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums">
                          {formatDateMY(p.purchaseDate)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600">{p.purchaseCode}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">{p.itemName}</td>
                        <td className="py-2.5 px-4 text-slate-600">{p.supplier || '-'}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{p.quantity}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                          {formatRM(p.totalPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : activeTab === 'SERVIS' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredMaintenance.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Tiada rekod servis atau penyelenggaraan dalam tempoh yang dipilih.
            </div>
          ) : (
            <>
              <div className="lg:hidden divide-y divide-slate-200">
                {filteredMaintenance.map((m) => (
                  <div key={m.id} className="p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">
                          {assetMap.get(m.assetId)?.name || '-'}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">{m.maintenanceType}</div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {formatDateMY(m.maintenanceDate)}
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums shrink-0">
                        {formatRM(m.cost)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>Alat ganti: {m.partsReplaced || '-'}</span>
                      {m.odometer !== undefined && (
                        <span className="font-mono">{m.odometer.toLocaleString('en-MY')} km</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase text-[11px]">
                      <SortableTh
                        label="Tarikh"
                        sortKey="maintenanceDate"
                        currentSort={maintSort}
                        onSort={(k) => setMaintSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Aset"
                        sortKey="assetName"
                        currentSort={maintSort}
                        onSort={(k) => setMaintSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Jenis Servis"
                        sortKey="maintenanceType"
                        currentSort={maintSort}
                        onSort={(k) => setMaintSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Alat Ganti"
                        sortKey="partsReplaced"
                        currentSort={maintSort}
                        onSort={(k) => setMaintSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Odometer"
                        sortKey="odometer"
                        align="right"
                        currentSort={maintSort}
                        onSort={(k) => setMaintSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Kos (RM)"
                        sortKey="cost"
                        align="right"
                        currentSort={maintSort}
                        onSort={(k) => setMaintSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMaintenance.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums">
                          {formatDateMY(m.maintenanceDate)}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">
                          {assetMap.get(m.assetId)?.name || '-'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{m.maintenanceType}</td>
                        <td className="py-2.5 px-4 text-slate-600">{m.partsReplaced || '-'}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {m.odometer !== undefined ? `${m.odometer.toLocaleString('en-MY')} km` : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                          {formatRM(m.cost)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Bilangan Tong Gas LPG</div>
              <div className="font-mono text-lg font-bold text-slate-900 mt-1 tabular-nums">
                {totals.lpgCylinders} tong
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Perbelanjaan Gas LPG</div>
              <div className="font-mono text-lg font-bold text-emerald-700 mt-1 tabular-nums">
                {formatRM(totals.lpgTotal)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Purata Tempoh Penggunaan LPG</div>
              <div className="font-mono text-lg font-bold text-slate-900 mt-1 tabular-nums">
                {totals.avgLpgDays !== null ? `${totals.avgLpgDays} hari / tong` : '-'}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredUsage.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tiada rekod penggunaan atau pertukaran tong gas LPG dalam tempoh yang dipilih.
              </div>
            ) : (
              <>
                <div className="lg:hidden divide-y divide-slate-200">
                  {filteredUsage.map((u) => {
                    const dur =
                      u.durationDays !== undefined && u.durationDays !== null
                        ? u.durationDays
                        : calculateDaysBetween(u.usageDate, u.replacedDate);
                    return (
                      <div key={u.id} className="p-4 space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900">
                              {assetMap.get(u.assetId)?.name || '-'}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">{u.usageType}</div>
                          </div>
                          <div className="font-mono text-sm font-bold text-slate-900 tabular-nums shrink-0">
                            {u.cost !== undefined ? formatRM(u.cost) : '-'}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono">
                          <span>Mula: {formatDateMY(u.usageDate)}</span>
                          <span>Tukar: {formatDateMY(u.replacedDate)}</span>
                          <span>
                            {u.quantity} {u.unit}
                          </span>
                          {dur !== undefined && <span>Tempoh: {dur} hari</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase text-[11px]">
                        <SortableTh
                          label="Tarikh Mula"
                          sortKey="usageDate"
                          currentSort={usageSort}
                          onSort={(k) => setUsageSort((prev) => toggleSort(prev, k, 'desc'))}
                        />
                        <SortableTh
                          label="Tarikh Ditukar"
                          sortKey="replacedDate"
                          currentSort={usageSort}
                          onSort={(k) => setUsageSort((prev) => toggleSort(prev, k, 'desc'))}
                        />
                        <SortableTh
                          label="Aset"
                          sortKey="assetName"
                          currentSort={usageSort}
                          onSort={(k) => setUsageSort((prev) => toggleSort(prev, k))}
                        />
                        <SortableTh
                          label="Jenis"
                          sortKey="usageType"
                          currentSort={usageSort}
                          onSort={(k) => setUsageSort((prev) => toggleSort(prev, k))}
                        />
                        <SortableTh
                          label="Kuantiti"
                          sortKey="quantity"
                          align="right"
                          currentSort={usageSort}
                          onSort={(k) => setUsageSort((prev) => toggleSort(prev, k, 'desc'))}
                        />
                        <SortableTh
                          label="Tempoh (Hari)"
                          sortKey="duration"
                          align="right"
                          currentSort={usageSort}
                          onSort={(k) => setUsageSort((prev) => toggleSort(prev, k, 'desc'))}
                        />
                        <SortableTh
                          label="Kos (RM)"
                          sortKey="cost"
                          align="right"
                          currentSort={usageSort}
                          onSort={(k) => setUsageSort((prev) => toggleSort(prev, k, 'desc'))}
                        />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsage.map((u) => {
                        const dur =
                          u.durationDays !== undefined && u.durationDays !== null
                            ? u.durationDays
                            : calculateDaysBetween(u.usageDate, u.replacedDate);
                        return (
                          <tr key={u.id}>
                            <td className="py-2.5 px-4 font-mono tabular-nums">
                              {formatDateMY(u.usageDate)}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums">
                              {formatDateMY(u.replacedDate)}
                            </td>
                            <td className="py-2.5 px-4 font-semibold text-slate-900">
                              {assetMap.get(u.assetId)?.name || '-'}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">{u.usageType}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {u.quantity} {u.unit}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                              {dur !== undefined ? `${dur} hari` : '-'}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                              {u.cost !== undefined ? formatRM(u.cost) : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
