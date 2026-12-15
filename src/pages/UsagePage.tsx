import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Flame,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { SortableTh, toggleSort, type SortState } from '../components/SortableTh';
import { useAuth } from '../contexts/AuthContext';
import { subscribeAssets } from '../services/assetService';
import {
  exportUsageLogsWorkbook,
  formatImportSummaryMessage,
  importUsageLogsFromFile,
} from '../services/excelDataService';
import {
  calculateDaysBetween,
  createUsageLog,
  subscribeUsageLogs,
  updateUsageLog,
  type UsageLogInput,
} from '../services/transactionService';
import type { Asset, UsageLog, UsageType } from '../types';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';

type UsageSortKey = 'usageDate' | 'assetName' | 'duration' | 'quantity' | 'odometer' | 'cost';

const CONFIGURABLE_UNITS = [
  'Tong',
  'Unit',
  'Liter',
  'Kilogram',
  'Kilowatt-hour (kWh)',
  'Kilometer (km)',
  'Hari',
  'Jam',
];

const USAGE_TYPE_LABELS: Record<UsageType, string> = {
  GAS_LPG: 'Tong Gas LPG',
  KENDERAAN: 'Kenderaan / Motosikal',
  PERALATAN: 'Peralatan Rumah / Elektrik',
  LAIN: 'Lain-lain',
};

const MONTH_SHORT_MY = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];

type UsageTab = 'SEMUA' | 'GAS_LPG' | 'KENDERAAN' | 'PERALATAN';

export function UsagePage() {
  const { family, profile } = useAuth();
  const [logs, setLogs] = useState<UsageLog[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<UsageTab>('SEMUA');
  const [searchTerm, setSearchTerm] = useState('');
  const [assetFilter, setAssetFilter] = useState('SEMUA');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [lpgYear, setLpgYear] = useState(String(new Date().getFullYear()));
  const [usageSort, setUsageSort] = useState<SortState<UsageSortKey>>({
    key: 'usageDate',
    dir: 'desc',
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<UsageLog | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Modal Form states
  const [assetId, setAssetId] = useState('');
  const [usageType, setUsageType] = useState<UsageType>('GAS_LPG');
  const [usageDate, setUsageDate] = useState(toISODate(new Date()));
  const [replacedDate, setReplacedDate] = useState('');
  const [durationDays, setDurationDays] = useState('');
  const [autoCalcDuration, setAutoCalcDuration] = useState(true);
  const [quantity, setQuantity] = useState('1');
  const [unitSelect, setUnitSelect] = useState('Tong');
  const [customUnit, setCustomUnit] = useState('');
  const [cost, setCost] = useState('');
  const [odometer, setOdometer] = useState('');
  const [notes, setNotes] = useState('');

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsubLogs = subscribeUsageLogs(family.id, profile.uid, (items) => {
      setLogs(items);
      setLoading(false);
    });
    const unsubAssets = subscribeAssets(family.id, profile.uid, setAssets);
    return () => {
      unsubLogs();
      unsubAssets();
    };
  }, [family, profile]);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const linkableAssets = useMemo(() => {
    const active = assets.filter((a) => a.status !== 'Diarkibkan');
    if (!usageType) return active.sort((a, b) => a.name.localeCompare(b.name, 'ms'));

    const filtered = active.filter((a) => {
      const combined = `${a.categoryName || ''} ${a.name} ${a.subcategory || ''}`.toLowerCase();
      if (usageType === 'GAS_LPG') {
        return combined.includes('gas') || combined.includes('lpg') || combined.includes('dapur') || combined.includes('tong');
      }
      if (usageType === 'KENDERAAN') {
        return combined.includes('kenderaan') || combined.includes('kereta') || combined.includes('motor') || combined.includes('vehicle') || combined.includes('car') || combined.includes('bike') || combined.includes('transport');
      }
      if (usageType === 'PERALATAN') {
        return combined.includes('peralatan') || combined.includes('elektrik') || combined.includes('rumah') || combined.includes('appliance') || combined.includes('home') || combined.includes('aircond') || combined.includes('penapis') || combined.includes('peti') || combined.includes('mesin');
      }
      return true;
    });

    return (filtered.length > 0 ? filtered : active).sort((a, b) => a.name.localeCompare(b.name, 'ms'));
  }, [assets, usageType]);

  const availableLpgYears = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear())]);
    logs.forEach((l) => {
      if (l.usageType === 'GAS_LPG' && l.usageDate && l.usageDate.length >= 4) {
        years.add(l.usageDate.slice(0, 4));
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [logs]);

  // LPG Cylinder Real-Time Analytics
  const lpgStats = useMemo(() => {
    const now = new Date();
    const curMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const lpgLogs = logs.filter((l) => l.usageType === 'GAS_LPG');

    const monthLogs = lpgLogs.filter((l) => {
      const targetDate = l.replacedDate || l.usageDate || '';
      return targetDate.startsWith(curMonthPrefix);
    });
    const monthCount = monthLogs.reduce((sum, l) => sum + (l.quantity || 1), 0);
    const monthSpend = monthLogs.reduce((sum, l) => sum + (l.cost || 0), 0);

    const totalSpendAllTime = lpgLogs.reduce((sum, l) => sum + (l.cost || 0), 0);
    const totalCylinders = lpgLogs.reduce((sum, l) => sum + (l.quantity || 1), 0);
    const avgCostPerCylinder = totalCylinders > 0 ? totalSpendAllTime / totalCylinders : 0;

    const durations: number[] = [];
    lpgLogs.forEach((l) => {
      if (l.durationDays !== undefined && l.durationDays !== null) {
        durations.push(l.durationDays);
      } else {
        const calc = calculateDaysBetween(l.usageDate, l.replacedDate);
        if (calc !== undefined) durations.push(calc);
      }
    });
    const avgDurationDays =
      durations.length > 0
        ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length)
        : null;

    // Monthly chart for selected year
    const chartData = MONTH_SHORT_MY.map((short, idx) => {
      const mPrefix = `${lpgYear}-${String(idx + 1).padStart(2, '0')}`;
      const list = lpgLogs.filter((l) => (l.replacedDate || l.usageDate || '').startsWith(mPrefix));
      const tong = list.reduce((s, l) => s + (l.quantity || 1), 0);
      const kos = list.reduce((s, l) => s + (l.cost || 0), 0);
      return {
        bulan: short,
        tong,
        kos,
      };
    });

    return {
      totalRecords: lpgLogs.length,
      monthCount,
      monthSpend,
      totalSpendAllTime,
      avgCostPerCylinder,
      avgDurationDays,
      durationSampleCount: durations.length,
      chartData,
      hasChartData: chartData.some((c) => c.tong > 0 || c.kos > 0),
    };
  }, [logs, lpgYear]);

  // Overall Usage KPIs
  const overallStats = useMemo(() => {
    const now = new Date();
    const curMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const monthCost = logs
      .filter((l) => (l.usageDate || '').startsWith(curMonthPrefix))
      .reduce((sum, l) => sum + (l.cost || 0), 0);
    return {
      totalLogs: logs.length,
      monthCost,
    };
  }, [logs]);

  // Filtered usage logs
  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return logs.filter((l) => {
      if (activeTab !== 'SEMUA' && l.usageType !== activeTab) return false;
      if (assetFilter !== 'SEMUA' && l.assetId !== assetFilter) return false;
      if (startDate && (l.usageDate || '') < startDate) return false;
      if (endDate && (l.usageDate || '') > endDate) return false;

      if (!q) return true;
      const asset = assetMap.get(l.assetId);
      return (
        (asset?.name || '').toLowerCase().includes(q) ||
        (asset?.assetCode || '').toLowerCase().includes(q) ||
        USAGE_TYPE_LABELS[l.usageType].toLowerCase().includes(q) ||
        (l.unit || '').toLowerCase().includes(q) ||
        (l.notes || '').toLowerCase().includes(q)
      );
    });
  }, [logs, activeTab, assetFilter, startDate, endDate, searchTerm, assetMap]);

  const sortedLogs = useMemo(() => {
    const dir = usageSort.dir === 'asc' ? 1 : -1;
    const resolveDuration = (l: UsageLog) =>
      l.durationDays !== undefined && l.durationDays !== null
        ? l.durationDays
        : (calculateDaysBetween(l.usageDate, l.replacedDate) ?? -1);

    return [...filteredLogs].sort((a, b) => {
      switch (usageSort.key) {
        case 'assetName':
          return (
            (assetMap.get(a.assetId)?.name || '').localeCompare(
              assetMap.get(b.assetId)?.name || '',
              'ms'
            ) * dir
          );
        case 'duration':
          return (resolveDuration(a) - resolveDuration(b)) * dir;
        case 'quantity':
          return ((a.quantity || 0) - (b.quantity || 0)) * dir;
        case 'odometer':
          return ((a.odometer ?? -1) - (b.odometer ?? -1)) * dir;
        case 'cost':
          return ((a.cost ?? -1) - (b.cost ?? -1)) * dir;
        case 'usageDate':
        default:
          return (a.usageDate || '').localeCompare(b.usageDate || '') * dir;
      }
    });
  }, [filteredLogs, usageSort, assetMap]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, assetFilter, startDate, endDate, searchTerm, pageSize, usageSort]);

  const totalPages = Math.max(1, Math.ceil(sortedLogs.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedLogs = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedLogs.slice(start, start + pageSize);
  }, [sortedLogs, safePage, pageSize]);

  const filteredCostTotal = useMemo(
    () => filteredLogs.reduce((sum, l) => sum + (l.cost || 0), 0),
    [filteredLogs]
  );

  const openCreateModal = (defaultType?: UsageType) => {
    const chosenType: UsageType =
      defaultType || (activeTab !== 'SEMUA' ? activeTab : 'GAS_LPG');
    setEditingRecord(null);

    // Pick a smart default asset if possible
    const lpgAsset = linkableAssets.find(
      (a) =>
        a.name.toLowerCase().includes('gas') ||
        a.name.toLowerCase().includes('lpg') ||
        (a.categoryName || '').toLowerCase().includes('gas')
    );
    const defaultAssetId =
      assetFilter !== 'SEMUA'
        ? assetFilter
        : chosenType === 'GAS_LPG' && lpgAsset
          ? lpgAsset.id
          : linkableAssets[0]?.id || '';

    setAssetId(defaultAssetId);
    setUsageType(chosenType);
    setUsageDate(toISODate(new Date()));
    setReplacedDate('');
    setDurationDays('');
    setAutoCalcDuration(true);
    setQuantity('1');
    setUnitSelect(
      chosenType === 'GAS_LPG'
        ? 'Tong'
        : chosenType === 'KENDERAAN'
          ? 'Kilometer (km)'
          : 'Unit'
    );
    setCustomUnit('');
    setCost('');
    setOdometer('');
    setNotes('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (record: UsageLog) => {
    setEditingRecord(record);
    setAssetId(record.assetId);
    setUsageType(record.usageType);
    setUsageDate(record.usageDate || toISODate(new Date()));
    setReplacedDate(record.replacedDate || '');
    setDurationDays(
      record.durationDays !== undefined && record.durationDays !== null
        ? String(record.durationDays)
        : ''
    );
    setAutoCalcDuration(false);
    setQuantity(String(record.quantity ?? 1));
    if (CONFIGURABLE_UNITS.includes(record.unit)) {
      setUnitSelect(record.unit);
      setCustomUnit('');
    } else {
      setUnitSelect('TERSUI');
      setCustomUnit(record.unit);
    }
    setCost(record.cost !== undefined && record.cost !== null ? String(record.cost) : '');
    setOdometer(
      record.odometer !== undefined && record.odometer !== null ? String(record.odometer) : ''
    );
    setNotes(record.notes || '');
    setFormError('');
    setModalOpen(true);
  };

  const handleDatesChange = (nextStart: string, nextEnd: string) => {
    setUsageDate(nextStart);
    setReplacedDate(nextEnd);
    if (autoCalcDuration) {
      const days = calculateDaysBetween(nextStart, nextEnd);
      setDurationDays(days !== undefined ? String(days) : '');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!family || !profile) return;

    if (!assetId) {
      setFormError('Sila pilih aset berkaitan.');
      return;
    }
    if (!usageDate || usageDate.length < 8) {
      setFormError('Sila pilih tarikh penggunaan yang sah.');
      return;
    }
    if (replacedDate && replacedDate < usageDate) {
      setFormError('Tarikh ditukar / tamat tidak boleh lebih awal daripada tarikh mula.');
      return;
    }

    const qtyNum = Number(quantity);
    if (Number.isNaN(qtyNum) || qtyNum < 0) {
      setFormError('Kuantiti penggunaan tidak boleh negatif.');
      return;
    }

    const resolvedUnit = (unitSelect === 'TERSUI' ? customUnit : unitSelect).trim();
    if (!resolvedUnit) {
      setFormError('Sila nyatakan unit pengukuran.');
      return;
    }

    if (cost !== '' && (Number.isNaN(Number(cost)) || Number(cost) < 0)) {
      setFormError('Kos tidak boleh negatif.');
      return;
    }
    if (odometer !== '' && (Number.isNaN(Number(odometer)) || Number(odometer) < 0)) {
      setFormError('Bacaan odometer tidak sah.');
      return;
    }
    if (durationDays !== '' && (Number.isNaN(Number(durationDays)) || Number(durationDays) < 0)) {
      setFormError('Tempoh hari penggunaan tidak sah.');
      return;
    }

    const input: UsageLogInput = {
      assetId,
      usageType,
      usageDate,
      replacedDate: replacedDate || undefined,
      quantity: qtyNum,
      unit: resolvedUnit.slice(0, 32),
      cost: cost !== '' ? Number(cost) : '',
      odometer: odometer !== '' ? Number(odometer) : '',
      durationDays: durationDays !== '' ? Number(durationDays) : '',
      notes: notes.trim() || undefined,
    };

    setSubmitting(true);
    setFormError('');
    try {
      if (editingRecord) {
        await updateUsageLog(editingRecord, family, profile, input);
        setFeedback({
          type: 'success',
          message: 'Rekod penggunaan berjaya dikemas kini.',
        });
      } else {
        await createUsageLog(family, profile, input);
        setFeedback({
          type: 'success',
          message: 'Rekod penggunaan baharu berjaya disimpan.',
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Ralat semasa menyimpan rekod penggunaan.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportUsage = () => {
    if (!family || !isAdmin) return;
    const hasCustomFilter = Boolean(
      activeTab !== 'SEMUA' || searchTerm.trim() || assetFilter !== 'SEMUA' || startDate || endDate
    );
    const listToExport = hasCustomFilter ? filteredLogs : logs;
    exportUsageLogsWorkbook(listToExport, assets, family.name);
    setFeedback({
      type: 'success',
      message: `${listToExport.length} rekod penggunaan telah dimuat turun dalam fail Excel (.xlsx).`,
    });
  };

  const handleImportUsageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !family || !profile || !isAdmin) return;

    setImportingExcel(true);
    setFeedback(null);
    try {
      const summary = await importUsageLogsFromFile(file, family, profile, logs, assets);
      setFeedback({
        type: summary.skipped > 0 ? 'warning' : 'success',
        message: formatImportSummaryMessage('Rekod Penggunaan', summary),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memuat naik fail Excel penggunaan.',
      });
    } finally {
      setImportingExcel(false);
    }
  };

  if (!family || !profile) return null;

  const startIndex = filteredLogs.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, filteredLogs.length);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Rekod Penggunaan &amp; Penjejakan Tong Gas LPG
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Pantau penggunaan aset dengan unit fleksibel serta kiraan tempoh dan perbelanjaan bulanan tong gas LPG keluarga.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportUsage}
                disabled={loading}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap min-h-[44px]"
              >
                <Download className="w-4 h-4 text-emerald-700" />
                <span>Muat Turun</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportUsageFile}
                className="hidden"
                aria-label="Muat naik fail Excel penggunaan"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={importingExcel}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap min-h-[44px]"
              >
                <Upload className={`w-4 h-4 text-indigo-700 ${importingExcel ? 'animate-pulse' : ''}`} />
                <span>{importingExcel ? 'Memuat naik...' : 'Muat Naik'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            disabled={linkableAssets.length === 0}
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Rekod Penggunaan</span>
          </button>
        </div>
      </div>

      {linkableAssets.length === 0 && !loading && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <span>
            Sila daftarkan sekurang-kurangnya satu aset aktif (contohnya Tong Gas Dapur atau Kenderaan) sebelum merekod penggunaan.
          </span>
          <Link to="/aset" className="font-semibold text-amber-950 underline whitespace-nowrap">
            Pergi ke Pengurusan Aset
          </Link>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup mesej">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* LPG & Usage KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-amber-100">Pertukaran Gas LPG Bulan Ini</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {lpgStats.monthCount} tong
          </div>
          <div className="text-[11px] text-amber-100/90 mt-0.5 tabular-nums">
            {formatRM(lpgStats.monthSpend)} bulan semasa
          </div>
        </div>

        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-emerald-100">Purata Tempoh Guna LPG</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {lpgStats.avgDurationDays !== null ? `${lpgStats.avgDurationDays} hari` : '-'}
          </div>
          <div className="text-[11px] text-emerald-100/90 mt-0.5 tabular-nums">
            {lpgStats.durationSampleCount > 0
              ? `Berdasarkan ${lpgStats.durationSampleCount} kitaran lengkap`
              : 'Isi tarikh mula & tukar untuk kiraan'}
          </div>
        </div>

        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-blue-100">Purata Kos / Tong LPG</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {lpgStats.totalRecords > 0 ? formatRM(lpgStats.avgCostPerCylinder) : '-'}
          </div>
          <div className="text-[11px] text-blue-100/90 mt-0.5 tabular-nums">
            Jumlah gas: {formatRM(lpgStats.totalSpendAllTime)}
          </div>
        </div>

        <div className="bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-purple-100">Semua Rekod Penggunaan</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {overallStats.totalLogs}
          </div>
          <div className="text-[11px] text-purple-100/90 mt-0.5 tabular-nums">
            Kos bulan ini: {formatRM(overallStats.monthCost)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
        {(
          [
            { id: 'SEMUA', label: `Semua Penggunaan (${logs.length})` },
            { id: 'GAS_LPG', label: `Penjejakan Tong Gas LPG (${lpgStats.totalRecords})` },
            { id: 'KENDERAAN', label: 'Penggunaan Kenderaan' },
            { id: 'PERALATAN', label: 'Peralatan Rumah' },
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

      {/* Dedicated LPG Chart Section when viewing GAS_LPG or when LPG data exists on SEMUA */}
      {(activeTab === 'GAS_LPG' || lpgStats.totalRecords > 0) && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Trend Bulanan Pertukaran &amp; Perbelanjaan Tong Gas LPG ({lpgYear})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Dikira secara langsung daripada rekod penggunaan Tong Gas LPG di Firestore.
              </p>
            </div>
            <select
              aria-label="Pilih tahun trend LPG"
              value={lpgYear}
              onChange={(e) => setLpgYear(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[40px]"
            >
              {availableLpgYears.map((yr) => (
                <option key={yr} value={yr}>
                  Tahun {yr}
                </option>
              ))}
            </select>
          </div>

          {!lpgStats.hasChartData ? (
            <div className="h-48 flex items-center justify-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
              Tiada rekod pertukaran tong gas LPG direkodkan bagi tahun {lpgYear}.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={lpgStats.chartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="bulan" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis yAxisId="right" orientation="right" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip
                    formatter={(value, name) =>
                      String(name).includes('Kos')
                        ? formatRM(Number(value ?? 0))
                        : `${Number(value ?? 0)} tong`
                    }
                    contentStyle={{ fontSize: '12px', borderRadius: '8px' }}
                  />
                  <Bar yAxisId="left" dataKey="kos" name="Kos Gas LPG (RM)" fill="#16A34A" radius={[4, 4, 0, 0]} />
                  <Bar yAxisId="right" dataKey="tong" name="Bilangan Tong" fill="#0F172A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari aset, unit, jenis atau catatan..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            />
          </div>

          <div className="md:col-span-4">
            <select
              aria-label="Tapis mengikut aset"
              value={assetFilter}
              onChange={(e) => setAssetFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            >
              <option value="SEMUA">Semua Aset</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.assetCode})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <input
              type="date"
              aria-label="Tarikh mula tapisan"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            />
          </div>

          <div className="md:col-span-2">
            <input
              type="date"
              aria-label="Tarikh akhir tapisan"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div>
            Hasil tapisan:{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {filteredLogs.length} rekod
            </span>{' '}
            · Jumlah Kos:{' '}
            <span className="font-mono font-semibold text-emerald-700 tabular-nums">
              {formatRM(filteredCostTotal)}
            </span>
          </div>
          {(searchTerm || assetFilter !== 'SEMUA' || startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setAssetFilter('SEMUA');
                setStartDate('');
                setEndDate('');
              }}
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Set semula penapis
            </button>
          )}
        </div>
      </div>

      {/* Usage Records List */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Memuatkan rekod penggunaan aset...
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Activity className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-slate-800">Tiada Rekod Penggunaan Ditemui</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {logs.length === 0
              ? 'Belum ada rekod penggunaan aset atau pertukaran tong gas LPG direkodkan.'
              : 'Tiada rekod penggunaan yang sepadan dengan penapis tarikh atau aset anda.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <SortableTh
                    label="Tarikh Mula / Guna"
                    sortKey="usageDate"
                    currentSort={usageSort}
                    onSort={(k) => setUsageSort((prev) => toggleSort(prev, k, 'desc'))}
                  />
                  <SortableTh
                    label="Aset & Kategori Penggunaan"
                    sortKey="assetName"
                    currentSort={usageSort}
                    onSort={(k) => setUsageSort((prev) => toggleSort(prev, k))}
                  />
                  <SortableTh
                    label="Tarikh Ditukar & Tempoh"
                    sortKey="duration"
                    currentSort={usageSort}
                    onSort={(k) => setUsageSort((prev) => toggleSort(prev, k, 'desc'))}
                  />
                  <SortableTh
                    label="Kuantiti & Unit"
                    sortKey="quantity"
                    align="right"
                    currentSort={usageSort}
                    onSort={(k) => setUsageSort((prev) => toggleSort(prev, k, 'desc'))}
                  />
                  <SortableTh
                    label="Odometer"
                    sortKey="odometer"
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
                  <th className="py-3 px-4 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginatedLogs.map((l) => {
                  const asset = assetMap.get(l.assetId);
                  const computedDays =
                    l.durationDays !== undefined && l.durationDays !== null
                      ? l.durationDays
                      : calculateDaysBetween(l.usageDate, l.replacedDate);
                  const canEdit = isAdmin || l.createdBy === profile.uid;
                  return (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        {formatDateMY(l.usageDate)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">
                          {asset ? (
                            <Link
                              to={`/aset/${asset.id}`}
                              className="text-emerald-700 hover:underline"
                            >
                              {asset.name}
                            </Link>
                          ) : (
                            'Aset tidak ditemui'
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {USAGE_TYPE_LABELS[l.usageType]}
                          {l.notes ? ` · ${l.notes}` : ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono text-slate-700 tabular-nums">
                          {l.replacedDate ? formatDateMY(l.replacedDate) : '-'}
                        </div>
                        {computedDays !== undefined && (
                          <div className="text-[11px] text-emerald-700 font-mono font-medium mt-0.5 tabular-nums">
                            {computedDays} hari penggunaan
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-900 whitespace-nowrap tabular-nums">
                        {l.quantity} {l.unit}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-600 whitespace-nowrap tabular-nums">
                        {l.odometer !== undefined
                          ? `${l.odometer.toLocaleString('en-MY')} km`
                          : '-'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                        {l.cost !== undefined ? formatRM(l.cost) : '-'}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => openEditModal(l)}
                            className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium min-h-[36px]"
                            aria-label="Sunting rekod penggunaan"
                            title="Sunting"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Lihat sahaja</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="lg:hidden divide-y divide-slate-200">
            {paginatedLogs.map((l) => {
              const asset = assetMap.get(l.assetId);
              const computedDays =
                l.durationDays !== undefined && l.durationDays !== null
                  ? l.durationDays
                  : calculateDaysBetween(l.usageDate, l.replacedDate);
              const canEdit = isAdmin || l.createdBy === profile.uid;
              return (
                <div key={l.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {asset ? (
                          <Link
                            to={`/aset/${asset.id}`}
                            className="text-emerald-700 hover:underline"
                          >
                            {asset.name}
                          </Link>
                        ) : (
                          'Aset tidak ditemui'
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {USAGE_TYPE_LABELS[l.usageType]} ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatDateMY(l.usageDate)}
                        </span>
                      </div>
                    </div>
                    <div className="font-mono text-sm font-bold text-slate-900 whitespace-nowrap tabular-nums">
                      {l.cost !== undefined ? formatRM(l.cost) : '-'}
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1">
                    <div className="font-mono tabular-nums">
                      Kuantiti: {l.quantity} {l.unit}
                      {l.odometer !== undefined
                        ? ` · Odometer: ${l.odometer.toLocaleString('en-MY')} km`
                        : ''}
                    </div>
                    {(l.replacedDate || computedDays !== undefined) && (
                      <div className="font-mono text-emerald-700 tabular-nums">
                        {l.replacedDate ? `Ditukar: ${formatDateMY(l.replacedDate)}` : ''}
                        {l.replacedDate && computedDays !== undefined ? ' · ' : ''}
                        {computedDays !== undefined ? `Tempoh: ${computedDays} hari` : ''}
                      </div>
                    )}
                    {l.notes && <div className="text-slate-500">{l.notes}</div>}
                  </div>

                  {canEdit && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(l)}
                        className="inline-flex items-center justify-center p-2.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 min-h-[44px]"
                        aria-label="Sunting rekod penggunaan"
                        title="Sunting"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="tabular-nums">
                Memaparkan {startIndex}–{endIndex} daripada {filteredLogs.length} rekod
              </span>
              <select
                aria-label="Bilangan rekod penggunaan per halaman"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="px-2 py-1 border border-slate-300 rounded bg-white text-xs"
              >
                <option value={10}>10 / halaman</option>
                <option value={20}>20 / halaman</option>
                <option value={50}>50 / halaman</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-50 min-h-[36px]"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Sebelum</span>
              </button>
              <span className="px-2 font-mono tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-50 min-h-[36px]"
              >
                <span>Seterusnya</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Usage Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="usage-modal-title"
        >
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="usage-modal-title" className="text-base font-bold text-slate-900">
                {editingRecord ? 'Kemaskini Rekod Penggunaan' : 'Rekod Penggunaan Baharu'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Tutup modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori Penggunaan <span className="text-red-600">*</span>
                  </label>
                  <select
                    disabled={Boolean(editingRecord)}
                    value={usageType}
                    onChange={(e) => {
                      const next = e.target.value as UsageType;
                      setUsageType(next);
                      if (next === 'GAS_LPG') setUnitSelect('Tong');
                      else if (next === 'KENDERAAN') setUnitSelect('Kilometer (km)');
                      const newlyFiltered = assets.filter((a) => a.status !== 'Diarkibkan').filter((a) => {
                        const combined = `${a.categoryName || ''} ${a.name} ${a.subcategory || ''}`.toLowerCase();
                        if (next === 'GAS_LPG') return combined.includes('gas') || combined.includes('lpg') || combined.includes('dapur') || combined.includes('tong');
                        if (next === 'KENDERAAN') return combined.includes('kenderaan') || combined.includes('kereta') || combined.includes('motor') || combined.includes('vehicle') || combined.includes('car');
                        return true;
                      });
                      const best = newlyFiltered[0] || assets.filter((a) => a.status !== 'Diarkibkan')[0];
                      if (best) setAssetId(best.id);
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="GAS_LPG">Tong Gas LPG</option>
                    <option value="KENDERAAN">Kenderaan / Motosikal</option>
                    <option value="PERALATAN">Peralatan Rumah / Elektrik</option>
                    <option value="LAIN">Lain-lain</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Aset Berkaitan <span className="text-red-600">*</span>
                  </label>
                  <select
                    required
                    disabled={Boolean(editingRecord)}
                    value={assetId}
                    onChange={(e) => setAssetId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="">-- Pilih Aset --</option>
                    {linkableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.assetCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {usageType === 'GAS_LPG'
                      ? 'Tarikh Tong Mula Dipasang'
                      : 'Tarikh Penggunaan'}{' '}
                    <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={usageDate}
                    onChange={(e) => handleDatesChange(e.target.value, replacedDate)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {usageType === 'GAS_LPG'
                      ? 'Tarikh Tong Ditukar / Tamat'
                      : 'Tarikh Tamat / Ganti (Pilihan)'}
                  </label>
                  <input
                    type="date"
                    value={replacedDate}
                    onChange={(e) => handleDatesChange(usageDate, e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Tempoh Penggunaan (Hari)
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoCalcDuration}
                        onChange={(e) => {
                          setAutoCalcDuration(e.target.checked);
                          if (e.target.checked) {
                            const d = calculateDaysBetween(usageDate, replacedDate);
                            setDurationDays(d !== undefined ? String(d) : '');
                          }
                        }}
                      />
                      <span>Kira automatik</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={durationDays}
                    onChange={(e) => {
                      setAutoCalcDuration(false);
                      setDurationDays(e.target.value);
                    }}
                    placeholder="Contoh: 42"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kos (RM)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                    placeholder={usageType === 'GAS_LPG' ? 'Contoh: 26.60' : '0.00'}
                    className="w-full px-3 py-2 text-xs font-mono font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kuantiti <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit Pengukuran <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={unitSelect}
                    onChange={(e) => setUnitSelect(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    {CONFIGURABLE_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                    <option value="TERSUI">Unit Tersuai...</option>
                  </select>
                  {unitSelect === 'TERSUI' && (
                    <input
                      type="text"
                      required
                      maxLength={32}
                      value={customUnit}
                      onChange={(e) => setCustomUnit(e.target.value)}
                      placeholder="Masukkan nama unit (maks 32 aksara)"
                      className="w-full mt-2 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                    />
                  )}
                </div>

                {usageType === 'KENDERAAN' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Bacaan Odometer (km)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={odometer}
                      onChange={(e) => setOdometer(e.target.value)}
                      placeholder="Contoh: 58400"
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      usageType === 'GAS_LPG'
                        ? 'Contoh: Tong gas 14kg jenama Petronas untuk dapur utama'
                        : 'Sebarang catatan penggunaan...'
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              {editingRecord && (
                <p className="text-[11px] text-slate-500">
                  Nota: Kategori penggunaan dan aset asal tidak boleh diubah selepas rekod disimpan.
                </p>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold min-h-[44px]"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingRecord
                      ? 'Simpan Perubahan'
                      : 'Simpan Rekod Penggunaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
