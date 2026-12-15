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
import { subscribePurchases, subscribeReceipts } from '../services/transactionService';
import type { Category, Purchase, ReceiptRecord } from '../types';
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
  itemsSubtotal: number;
  taxAllocated: number;
  discountAllocated: number;
  totalSpent: number;
  transactionCount: number;
  percentage: number;
  items: Purchase[];
  color: string;
}

type ExpenseFlashcardKey =
  | 'TODAY'
  | 'WEEK'
  | 'MONTH'
  | 'YEAR'
  | 'ALL_TIME'
  | 'HIGHEST_CAT'
  | 'AVG'
  | 'FILTERED_COUNT';

interface MatchedReceiptEntry {
  receipt: ReceiptRecord;
  matchedPurchases: Purchase[];
  itemsSubtotal: number;
}

interface ActualSpendMetrics {
  itemsTotal: number;
  taxTotal: number;
  discountTotal: number;
  netAdjustment: number;
  actualTotal: number;
  receiptDetails: Array<{
    receipt: ReceiptRecord;
    share: number;
    taxAmount: number;
    discountAmount: number;
    itemsAmount: number;
    matchedCount: number;
  }>;
}

function getMondayOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function ExpenseRecordsPage() {
  const { family, profile } = useAuth();
  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('BULAN_INI');
  const [categoryFilter, setCategoryFilter] = useState('SEMUA');
  const [sourceFilter, setSourceFilter] = useState('SEMUA');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Drilldown Modals
  const [selectedCategoryModal, setSelectedCategoryModal] = useState<CategoryCatalogItem | null>(null);
  const [flashcardModal, setFlashcardModal] = useState<ExpenseFlashcardKey | null>(null);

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
    const unsubReceipts = subscribeReceipts(family.id, profile.uid, (items) => {
      setReceipts(items || []);
    });
    const unsubCats = subscribeCategories(family.id, profile.uid, (cats) => {
      setCategories(cats || []);
    });
    return () => {
      unsubPurchases();
      unsubReceipts();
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

  // Padankan resit aktif dengan item pembelian supaya cukai & diskaun resit hanya dikira bagi pembelian aktif
  const matchedReceiptEntries = useMemo<MatchedReceiptEntry[]>(() => {
    const safePurchases = purchases || [];
    const safeReceipts = [...(receipts || [])].sort((a, b) => {
      const cmp = (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
      if (cmp !== 0) return cmp;
      return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
    });

    const claimedIds = new Set<string>();
    const result: MatchedReceiptEntry[] = [];

    for (const r of safeReceipts) {
      if (!r) continue;
      let matched: Purchase[] = [];
      const rImg = (r.receiptImageUrl || '').trim();
      const rNum = (r.receiptNumber || '').trim();
      const rStore = (r.storeName || '').trim().toLowerCase();

      if (rImg) {
        matched = safePurchases.filter(
          (p) =>
            p &&
            !claimedIds.has(p.id) &&
            (p.receiptUrl || '').trim() === rImg &&
            (p.purchaseDate || '') === (r.purchaseDate || '')
        );
      }
      if (matched.length === 0 && rNum) {
        matched = safePurchases.filter(
          (p) =>
            p &&
            !claimedIds.has(p.id) &&
            (p.receiptNumber || '').trim() === rNum &&
            (p.purchaseDate || '') === (r.purchaseDate || '')
        );
      }
      if (matched.length === 0 && rStore) {
        matched = safePurchases.filter(
          (p) =>
            p &&
            !claimedIds.has(p.id) &&
            (p.purchaseDate || '') === (r.purchaseDate || '') &&
            (p.supplier || '').trim().toLowerCase() === rStore &&
            (p.notes || '').toLowerCase().includes('resit pintar')
        );
      }

      if (matched.length > 0) {
        matched.forEach((p) => claimedIds.add(p.id));
        const itemsSubtotal = matched.reduce((s, p) => s + (p.totalPrice || 0), 0);
        result.push({ receipt: r, matchedPurchases: matched, itemsSubtotal });
      }
    }

    return result;
  }, [purchases, receipts]);

  const computeActualMetrics = useMemo(() => {
    return (targetPurchases: Purchase[], applyTax = true): ActualSpendMetrics => {
      const itemsTotal = targetPurchases.reduce((s, p) => s + (p.totalPrice || 0), 0);
      let taxTotal = 0;
      let discountTotal = 0;
      const receiptDetails: ActualSpendMetrics['receiptDetails'] = [];

      if (applyTax && targetPurchases.length > 0) {
        const targetIdSet = new Set(targetPurchases.map((p) => p.id));
        for (const entry of matchedReceiptEntries) {
          const matchedInTarget = entry.matchedPurchases.filter((p) => targetIdSet.has(p.id));
          if (matchedInTarget.length === 0) continue;

          const itemsAmount = matchedInTarget.reduce((s, p) => s + (p.totalPrice || 0), 0);
          const share =
            entry.itemsSubtotal > 0
              ? itemsAmount / entry.itemsSubtotal
              : matchedInTarget.length / entry.matchedPurchases.length;
          const taxAmount = (entry.receipt.tax || 0) * share;
          const discountAmount = (entry.receipt.discount || 0) * share;

          taxTotal += taxAmount;
          discountTotal += discountAmount;

          receiptDetails.push({
            receipt: entry.receipt,
            share,
            taxAmount,
            discountAmount,
            itemsAmount,
            matchedCount: matchedInTarget.length,
          });
        }
      }

      const netAdjustment = taxTotal - discountTotal;
      const actualTotal = Math.max(0, itemsTotal + netAdjustment);
      return {
        itemsTotal,
        taxTotal,
        discountTotal,
        netAdjustment,
        actualTotal,
        receiptDetails,
      };
    };
  }, [matchedReceiptEntries]);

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

  const filteredMetrics = useMemo(
    () => computeActualMetrics(filteredPurchases, sourceFilter !== 'MANUAL'),
    [computeActualMetrics, filteredPurchases, sourceFilter]
  );

  const kpiData = useMemo(() => {
    const now = new Date();
    const todayIso = toISODate(now);
    const curMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const curYearKey = String(now.getFullYear());

    const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;
    const prevYearKey = String(now.getFullYear() - 1);

    const safePurchases = purchases || [];

    const todayPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '') === todayIso);
    const todayMetrics = computeActualMetrics(todayPurchases, true);

    const monthPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '').startsWith(curMonthKey));
    const monthMetrics = computeActualMetrics(monthPurchases, true);

    const prevMonthPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '').startsWith(prevMonthKey));
    const prevMonthMetrics = computeActualMetrics(prevMonthPurchases, true);
    const monthChangePct =
      prevMonthMetrics.actualTotal === 0
        ? 0
        : ((monthMetrics.actualTotal - prevMonthMetrics.actualTotal) / prevMonthMetrics.actualTotal) * 100;

    const yearPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '').startsWith(curYearKey));
    const yearMetrics = computeActualMetrics(yearPurchases, true);

    const prevYearPurchases = safePurchases.filter((p) => p && (p.purchaseDate || '').startsWith(prevYearKey));
    const prevYearMetrics = computeActualMetrics(prevYearPurchases, true);
    const yearChangePct =
      prevYearMetrics.actualTotal === 0
        ? 0
        : ((yearMetrics.actualTotal - prevYearMetrics.actualTotal) / prevYearMetrics.actualTotal) * 100;

    const allTimeMetrics = computeActualMetrics(safePurchases, true);

    // Kategori tertinggi (termasuk cukai resit berkadaran)
    const catItemsMap = new Map<string, Purchase[]>();
    safePurchases.forEach((p) => {
      if (!p) return;
      const cName = resolveCategoryName(p);
      const list = catItemsMap.get(cName) || [];
      list.push(p);
      catItemsMap.set(cName, list);
    });

    let highestCatName = 'Tiada';
    let highestCatAmount = 0;
    let highestCatItems: Purchase[] = [];
    let highestCatMetrics: ActualSpendMetrics = computeActualMetrics([], false);
    const allTimeCatRanking: Array<{ name: string; count: number; metrics: ActualSpendMetrics }> = [];

    catItemsMap.forEach((items, name) => {
      const m = computeActualMetrics(items, true);
      allTimeCatRanking.push({ name, count: items.length, metrics: m });
      if (m.actualTotal > highestCatAmount) {
        highestCatAmount = m.actualTotal;
        highestCatName = name;
        highestCatItems = items;
        highestCatMetrics = m;
      }
    });
    allTimeCatRanking.sort((a, b) => b.metrics.actualTotal - a.metrics.actualTotal);

    const avgTransaction = safePurchases.length > 0 ? allTimeMetrics.actualTotal / safePurchases.length : 0;
    const monthlyAvg = yearMetrics.actualTotal / Math.max(1, new Date().getMonth() + 1);

    return {
      todayPurchases,
      todayMetrics,
      todayTotal: todayMetrics.actualTotal,
      todayCount: todayPurchases.length,
      monthPurchases,
      monthMetrics,
      monthTotal: monthMetrics.actualTotal,
      prevMonthTotal: prevMonthMetrics.actualTotal,
      monthChangePct,
      yearPurchases,
      yearMetrics,
      yearTotal: yearMetrics.actualTotal,
      prevYearTotal: prevYearMetrics.actualTotal,
      yearChangePct,
      allTimePurchases: safePurchases,
      allTimeMetrics,
      allTimeTotal: allTimeMetrics.actualTotal,
      allTimeCount: safePurchases.length,
      highestCatName,
      highestCatAmount,
      highestCatItems,
      highestCatMetrics,
      allTimeCatRanking,
      avgTransaction,
      monthlyAvg,
    };
  }, [purchases, categories, computeActualMetrics]);

  const categoryCatalog: CategoryCatalogItem[] = useMemo(() => {
    const applyTax = sourceFilter !== 'MANUAL';
    const totalAll = filteredMetrics.actualTotal || 1;
    const map = new Map<string, Purchase[]>();

    (categories || []).forEach((cat) => {
      if (cat && cat.name) {
        map.set(cat.name, []);
      }
    });

    filteredPurchases.forEach((p) => {
      if (!p) return;
      const cName = resolveCategoryName(p);
      if (!map.has(cName)) {
        map.set(cName, []);
      }
      map.get(cName)!.push(p);
    });

    return (categories || [])
      .map((cat, idx) => {
        const items = map.get(cat.name) || [];
        const metrics = computeActualMetrics(items, applyTax);
        const pct = (metrics.actualTotal / totalAll) * 100;
        return {
          ...cat,
          itemsSubtotal: metrics.itemsTotal,
          taxAllocated: metrics.taxTotal,
          discountAllocated: metrics.discountTotal,
          totalSpent: metrics.actualTotal,
          transactionCount: items.length,
          percentage: Number(pct.toFixed(1)),
          items,
          color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
        };
      })
      .sort((a, b) => b.totalSpent - a.totalSpent);
  }, [categories, filteredPurchases, filteredMetrics.actualTotal, computeActualMetrics, sourceFilter]);

  const chartData = useMemo(() => {
    return categoryCatalog
      .filter((c) => c.totalSpent > 0)
      .map((c) => ({
        name: c.name,
        value: Number(c.totalSpent.toFixed(2)),
        count: c.transactionCount,
        color: c.color,
      }));
  }, [categoryCatalog]);

  const trendChartData = useMemo(() => {
    const applyTax = sourceFilter !== 'MANUAL';
    const dateGroups = new Map<string, Purchase[]>();
    filteredPurchases.forEach((p) => {
      if (!p) return;
      const d = p.purchaseDate || 'Lain-lain';
      const list = dateGroups.get(d) || [];
      list.push(p);
      dateGroups.set(d, list);
    });

    let runningTotal = 0;
    return Array.from(dateGroups.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, dayItems]) => {
        const dayMetrics = computeActualMetrics(dayItems, applyTax);
        const amount = Number(dayMetrics.actualTotal.toFixed(2));
        runningTotal += amount;
        return {
          date: formatDateMY(date),
          rawDate: date,
          amount,
          cumulative: Number(runningTotal.toFixed(2)),
        };
      });
  }, [filteredPurchases, computeActualMetrics, sourceFilter]);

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

    const curMon = getMondayOfWeek(now);
    const curSun = new Date(curMon);
    curSun.setDate(curMon.getDate() + 6);
    curSun.setHours(23, 59, 59, 999);

    const prevMon = new Date(curMon);
    prevMon.setDate(prevMon.getDate() - 7);
    const prevSun = new Date(curSun);
    prevSun.setDate(prevSun.getDate() - 7);

    const curWeekPurchases = safePurchases.filter((p) => {
      if (!p || !p.purchaseDate) return false;
      const d = new Date(p.purchaseDate);
      return d >= curMon && d <= curSun;
    });
    const curWeekMetrics = computeActualMetrics(curWeekPurchases, true);

    const prevWeekPurchases = safePurchases.filter((p) => {
      if (!p || !p.purchaseDate) return false;
      const d = new Date(p.purchaseDate);
      return d >= prevMon && d <= prevSun;
    });
    const prevWeekMetrics = computeActualMetrics(prevWeekPurchases, true);

    const weekDiff = curWeekMetrics.actualTotal - prevWeekMetrics.actualTotal;
    const weekPct =
      prevWeekMetrics.actualTotal === 0 ? 0 : (weekDiff / prevWeekMetrics.actualTotal) * 100;

    const curMonthKey = `${curYear}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevMonthDate = new Date(curYear, now.getMonth() - 1, 1);
    const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

    const curMonthTotal = kpiData.monthTotal;
    const prevMonthTotal = kpiData.prevMonthTotal;
    const monthDiff = curMonthTotal - prevMonthTotal;
    const monthPct = prevMonthTotal === 0 ? 0 : (monthDiff / prevMonthTotal) * 100;

    const curYearTotal = kpiData.yearTotal;
    const prevYearTotal = kpiData.prevYearTotal;
    const yearDiff = curYearTotal - prevYearTotal;
    const yearPct = prevYearTotal === 0 ? 0 : (yearDiff / prevYearTotal) * 100;

    return {
      curWeekPurchases,
      curWeekMetrics,
      curWeekTotal: curWeekMetrics.actualTotal,
      prevWeekTotal: prevWeekMetrics.actualTotal,
      weekDiff,
      weekPct,
      curMonthKey,
      prevMonthKey,
      curMonthTotal,
      prevMonthTotal,
      monthDiff,
      monthPct,
      curYearTotal,
      prevYearTotal,
      yearDiff,
      yearPct,
    };
  }, [purchases, computeActualMetrics, kpiData]);

  const handleExportExcel = () => {
    if (!isAdmin) return;
    const wb = XLSX.utils.book_new();

    const summaryData = [
      ['MyAset-Ku - Laporan Rekod Perbelanjaan (Termasuk Cukai Resit)'],
      ['Tarikh Eksport:', new Date().toLocaleDateString('ms-MY')],
      [],
      ['Metrik', 'Nilai Sebenar (RM)'],
      ['Jumlah Hari Ini', kpiData.todayTotal],
      ['Jumlah Minggu Ini', comparisonStats.curWeekTotal],
      ['Jumlah Bulan Ini', kpiData.monthTotal],
      ['Jumlah Tahun Ini', kpiData.yearTotal],
      ['Jumlah Keseluruhan (Barangan)', kpiData.allTimeMetrics.itemsTotal],
      ['Jumlah Cukai Resit (+)', kpiData.allTimeMetrics.taxTotal],
      ['Jumlah Diskaun Resit (-)', kpiData.allTimeMetrics.discountTotal],
      ['Jumlah Keseluruhan Sebenar', kpiData.allTimeTotal],
      ['Purata Bulanan', kpiData.monthlyAvg],
      ['Kategori Tertinggi', `${kpiData.highestCatName} (${formatRM(kpiData.highestCatAmount)})`],
      ['Jumlah Transaksi', kpiData.allTimeCount],
    ];
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan');

    const catData = [
      ['Kategori', 'Harga Barangan (RM)', 'Cukai Resit Berkadaran (RM)', 'Diskaun (RM)', 'Jumlah Sebenar (RM)', 'Bilangan Transaksi', 'Peratus (%)'],
      ...categoryCatalog.map((c) => [
        c.name,
        c.itemsSubtotal,
        Number(c.taxAllocated.toFixed(2)),
        Number(c.discountAllocated.toFixed(2)),
        Number(c.totalSpent.toFixed(2)),
        c.transactionCount,
        c.percentage,
      ]),
    ];
    const wsCat = XLSX.utils.aoa_to_sheet(catData);
    XLSX.utils.book_append_sheet(wb, wsCat, 'Kategori');

    const txnData = [
      ['Bil', 'Tarikh', 'Kod', 'Nama Barang', 'Kategori', 'Pembekal', 'Kuantiti', 'Harga Seunit (RM)', 'Jumlah Item (RM)', 'Sumber'],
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
          {isAdmin && (
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm min-h-[44px]"
            >
              <Download className="w-4 h-4" />
              <span>Eksport Excel</span>
            </button>
          )}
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

      {/* Flashcard / KPI Cards (8 Cards - Clickable for Detailed Breakdown) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setFlashcardModal('TODAY')}
          className="text-left bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-5 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between space-y-2"
        >
          <div className="flex items-center justify-between text-blue-100 text-xs font-semibold w-full">
            <span>PERBELANJAAN HARI INI</span>
            <Calendar className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.todayTotal)}
          </div>
          <div className="text-[11px] text-blue-100/90 space-y-0.5">
            <div>{kpiData.todayCount} transaksi direkodkan hari ini</div>
            {kpiData.todayMetrics.taxTotal > 0 && (
              <div className="text-blue-100 font-medium">
                Termasuk cukai resit {formatRM(kpiData.todayMetrics.taxTotal)}
              </div>
            )}
            <div className="text-blue-200 font-semibold pt-0.5">Klik untuk perincian →</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFlashcardModal('WEEK')}
          className="text-left bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-5 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between space-y-2"
        >
          <div className="flex items-center justify-between text-emerald-100 text-xs font-semibold w-full">
            <span>PERBELANJAAN MINGGU INI</span>
            <TrendingUp className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(comparisonStats.curWeekTotal)}
          </div>
          <div className="text-[11px] text-emerald-100/90 space-y-0.5">
            <div className="flex items-center gap-1">
              {comparisonStats.weekPct >= 0 ? (
                <span className="inline-flex items-center text-emerald-100 font-semibold"><ArrowUpRight className="w-3.5 h-3.5" /> +{comparisonStats.weekPct.toFixed(1)}%</span>
              ) : (
                <span className="inline-flex items-center text-emerald-100 font-semibold"><ArrowDownRight className="w-3.5 h-3.5" /> {comparisonStats.weekPct.toFixed(1)}%</span>
              )}
              <span>vs minggu lalu</span>
            </div>
            {comparisonStats.curWeekMetrics.taxTotal > 0 && (
              <div className="text-emerald-100 font-medium">
                Termasuk cukai resit {formatRM(comparisonStats.curWeekMetrics.taxTotal)}
              </div>
            )}
            <div className="text-emerald-200 font-semibold pt-0.5">Klik untuk perincian →</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFlashcardModal('MONTH')}
          className="text-left bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-5 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between space-y-2"
        >
          <div className="flex items-center justify-between text-purple-100 text-xs font-semibold w-full">
            <span>PERBELANJAAN BULAN INI</span>
            <BarChart3 className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.monthTotal)}
          </div>
          <div className="text-[11px] text-purple-100/90 space-y-0.5">
            <div className="flex items-center gap-1">
              {kpiData.monthChangePct >= 0 ? (
                <span className="inline-flex items-center text-purple-100 font-semibold"><ArrowUpRight className="w-3.5 h-3.5" /> +{kpiData.monthChangePct.toFixed(1)}%</span>
              ) : (
                <span className="inline-flex items-center text-purple-100 font-semibold"><ArrowDownRight className="w-3.5 h-3.5" /> {kpiData.monthChangePct.toFixed(1)}%</span>
              )}
              <span>vs bulan lalu</span>
            </div>
            {kpiData.monthMetrics.taxTotal > 0 && (
              <div className="text-purple-100 font-medium">
                Termasuk cukai resit {formatRM(kpiData.monthMetrics.taxTotal)}
              </div>
            )}
            <div className="text-purple-200 font-semibold pt-0.5">Klik untuk perincian →</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFlashcardModal('YEAR')}
          className="text-left bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-5 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between space-y-2"
        >
          <div className="flex items-center justify-between text-amber-100 text-xs font-semibold w-full">
            <span>PERBELANJAAN TAHUN INI</span>
            <Layers className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.yearTotal)}
          </div>
          <div className="text-[11px] text-amber-100 space-y-0.5">
            <div className="flex items-center gap-1">
              {kpiData.yearChangePct >= 0 ? (
                <span className="inline-flex items-center font-semibold"><ArrowUpRight className="w-3.5 h-3.5" /> +{kpiData.yearChangePct.toFixed(1)}%</span>
              ) : (
                <span className="inline-flex items-center font-semibold"><ArrowDownRight className="w-3.5 h-3.5" /> {kpiData.yearChangePct.toFixed(1)}%</span>
              )}
              <span>vs tahun lalu</span>
            </div>
            {kpiData.yearMetrics.taxTotal > 0 && (
              <div className="font-medium">
                Termasuk cukai resit {formatRM(kpiData.yearMetrics.taxTotal)}
              </div>
            )}
            <div className="text-amber-50 font-semibold pt-0.5">Klik untuk perincian →</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFlashcardModal('ALL_TIME')}
          className="text-left bg-gradient-to-br from-teal-600 to-cyan-800 text-white rounded-2xl p-5 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between space-y-2"
        >
          <div className="flex items-center justify-between text-teal-100 text-xs font-semibold w-full">
            <span>JUMLAH KESELURUHAN</span>
            <ShoppingBag className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.allTimeTotal)}
          </div>
          <div className="text-[11px] text-teal-100/90 space-y-0.5">
            <div>{kpiData.allTimeCount} keseluruhan transaksi diluluskan</div>
            {kpiData.allTimeMetrics.taxTotal > 0 && (
              <div className="font-medium">
                Termasuk cukai resit {formatRM(kpiData.allTimeMetrics.taxTotal)}
              </div>
            )}
            <div className="text-teal-200 font-semibold pt-0.5">Klik untuk perincian →</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFlashcardModal('HIGHEST_CAT')}
          className="text-left bg-gradient-to-br from-rose-600 to-pink-700 text-white rounded-2xl p-5 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between space-y-2"
        >
          <div className="flex items-center justify-between text-rose-100 text-xs font-semibold w-full">
            <span>KATEGORI TERTINGGI</span>
            <TrendingUp className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-display text-lg font-bold tracking-tight truncate w-full">
            {kpiData.highestCatName}
          </div>
          <div className="text-[11px] text-rose-100 space-y-0.5">
            <div className="font-mono text-xs font-semibold tabular-nums">
              {formatRM(kpiData.highestCatAmount)}
            </div>
            <div className="text-rose-200 font-semibold pt-0.5">Klik untuk perincian →</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFlashcardModal('AVG')}
          className="text-left bg-gradient-to-br from-violet-600 to-purple-800 text-white rounded-2xl p-5 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between space-y-2"
        >
          <div className="flex items-center justify-between text-violet-100 text-xs font-semibold w-full">
            <span>PURATA PERBELANJAAN</span>
            <PieIcon className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-xl font-bold tracking-tight tabular-nums">
            {formatRM(kpiData.monthlyAvg)} <span className="text-xs font-normal">/bulan</span>
          </div>
          <div className="text-[11px] text-violet-100/90 space-y-0.5">
            <div>Purata {formatRM(kpiData.avgTransaction)} setiap transaksi</div>
            <div className="text-violet-200 font-semibold pt-0.5">Klik untuk perincian →</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFlashcardModal('FILTERED_COUNT')}
          className="text-left bg-gradient-to-br from-slate-700 to-slate-900 text-white rounded-2xl p-5 shadow-sm hover:shadow-md hover:brightness-110 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between space-y-2"
        >
          <div className="flex items-center justify-between text-slate-300 text-xs font-semibold w-full">
            <span>BILANGAN TRANSAKSI (TAPISAN)</span>
            <FileText className="w-4 h-4 opacity-80" />
          </div>
          <div className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {filteredPurchases.length}
          </div>
          <div className="text-[11px] text-slate-300 space-y-0.5">
            <div>
              Sebenar: <span className="font-mono font-semibold text-white">{formatRM(filteredMetrics.actualTotal)}</span>
              {filteredMetrics.taxTotal > 0 ? ` (+cukai ${formatRM(filteredMetrics.taxTotal)})` : ''}
            </div>
            <div className="text-slate-300 font-semibold pt-0.5">Klik untuk perincian →</div>
          </div>
        </button>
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
                  Perbelanjaan Sebenar: <strong className="font-mono text-emerald-700">{formatRM(selectedCategoryModal.totalSpent)}</strong> ({selectedCategoryModal.transactionCount} transaksi)
                  {selectedCategoryModal.taxAllocated > 0 && (
                    <span className="ml-1.5 text-slate-500">
                      · Barangan {formatRM(selectedCategoryModal.itemsSubtotal)} + Cukai {formatRM(selectedCategoryModal.taxAllocated)}
                    </span>
                  )}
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

      {/* Flashcard Perincian Modal */}
      {flashcardModal && (() => {
        let title = '';
        let subtitle = '';
        let targetPurchases: Purchase[] = [];
        let metrics: ActualSpendMetrics = filteredMetrics;

        if (flashcardModal === 'TODAY') {
          title = `Perincian Perbelanjaan Hari Ini`;
          subtitle = `${kpiData.todayCount} transaksi direkodkan hari ini`;
          targetPurchases = kpiData.todayPurchases;
          metrics = kpiData.todayMetrics;
        } else if (flashcardModal === 'WEEK') {
          title = `Perincian Perbelanjaan Minggu Ini`;
          subtitle = `Minggu semasa berbanding minggu lalu (${formatRM(comparisonStats.prevWeekTotal)})`;
          targetPurchases = comparisonStats.curWeekPurchases;
          metrics = comparisonStats.curWeekMetrics;
        } else if (flashcardModal === 'MONTH') {
          title = `Perincian Perbelanjaan Bulan Ini`;
          subtitle = `Bulan semasa berbanding bulan lalu (${formatRM(kpiData.prevMonthTotal)})`;
          targetPurchases = kpiData.monthPurchases;
          metrics = kpiData.monthMetrics;
        } else if (flashcardModal === 'YEAR') {
          title = `Perincian Perbelanjaan Tahun Ini`;
          subtitle = `Tahun semasa berbanding tahun lalu (${formatRM(kpiData.prevYearTotal)})`;
          targetPurchases = kpiData.yearPurchases;
          metrics = kpiData.yearMetrics;
        } else if (flashcardModal === 'ALL_TIME') {
          title = `Perincian Jumlah Keseluruhan`;
          subtitle = `${kpiData.allTimeCount} transaksi diluluskan sepanjang masa`;
          targetPurchases = kpiData.allTimePurchases;
          metrics = kpiData.allTimeMetrics;
        } else if (flashcardModal === 'HIGHEST_CAT') {
          title = `Perincian Kategori Tertinggi: ${kpiData.highestCatName}`;
          subtitle = `Kategori dengan jumlah perbelanjaan sebenar tertinggi sepanjang rekod`;
          targetPurchases = kpiData.highestCatItems;
          metrics = kpiData.highestCatMetrics;
        } else if (flashcardModal === 'AVG') {
          title = `Perincian Purata Perbelanjaan`;
          subtitle = `Purata bulanan tahun semasa (${formatRM(kpiData.monthlyAvg)}/bulan) & purata setiap transaksi (${formatRM(kpiData.avgTransaction)})`;
          targetPurchases = kpiData.yearPurchases;
          metrics = kpiData.yearMetrics;
        } else {
          title = `Perincian Transaksi Mengikut Penapis Semasa (${filteredPurchases.length})`;
          subtitle = `Jumlah perbelanjaan sebenar bagi penapis aktif semasa`;
          targetPurchases = filteredPurchases;
          metrics = filteredMetrics;
        }

        const catBreakdownMap = new Map<string, Purchase[]>();
        targetPurchases.forEach((p) => {
          const cName = resolveCategoryName(p);
          const list = catBreakdownMap.get(cName) || [];
          list.push(p);
          catBreakdownMap.set(cName, list);
        });
        const applyTaxInScope = flashcardModal === 'FILTERED_COUNT' ? sourceFilter !== 'MANUAL' : true;
        const scopeCategoryBreakdown = Array.from(catBreakdownMap.entries())
          .map(([name, items]) => ({
            name,
            count: items.length,
            metrics: computeActualMetrics(items, applyTaxInScope),
          }))
          .sort((a, b) => b.metrics.actualTotal - a.metrics.actualTotal);

        const taxedReceiptsInScope = metrics.receiptDetails.filter(
          (rd) => (rd.receipt.tax || 0) > 0 || (rd.receipt.discount || 0) > 0
        );

        const sortedScopeItems = [...targetPurchases].sort((a, b) =>
          (b.purchaseDate || '').localeCompare(a.purchaseDate || '')
        );

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto no-print"
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">{title}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setFlashcardModal(null)}
                  className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
                  aria-label="Tutup perincian"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="overflow-y-auto p-5 space-y-5">
                {/* Ringkasan Pengiraan Sebenar Termasuk Cukai Resit */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Harga Barangan</div>
                    <div className="font-mono text-sm font-bold text-slate-800 mt-0.5 tabular-nums">
                      {formatRM(metrics.itemsTotal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Cukai Resit (+)</div>
                    <div className="font-mono text-sm font-bold text-amber-700 mt-0.5 tabular-nums">
                      {formatRM(metrics.taxTotal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Diskaun Resit (-)</div>
                    <div className="font-mono text-sm font-bold text-emerald-700 mt-0.5 tabular-nums">
                      {formatRM(metrics.discountTotal)}
                    </div>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                    <div className="text-[11px] font-semibold text-emerald-800">Perbelanjaan Sebenar</div>
                    <div className="font-mono text-base font-bold text-emerald-900 mt-0.5 tabular-nums">
                      {formatRM(metrics.actualTotal)}
                    </div>
                  </div>
                </div>

                {/* Pecahan Tambahan untuk Purata */}
                {flashcardModal === 'AVG' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="border border-slate-200 rounded-xl p-3 bg-white">
                      <div className="text-[11px] text-slate-500">Purata Bulanan Tahun Ini</div>
                      <div className="font-mono text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                        {formatRM(kpiData.monthlyAvg)}
                      </div>
                    </div>
                    <div className="border border-slate-200 rounded-xl p-3 bg-white">
                      <div className="text-[11px] text-slate-500">Purata Setiap Transaksi</div>
                      <div className="font-mono text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                        {formatRM(kpiData.avgTransaction)}
                      </div>
                    </div>
                    <div className="border border-slate-200 rounded-xl p-3 bg-white">
                      <div className="text-[11px] text-slate-500">Jumlah Sepanjang Masa (Sebenar)</div>
                      <div className="font-mono text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                        {formatRM(kpiData.allTimeTotal)}
                      </div>
                    </div>
                  </div>
                )}

                {/* Senarai Resit yang Mempunyai Cukai / Diskaun */}
                {taxedReceiptsInScope.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Perincian Cukai &amp; Diskaun Dalam Resit ({taxedReceiptsInScope.length} resit)
                    </h4>
                    <div className="divide-y divide-slate-100 border border-amber-200 bg-amber-50/30 rounded-xl overflow-hidden">
                      {taxedReceiptsInScope.map((rd) => (
                        <div key={rd.receipt.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900">
                              {rd.receipt.storeName}
                              {rd.receipt.receiptNumber ? ` · No. ${rd.receipt.receiptNumber}` : ''}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {formatDateMY(rd.receipt.purchaseDate)} · {rd.matchedCount} item sepadan
                              {rd.share < 0.999 ? ` (${(rd.share * 100).toFixed(0)}% bahagian penapis)` : ''}
                            </div>
                          </div>
                          <div className="text-right font-mono text-[11px] space-y-0.5 shrink-0 tabular-nums">
                            <div>Subjumlah: {formatRM(rd.itemsAmount)}</div>
                            {rd.taxAmount > 0 && (
                              <div className="text-amber-700 font-semibold">+ Cukai Resit: {formatRM(rd.taxAmount)}</div>
                            )}
                            {rd.discountAmount > 0 && (
                              <div className="text-emerald-700 font-semibold">- Diskaun: {formatRM(rd.discountAmount)}</div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Kedudukan Semua Kategori jika HIGHEST_CAT, atau pecahan kategori skop semasa */}
                {(flashcardModal === 'HIGHEST_CAT' ? kpiData.allTimeCatRanking : scopeCategoryBreakdown).length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                      {flashcardModal === 'HIGHEST_CAT'
                        ? 'Kedudukan Semua Kategori (Sepanjang Masa)'
                        : 'Pecahan Mengikut Kategori'}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(flashcardModal === 'HIGHEST_CAT' ? kpiData.allTimeCatRanking : scopeCategoryBreakdown).map((cb) => (
                        <div
                          key={cb.name}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 truncate">
                              {cb.name} ({cb.count})
                            </div>
                            {cb.metrics.taxTotal > 0 && (
                              <div className="text-[10px] text-amber-700 font-mono">
                                Termasuk cukai {formatRM(cb.metrics.taxTotal)}
                              </div>
                            )}
                          </div>
                          <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                            {formatRM(cb.metrics.actualTotal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Senarai Transaksi */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Senarai Transaksi ({sortedScopeItems.length})
                  </h4>
                  {sortedScopeItems.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                      Tiada rekod transaksi dalam tempoh ini.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {sortedScopeItems.map((p) => (
                        <div key={p.id} className="p-3 flex items-center justify-between gap-3 bg-white text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">{p.itemName}</div>
                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                              {formatDateMY(p.purchaseDate)} · {resolveCategoryName(p)} · {p.supplier || '-'}
                              {p.receiptNumber ? ` · Resit ${p.receiptNumber}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono font-bold text-slate-900 tabular-nums">
                              {formatRM(p.totalPrice)}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                              {p.quantity} × {formatRM(p.unitPrice)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
                <button
                  type="button"
                  onClick={() => setFlashcardModal(null)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold min-h-[40px]"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
