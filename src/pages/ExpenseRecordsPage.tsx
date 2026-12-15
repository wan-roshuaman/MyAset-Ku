import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Layers,
  PieChart as PieIcon,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingUp,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { SortableTh, toggleSort, type SortState } from '../components/SortableTh';
import { useAuth } from '../contexts/AuthContext';
import { subscribeCategories } from '../services/firestoreService';
import { subscribePurchases } from '../services/transactionService';
import type { Category, Purchase } from '../types';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';

type PurchaseSortKey = 'purchaseDate' | 'itemName' | 'supplier' | 'quantity' | 'totalPrice';

const CATEGORY_COLORS = [
  '#059669', // Emerald
  '#2563EB', // Blue
  '#7C3AED', // Purple
  '#D97706', // Amber
  '#DC2626', // Red
  '#0D9488', // Teal
  '#4F46E5', // Indigo
  '#DB2777', // Pink
  '#65A30D', // Lime
  '#9333EA', // Violet
  '#EA580C', // Orange
  '#0284C7', // Sky
  '#16A34A', // Green
  '#CA8A04', // Yellow
  '#475569', // Slate
];

type PeriodFilter =
  'HARI_INI' |
  'MINGGU_INI' |
  'BULAN_INI' |
  'TAHUN_INI' |
  'SEMUA' |
  'CUSTOM';

interface CategoryCatalogItem extends Category {
  totalSpent: number;
  transactionCount: number;
  percentage: number;
  items: Purchase[];
  color: string;
}

export function ExpenseRecordsPage() {
  const { family, profile } = useAuth();
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('BULAN_INI');
  const [categoryFilter, setCategoryFilter] = useState('SEMUA');
  const [sourceFilter, setSourceFilter] = useState('SEMUA');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Drilldown Modal for Category
  const [selectedCategoryModal, setSelectedCategoryModal] = useState<CategoryCatalogItem | null>(null);

  // Table pagination & sorting
  const [tableSort, setTableSort] = useState<SortState<PurchaseSortKey>>({
    key: 'purchaseDate',
    dir: 'desc',
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Comparison Tab view
  const [comparisonTab, setComparisonTab] = useState<'MINGGUAN' | 'BULANAN' | 'TAHUNAN'>('BULANAN');
  const [refreshTick, setRefreshTick] = useState(0);

  React.useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsubPurchases = subscribePurchases(family.id, profile.uid, (items) => {
      setPurchases(items || []);
      setLoading(false);
    });
    const unsubCats = subscribeCategories(family.id, profile.uid, (cats) => {
      setCategories(cats || []);
    });
    return () => {
      unsubPurchases();
      unsubCats();
    };
  }, [family, profile, refreshTick]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    (categories || []).forEach((c) => {
      if (c && c.id) map.set(c.id, c.name || 'Kategori');
      if (c && c.name) map.set(c.name, c.name);
      if (c && c.code) map.set(c.code, c.name);
    });
    return map;
  }, [categories]);

  const resolveCategoryName = (p: Purchase) => {
    if (!p || !p.categoryId) return 'Lain-lain';
    if (categoryMap.has(p.categoryId)) return categoryMap.get(p.categoryId)!;
    return p.categoryId;
  };

  const matchesPeriod = (dateStr?: string) => {
    if (!dateStr) return periodFilter === 'SEMUA';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return periodFilter === 'SEMUA';

    const now = new Date();
    const todayIso = toISODate(now);

    if (periodFilter === 'HARI_INI') {
      return dateStr === todayIso;
    }
    if (periodFilter === 'MINGGU_INI') {
      const startOfWeek = new Date(now);
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      startOfWeek.setDate(diff);
      startOfWeek.setHours(0, 0, 0, 0);
      return d >= startOfWeek && d <= now;
    }
    if (periodFilter === 'BULAN_INI') {
      const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      return dateStr.startsWith(curMonth);
    }
    if (periodFilter === 'TAHUN_INI') {
      const curYear = String(now.getFullYear());
      return dateStr.startsWith(curYear);
    }
    if (periodFilter === 'CUSTOM') {
      if (startDate && dateStr < startDate) return false;
      if (endDate && dateStr > endDate) return false;
      return true;
    }
    return true;
  };

  const filteredPurchases = useMemo(() => {
    const q = (searchTerm || '').trim().toLowerCase();
    return (purchases || []).filter((p) => {
      if (!p) return false;
      if (!matchesPeriod(p.purchaseDate)) return false;
      if (categoryFilter !== 'SEMUA') {
        const catName = resolveCategoryName(p);
        const catObj = (categories || []).find((c) => c && (c.id === categoryFilter || c.name === categoryFilter));
        if (catObj && catName !== catObj.name) return false;
      }
      if (sourceFilter !== 'SEMUA') {
        const isResit = (p.notes || '').toLowerCase().includes('resit pintar');
        if (sourceFilter === 'RESIT_PINTAR' && !isResit) return false;
        if (sourceFilter === 'MANUAL' && isResit) return false;
      }
      if (!q) return true;
      const catName = resolveCategoryName(p);
      return (
        (p.itemName || '').toLowerCase().includes(q) ||
        (p.purchaseCode || '').toLowerCase().includes(q) ||
        (p.supplier || '').toLowerCase().includes(q) ||
        (p.receiptNumber || '').toLowerCase().includes(q) ||
        catName.toLowerCase().includes(q)
      );
    });
  }, [purchases, periodFilter, categoryFilter, sourceFilter, searchTerm, startDate, endDate, categories]);

  const kpiData = useMemo(() => {
    const now = new Date();
    const todayIso = toISODate(now);
    const curMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const curYearKey = String(now.getFullYear());

    const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

    const prevYearKey = String(now.getFullYear() - 1);

    const safePurchases = purchases || [];

    const todayTotal = safePurchases
      .filter((p) => p && (p.purchaseDate || '') === todayIso)
      .reduce((s, p) => s + (p.totalPrice || 0), 0);

    const monthPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '').startsWith(curMonthKey));
    const monthTotal = monthPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);

    const prevMonthPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '').startsWith(prevMonthKey));
    const prevMonthTotal = prevMonthPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);
    const monthChangePct = prevMonthTotal === 0 ? 0 : ((monthTotal - prevMonthTotal) / prevMonthTotal) * 100;

    const yearPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '').startsWith(curYearKey));
    const yearTotal = yearPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);

    const prevYearPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '').startsWith(prevYearKey));
    const prevYearTotal = prevYearPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);
    const yearChangePct = prevYearTotal === 0 ? 0 : ((yearTotal - prevYearTotal) / prevYearTotal) * 100;

    const allTimeTotal = safePurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);

    const catSumMap = new Map<string, number>();
    safePurchases.forEach((p) => {
      if (!p) return;
      const cName = resolveCategoryName(p);
      catSumMap.set(cName, (catSumMap.get(cName) || 0) + (p.totalPrice || 0));
    });

    let highestCatName = 'Tiada';
    let highestCatAmount = 0;
    catSumMap.forEach((amt, name) => {
      if (amt > highestCatAmount) {
        highestCatAmount = amt;
        highestCatName = name;
      }
    });

    const avgTransaction = safePurchases.length > 0 ? allTimeTotal / safePurchases.length : 0;
    const monthlyAvg = yearTotal / Math.max(1, new Date().getMonth() + 1);

    return {
      todayTotal,
      todayCount: safePurchases.filter((p) => p && (p.purchaseDate || '') === todayIso).length,
      monthTotal,
      monthChangePct,
      yearTotal,
      yearChangePct,
      allTimeTotal,
      allTimeCount: safePurchases.length,
      highestCatName,
      highestCatAmount,
      avgTransaction,
      monthlyAvg,
    };
  }, [purchases, categories]);

  const categoryCatalog: CategoryCatalogItem[] = useMemo(() => {
    const totalAll = filteredPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0) || 1;
    const map = new Map<string, { total: number; count: number; items: Purchase[] }>();

    (categories || []).forEach((cat) => {
      if (cat && cat.name) {
        map.set(cat.name, { total: 0, count: 0, items: [] });
      }
    });

    filteredPurchases.forEach((p) => {
      if (!p) return;
      const cName = resolveCategoryName(p);
      if (!map.has(cName)) {
        map.set(cName, { total: 0, count: 0, items: [] });
      }
      const entry = map.get(cName)!;
      entry.total += p.totalPrice || 0;
      entry.count += 1;
      entry.items.push(p);
    });

    return (categories || []).map((cat, idx) => {
      const data = map.get(cat.name) || { total: 0, count: 0, items: [] };
      const pct = (data.total / totalAll) * 100;
      return {
        ...cat,
        totalSpent: data.total,
        transactionCount: data.count,
        percentage: Number(pct.toFixed(1)),
        items: data.items,
        color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
      };
    }).sort((a, b) => b.totalSpent - a.totalSpent);
  }, [categories, filteredPurchases]);

  const chartData = useMemo(() => {
    return categoryCatalog
      .filter((c) => c.totalSpent > 0)
      .map((c) => ({
        name: c.name,
        value: c.totalSpent,
        count: c.transactionCount,
        color: c.color,
      }));
  }, [categoryCatalog]);

  const trendChartData = useMemo(() => {
    const dateMap = new Map<string, number>();
    filteredPurchases.forEach((p) => {
      if (!p) return;
      const d = p.purchaseDate || 'Lain-lain';
      dateMap.set(d, (dateMap.get(d) || 0) + (p.totalPrice || 0));
    });

    let runningTotal = 0;
    return Array.from(dateMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, amount]) => {
        runningTotal += amount;
        return {
          date: formatDateMY(date),
          rawDate: date,
          amount,
          cumulative: runningTotal,
        };
      });
  }, [filteredPurchases]);

  const sortedPurchases = useMemo(() => {
    const dir = tableSort.dir === 'asc' ? 1 : -1;
    return [...filteredPurchases].sort((a, b) => {
      if (!a || !b) return 0;
      switch (tableSort.key) {
        case 'itemName':
          return (a.itemName || '').localeCompare(b.itemName || '', 'ms') * dir;
        case 'supplier':
          return (a.supplier || '').localeCompare(b.supplier || '', 'ms') * dir;
        case 'quantity':
          return ((a.quantity || 0) - (b.quantity || 0)) * dir;
        case 'totalPrice':
          return ((a.totalPrice || 0) - (b.totalPrice || 0)) * dir;
        case 'purchaseDate':
        default: {
          const cmp = (a.purchaseDate || '').localeCompare(b.purchaseDate || '');
          if (cmp !== 0) return cmp * dir;
          return (a.purchaseCode || '').localeCompare(b.purchaseCode || '', 'ms') * dir;
        }
      }
    });
  }, [filteredPurchases, tableSort]);

  const totalPages = Math.max(1, Math.ceil(sortedPurchases.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPurchases = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedPurchases.slice(start, start + pageSize);
  }, [sortedPurchases, safePage, pageSize]);

  const comparisonStats = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const safePurchases = purchases || [];

    const getWeekRange = (date: Date) => {
      const d = new Date(date);
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(d.setDate(diff));
      monday.setHours(0, 0, 0, 0);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      sunday.setHours(23, 59, 59, 999);
      return { monday, sunday };
    };

    const { monday: curMon, sunday: curSun } = getWeekRange(now);
    const prevMon = new Date(curMon);
    prevMon.setDate(prevMon.getDate() - 7);
    const prevSun = new Date(curSun);
    prevSun.setDate(prevSun.getDate() - 7);

    const curWeekTotal = safePurchases
      .filter((p) => {
        if (!p || !p.purchaseDate) return false;
        const d = new Date(p.purchaseDate);
        return d >= curMon && d <= curSun;
      })
      .reduce((s, p) => s + (p.totalPrice || 0), 0);

    const prevWeekTotal = safePurchases
      .filter((p) => {
        if (!p || !p.purchaseDate) return false;
        const d = new Date(p.purchaseDate);
        return d >= prevMon && d <= prevSun;
      })
      .reduce((s, p) => s + (p.totalPrice || 0), 0);

    const weekDiff = curWeekTotal - prevWeekTotal;
    const weekPct = prevWeekTotal === 0 ? 0 : (weekDiff / prevWeekTotal) * 100;

    const curMonthKey = `${curYear}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevMonthDate = new Date(curYear, now.getMonth() - 1, 1);
    const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

    const curMonthTotal = safePurchases
      .filter((p) => p && (p.purchaseDate || '').startsWith(curMonthKey))
      .reduce((s, p) => s + (p.totalPrice || 0), 0);

    const prevMonthTotal = safePurchases
      .filter((p) => p && (p.purchaseDate || '').startsWith(prevMonthKey))
      .reduce((s, p) => s + (p.totalPrice || 0), 0);

    const monthDiff = curMonthTotal - prevMonthTotal;
    const monthPct = prevMonthTotal === 0 ? 0 : (monthDiff / prevMonthTotal) * 100;

    const curYearKey = String(curYear);
    const prevYearKey = String(curYear - 1);

    const curYearTotal = safePurchases
      .filter((p) => p && (p.purchaseDate || '').startsWith(curYearKey))
      .reduce((s, p) => s + (p.totalPrice || 0), 0);

    const prevYearTotal = safePurchases
      .filter((p) => p && (p.purchaseDate || '').startsWith(prevYearKey))
      .reduce((s, p) => s + (p.totalPrice || 0), 0);

    const yearDiff = curYearTotal - prevYearTotal;
    const yearPct = prevYearTotal === 0 ? 0 : (yearDiff / prevYearTotal) * 100;

    return {
      curWeekTotal,
      prevWeekTotal,
      weekDiff,
      weekPct,
      curMonthTotal,
      prevMonthTotal,
      monthDiff,
      monthPct,
      curYearTotal,
      prevYearTotal,
      yearDiff,
      yearPct,
    };
  }, [purchases]);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const summaryData = [
      ['MyAset-Ku - Laporan Rekod Perbelanjaan'],
      ['Tarikh Eksport:', new Date().toLocaleDateString('ms-MY')],
      [],
      ['Metrik', 'Nilai (RM)'],
      ['Jumlah Hari Ini', kpiData.todayTotal],
      ['Jumlah Bulan Ini', kpiData.monthTotal],
      ['Jumlah Tahun Ini', kpiData.yearTotal],
      ['Jumlah Keseluruhan', kpiData.allTimeTotal],
      ['Purata Bulanan', kpiData.monthlyAvg],
      ['Kategori Tertinggi', `${kpiData.highestCatName} (${formatRM(kpiData.highestCatAmount)})`],
      ['Jumlah Transaksi', kpiData.allTimeCount],
    ];
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan');

    const catData = [
      ['Kategori', 'Jumlah Perbelanjaan (RM)', 'Bilangan Transaksi', 'Peratus (%)'],
      ...categoryCatalog.map((c) => [c.name, c.totalSpent, c.transactionCount, c.percentage]),
    ];
    const wsCat = XLSX.utils.aoa_to_sheet(catData);
    XLSX.utils.book_append_sheet(wb, wsCat, 'Kategori');

    const txnData = [
      ['Bil', 'Tarikh', 'Kod', 'Nama Barang', 'Kategori', 'Pembekal', 'Kuantiti', 'Harga Seunit (RM)', 'Jumlah (RM)', 'Sumber'],
      ...filteredPurchases.map((p, i) => [
        i + 1,
        p.purchaseDate || '',
        p.purchaseCode,
        p.itemName,
        resolveCategoryName(p),
        p.supplier || '-',
        p.quantity || 1,
        p.unitPrice || 0,
        p.totalPrice || 0,
        (p.notes || '').toLowerCase().includes('resit pintar') ? 'Resit Pintar' : 'Manual',
      ]),
    ];
    const wsTxn = XLSX.utils.aoa_to_sheet(txnData);
    XLSX.utils.book_append_sheet(wb, wsTxn, 'Senarai Transaksi');

    const fileName = `MyAset-Ku_Rekod-Perbelanjaan_${toISODate(new Date())}.xlsx`;
    XLSX.writeFile(wb, fileName);
  };

  if (!family || !profile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">Rekod Perbelanjaan</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Analisis dan pemantauan perbelanjaan keluarga secara menyeluruh dan dinamik.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-xs font-semibold shadow-sm min-h-[44px]"
          >
            <RefreshCw className={`w-4 h-4 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            <span>Muat Semula</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm min-h-[44px]"
          >
            <Download className="w-4 h-4" />
            <span>Eksport Excel</span>
          </button>
        </div>
      </div>

      {/* Global Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari item, kod, kedai, no. resit..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Tempoh penapis"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as PeriodFilter)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            >
              <option value="HARI_INI">Hari Ini</option>
              <option value="MINGGU_INI">Minggu Ini</option>
              <option value="BULAN_INI">Bulan Ini</option>
              <option value="TAHUN_INI">Tahun Ini</option>
              <option value="SEMUA">Semua Rekod</option>
              <option value="CUSTOM">Julat Tarikh Tersuai</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Kategori penapis"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            >
              <option value="SEMUA">Semua Kategori ({(categories || []).length})</option>
              {(categories || []).map((cat) => cat && cat.id ? (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ) : null)}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Sumber transaksi"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
            >
              <option value="SEMUA">Semua Sumber</option>
              <option value="RESIT_PINTAR">Resit Pintar</option>
              <option value="MANUAL">Key-in Manual</option>
            </select>
          </div>
        </div>

        {periodFilter === 'CUSTOM' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
              <span className="font-semibold text-slate-700">Tarikh Mula:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 border border-slate-300 rounded-lg bg-white min-h-[44px]"
              />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
              <span className="font-semibold text-slate-700">Tarikh Tamat:</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 border border-slate-300 rounded-lg bg-white min-h-[44px]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Flashcard / KPI Cards (8 Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-blue-100 text-xs font-semibold">
            <span>PERBELANJAAN HARI INI</span>
            <Calendar className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.todayTotal)}
          </div>
          <div className="text-[11px] text-blue-200">
            {kpiData.todayCount} transaksi direkodkan hari ini
          </div>
        </div>

        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-emerald-100 text-xs font-semibold">
            <span>PERBELANJAAN MINGGU INI</span>
            <TrendingUp className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(comparisonStats.curWeekTotal)}
          </div>
          <div className="text-[11px] text-emerald-200 flex items-center gap-1">
            {comparisonStats.weekPct >= 0 ? (
              <span className="inline-flex items-center text-emerald-100 font-semibold"><ArrowUpRight className="w-3.5 h-3.5" /> +{comparisonStats.weekPct.toFixed(1)}%</span>
            ) : (
              <span className="inline-flex items-center text-emerald-100 font-semibold"><ArrowDownRight className="w-3.5 h-3.5" /> {comparisonStats.weekPct.toFixed(1)}%</span>
            )}
            <span>vs minggu lalu</span>
          </div>
        </div>

        <div className="bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-purple-100 text-xs font-semibold">
            <span>PERBELANJAAN BULAN INI</span>
            <BarChart3 className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.monthTotal)}
          </div>
          <div className="text-[11px] text-purple-200 flex items-center gap-1">
            {kpiData.monthChangePct >= 0 ? (
              <span className="inline-flex items-center text-purple-100 font-semibold"><ArrowUpRight className="w-3.5 h-3.5" /> +{kpiData.monthChangePct.toFixed(1)}%</span>
            ) : (
              <span className="inline-flex items-center text-purple-100 font-semibold"><ArrowDownRight className="w-3.5 h-3.5" /> {kpiData.monthChangePct.toFixed(1)}%</span>
            )}
            <span>vs bulan lalu</span>
          </div>
        </div>

        <div className="bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-amber-100 text-xs font-semibold">
            <span>PERBELANJAAN TAHUN INI</span>
            <Layers className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.yearTotal)}
          </div>
          <div className="text-[11px] text-amber-100 flex items-center gap-1">
            {kpiData.yearChangePct >= 0 ? (
              <span className="inline-flex items-center font-semibold"><ArrowUpRight className="w-3.5 h-3.5" /> +{kpiData.yearChangePct.toFixed(1)}%</span>
            ) : (
              <span className="inline-flex items-center font-semibold"><ArrowDownRight className="w-3.5 h-3.5" /> {kpiData.yearChangePct.toFixed(1)}%</span>
            )}
            <span>vs tahun lalu</span>
          </div>
        </div>

        <div className="bg-gradient-to-br from-teal-600 to-cyan-800 text-white rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-teal-100 text-xs font-semibold">
            <span>JUMLAH KESELURUHAN</span>
            <ShoppingBag className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.allTimeTotal)}
          </div>
          <div className="text-[11px] text-teal-200">
            {kpiData.allTimeCount} keseluruhan transaksi diluluskan
          </div>
        </div>

        <div className="bg-gradient-to-br from-rose-600 to-pink-700 text-white rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-rose-100 text-xs font-semibold">
            <span>KATEGORI TERTINGGI</span>
            <TrendingUp className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-display text-lg font-bold tracking-tight truncate">
            {kpiData.highestCatName}
          </div>
          <div className="font-mono text-xs font-semibold text-rose-100 tabular-nums">
            {formatRM(kpiData.highestCatAmount)}
          </div>
        </div>

        <div className="bg-gradient-to-br from-violet-600 to-purple-800 text-white rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-violet-100 text-xs font-semibold">
            <span>PURATA PERBELANJAAN</span>
            <PieIcon className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.monthlyAvg)} <span className="text-xs font-normal">/bulan</span>
          </div>
          <div className="text-[11px] text-violet-200">
            Purata {formatRM(kpiData.avgTransaction)} setiap transaksi
          </div>
        </div>

        <div className="bg-gradient-to-br from-slate-700 to-slate-900 text-white rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-300 text-xs font-semibold">
            <span>BILANGAN TRANSAKSI</span>
            <FileText className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {filteredPurchases.length}
          </div>
          <div className="text-[11px] text-slate-400">
            Transaksi aktif mengikut penapis semasa
          </div>
        </div>
      </div>

      {/* Katalog Kategori Perbelanjaan (Grid Cards) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Katalog Kategori Perbelanjaan Dinamik ({categoryCatalog.length})
            </h3>
            <p className="text-xs text-slate-500">
              Klik pada kad kategori untuk melihat senarai terperinci barangan di bawah kategori tersebut.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {categoryCatalog.map((cat) => cat && cat.id ? (
            <div
              key={cat.id}
              onClick={() => setSelectedCategoryModal(cat)}
              className="bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl p-4 cursor-pointer transition-all hover:shadow-md space-y-3 relative overflow-hidden"
            >
              <div
                className="absolute top-0 left-0 bottom-0 w-1.5"
                style={{ backgroundColor: cat.color }}
              />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">{cat.name}</div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {cat.description || 'Kategori rasmi'}
                  </div>
                </div>
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0 font-bold text-xs"
                  style={{ backgroundColor: cat.color }}
                >
                  {(cat.name || 'KT').slice(0, 2).toUpperCase()}
                </div>
              </div>

              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Jumlah:</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {formatRM(cat.totalSpent)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Sumbangan:</span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                    {cat.percentage}%
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Transaksi:</span>
                  <span className="font-mono text-slate-700 tabular-nums">{cat.transactionCount}</span>
                </div>
              </div>

              {/* Progress bar */}
              <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, cat.percentage)}%`, backgroundColor: cat.color }}
                />
              </div>
            </div>
          ) : null)}
        </div>
      </div>

      {/* Visualisasi Data (Recharts) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pie / Donut Chart */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm min-w-0">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Komposisi Perbelanjaan Mengikut Kategori
            </h3>
            <p className="text-xs text-slate-500">Taburan peratusan nilai RM bagi setiap kategori aktif.</p>
          </div>

          {chartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Tiada data perbelanjaan untuk carta pai.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    outerRadius={76}
                    innerRadius={42}
                    paddingAngle={2}
                  >
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => formatRM(Number(val) || 0)} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Bar Chart */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm min-w-0">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Perbandingan Jumlah Perbelanjaan Kategori
            </h3>
            <p className="text-xs text-slate-500">Graf bar perbandingan nilai ringgit mengikut kategori.</p>
          </div>

          {chartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Tiada data perbelanjaan untuk carta bar.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 35 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" interval={0} angle={-25} textAnchor="end" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val) => formatRM(Number(val) || 0)} />
                  <Bar dataKey="value" fill="#059669" radius={[4, 4, 0, 0]}>
                    {chartData.map((entry, index) => (
                      <Cell key={`bar-${index}`} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Trend Line & Area Chart */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm min-w-0">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900">
            Trend Perbelanjaan &amp; Pertumbuhan Terkumpul
          </h3>
          <p className="text-xs text-slate-500">Analisis aliran perbelanjaan mengikut tarikh transaksi.</p>
        </div>

        {trendChartData.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
            Tiada data trend untuk dipaparkan.
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendChartData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val) => formatRM(Number(val) || 0)} />
                <Legend />
                <Area type="monotone" dataKey="cumulative" name="Terkumpul (RM)" stroke="#059669" fill="#10B981" fillOpacity={0.2} />
                <Line type="monotone" dataKey="amount" name="Harian (RM)" stroke="#2563EB" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Analisis Perbandingan Perbelanjaan */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Analisis Perbandingan Perbelanjaan
            </h3>
            <p className="text-xs text-slate-500">
              Bandingkan prestasi perbelanjaan mingguan, bulanan dan tahunan secara automatik.
            </p>
          </div>
          <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-medium">
            {[
              { id: 'MINGGUAN', label: 'Mingguan' },
              { id: 'BULANAN', label: 'Bulanan' },
              { id: 'TAHUNAN', label: 'Tahunan' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setComparisonTab(tab.id as any)}
                className={`px-3 py-2 rounded-lg transition-colors min-h-[40px] text-center ${
                  comparisonTab === tab.id
                    ? 'bg-white text-emerald-700 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {comparisonTab === 'MINGGUAN' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Minggu Semasa</div>
              <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {formatRM(comparisonStats.curWeekTotal)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Minggu Lalu</div>
              <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {formatRM(comparisonStats.prevWeekTotal)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Perbezaan &amp; Peratus</div>
              <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums flex items-center gap-1.5">
                <span>{formatRM(comparisonStats.weekDiff)}</span>
                <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                  {comparisonStats.weekPct >= 0 ? `+${comparisonStats.weekPct.toFixed(1)}%` : `${comparisonStats.weekPct.toFixed(1)}%`}
                </span>
              </div>
            </div>
          </div>
        )}

        {comparisonTab === 'BULANAN' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Bulan Semasa</div>
              <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {formatRM(comparisonStats.curMonthTotal)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Bulan Lalu</div>
              <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {formatRM(comparisonStats.prevMonthTotal)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Perbezaan &amp; Peratus</div>
              <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums flex items-center gap-1.5">
                <span>{formatRM(comparisonStats.monthDiff)}</span>
                <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                  {comparisonStats.monthPct >= 0 ? `+${comparisonStats.monthPct.toFixed(1)}%` : `${comparisonStats.monthPct.toFixed(1)}%`}
                </span>
              </div>
            </div>
          </div>
        )}

        {comparisonTab === 'TAHUNAN' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Tahun Semasa</div>
              <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {formatRM(comparisonStats.curYearTotal)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Tahun Lalu</div>
              <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {formatRM(comparisonStats.prevYearTotal)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="text-xs text-slate-500 font-medium">Perbezaan &amp; Peratus</div>
              <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums flex items-center gap-1.5">
                <span>{formatRM(comparisonStats.yearDiff)}</span>
                <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                  {comparisonStats.yearPct >= 0 ? `+${comparisonStats.yearPct.toFixed(1)}%` : `${comparisonStats.yearPct.toFixed(1)}%`}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Jadual Rekod Perbelanjaan Terperinci */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Senarai Rekod Perbelanjaan ({filteredPurchases.length})
            </h3>
            <p className="text-xs text-slate-500">Transaksi rasmi yang telah diluluskan dalam sistem.</p>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuatkan rekod perbelanjaan...</div>
        ) : filteredPurchases.length === 0 ? (
          <div className="p-10 text-center">
            <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <div className="text-sm font-semibold text-slate-800">Tiada Rekod Perbelanjaan Ditemui</div>
            <p className="text-xs text-slate-500 mt-1">Cuba tukar penapis tempoh atau tambah rekod baharu.</p>
          </div>
        ) : (
          <>
            {/* Paparan Kad Mudah Alih */}
            <div className="lg:hidden divide-y divide-slate-200">
              {paginatedPurchases.map((p) => {
                if (!p) return null;
                const isResit = (p.notes || '').toLowerCase().includes('resit pintar');
                return (
                  <div key={p.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 break-words">{p.itemName}</div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {formatDateMY(p.purchaseDate)} · {p.purchaseCode}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                          {formatRM(p.totalPrice)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {p.quantity} × {formatRM(p.unitPrice)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-800">
                        {resolveCategoryName(p)}
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${
                          isResit ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isResit ? 'Resit Pintar' : 'Manual'}
                      </span>
                      {p.supplier && (
                        <span className="text-slate-600 truncate">Pembekal: {p.supplier}</span>
                      )}
                    </div>

                    {p.receiptUrl && (
                      <div className="pt-1">
                        <a
                          href={p.receiptUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50/50 text-emerald-700 text-xs font-medium min-h-[38px]"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Lihat Resit</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Paparan Jadual Desktop */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <SortableTh
                      label="Tarikh & Kod"
                      sortKey="purchaseDate"
                      currentSort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k, 'desc'))}
                    />
                    <SortableTh
                      label="Nama Barang"
                      sortKey="itemName"
                      currentSort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k))}
                    />
                    <th className="py-3 px-4">Kategori</th>
                    <SortableTh
                      label="Pembekal"
                      sortKey="supplier"
                      currentSort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k))}
                    />
                    <SortableTh
                      label="Ktt × Harga"
                      sortKey="quantity"
                      align="right"
                      currentSort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k, 'desc'))}
                    />
                    <SortableTh
                      label="Jumlah (RM)"
                      sortKey="totalPrice"
                      align="right"
                      currentSort={tableSort}
                      onSort={(k) => setTableSort((prev) => toggleSort(prev, k, 'desc'))}
                    />
                    <th className="py-3 px-4">Sumber</th>
                    <th className="py-3 px-4 text-right">Tindakan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedPurchases.map((p) => p ? (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-medium text-slate-900 tabular-nums">
                          {formatDateMY(p.purchaseDate)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5">{p.purchaseCode}</div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{p.itemName}</td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-800">
                          {resolveCategoryName(p)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{p.supplier || '-'}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-600 tabular-nums">
                        {p.quantity} × {formatRM(p.unitPrice)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {formatRM(p.totalPrice)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${(p.notes || '').toLowerCase().includes('resit pintar') ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700'}`}>
                          {(p.notes || '').toLowerCase().includes('resit pintar') ? 'Resit Pintar' : 'Manual'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {p.receiptUrl ? (
                          <a
                            href={p.receiptUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Resit</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-slate-400">Tiada resit</span>
                        )}
                      </td>
                    </tr>
                  ) : null)}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Pagination */}
        {!loading && filteredPurchases.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="tabular-nums">
                Memaparkan {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredPurchases.length)} daripada {filteredPurchases.length} rekod
              </span>
              <select
                aria-label="Bilangan rekod per halaman"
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
        )}
      </div>

      {/* Category Drilldown Modal */}
      {selectedCategoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 no-print">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-xl border border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Butiran Kategori: {selectedCategoryModal.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Jumlah Perbelanjaan: <strong className="font-mono text-emerald-700">{formatRM(selectedCategoryModal.totalSpent)}</strong> ({selectedCategoryModal.transactionCount} transaksi)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCategoryModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedCategoryModal.items.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Tiada rekod pembelian di bawah kategori ini bagi penapis semasa.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {selectedCategoryModal.items.map((item) => item ? (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">{item.itemName}</div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        {formatDateMY(item.purchaseDate)} · {item.supplier || 'Kedai Am'} · {item.quantity} × {formatRM(item.unitPrice)}
                      </div>
                    </div>
                    <div className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                      {formatRM(item.totalPrice)}
                    </div>
                  </div>
                ) : null)}
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedCategoryModal(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-white text-xs font-semibold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
