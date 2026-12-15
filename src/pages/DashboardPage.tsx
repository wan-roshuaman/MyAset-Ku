import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Calendar,
  CreditCard,
  Flame,
  FolderKanban,
  Package,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  subscribeDashboardData,
  subscribeFamilyUsers,
  subscribeSystemSettings,
  syncFamilyMemberUserIds,
} from '../services/firestoreService';
import { subscribeReceipts } from '../services/transactionService';
import {
  isRecordDueSoon,
  isRecordOverdue,
  subscribePaymentRecords,
} from '../services/paymentRecordService';
import { detectSystemAlerts } from '../services/reminderService';
import type {
  Asset,
  Category,
  DashboardDateRangePreset,
  MaintenanceRecord,
  PaymentRecord,
  Purchase,
  ReceiptRecord,
  Reminder,
  SystemSetting,
  UsageLog,
  UserProfile,
} from '../types';
import {
  buildMatchedReceiptEntries,
  computeActualSpendMetrics,
  type ActualSpendMetrics,
} from '../utils/actualSpend';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';

const CHART_COLORS = ['#0F172A', '#16A34A', '#0284C7', '#D97706', '#64748B', '#0D9488'];

const MONTH_NAMES_MY = [
  'Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun',
  'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis',
];

const FULL_MONTH_NAMES_MY = [
  'Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun',
  'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember',
];

function EmptyChartState({ title, description }: { title: string; description: string }) {
  return (
    <div className="h-60 flex flex-col items-center justify-center text-center px-4 border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">{description}</p>
    </div>
  );
}

type PayerDetailScope = 'HARIAN' | 'MINGGUAN' | 'BULANAN' | 'TAHUNAN';

interface PayerCatalogEntry {
  payerId: string;
  displayName?: string;
  items: Purchase[];
  metrics: ActualSpendMetrics;
  receiptCount: number;
  percentage: number;
  avgPerTransaction: number;
  topPaymentMethod: string;
  latestDate?: string;
  paymentBreakdown: Array<{ method: string; count: number; total: number }>;
  categoryBreakdown: Array<{ categoryName: string; count: number; total: number }>;
}

const STAT_CATALOG_THEMES: Record<
  PayerDetailScope,
  {
    title: string;
    shortLabel: string;
    cardBorder: string;
    headerBg: string;
    subText: string;
    rowHover: string;
    barColor: string;
    accentText: string;
    pillActive: string;
    iconBg: string;
  }
> = {
  HARIAN: {
    title: 'Statistik Harian',
    shortLabel: 'Harian',
    cardBorder: 'border-emerald-200',
    headerBg: 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white',
    subText: 'text-emerald-100',
    rowHover: 'hover:border-emerald-300 hover:bg-emerald-50/60',
    barColor: 'bg-emerald-600',
    accentText: 'text-emerald-700',
    pillActive: 'bg-emerald-600 text-white',
    iconBg: 'bg-white/20',
  },
  MINGGUAN: {
    title: 'Statistik Mingguan',
    shortLabel: 'Mingguan',
    cardBorder: 'border-blue-200',
    headerBg: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white',
    subText: 'text-blue-100',
    rowHover: 'hover:border-blue-300 hover:bg-blue-50/60',
    barColor: 'bg-blue-600',
    accentText: 'text-blue-700',
    pillActive: 'bg-blue-600 text-white',
    iconBg: 'bg-white/20',
  },
  BULANAN: {
    title: 'Statistik Bulanan',
    shortLabel: 'Bulanan',
    cardBorder: 'border-amber-200',
    headerBg: 'bg-gradient-to-r from-amber-500 to-orange-600 text-white',
    subText: 'text-amber-50',
    rowHover: 'hover:border-amber-300 hover:bg-amber-50/60',
    barColor: 'bg-amber-500',
    accentText: 'text-amber-700',
    pillActive: 'bg-amber-600 text-white',
    iconBg: 'bg-white/20',
  },
  TAHUNAN: {
    title: 'Statistik Tahunan',
    shortLabel: 'Tahunan',
    cardBorder: 'border-violet-200',
    headerBg: 'bg-gradient-to-r from-violet-600 to-purple-700 text-white',
    subText: 'text-violet-100',
    rowHover: 'hover:border-violet-300 hover:bg-violet-50/60',
    barColor: 'bg-violet-600',
    accentText: 'text-violet-700',
    pillActive: 'bg-violet-600 text-white',
    iconBg: 'bg-white/20',
  },
};

export function DashboardPage() {
  const { family, profile } = useAuth();
  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  const [assets, setAssets] = useState<Asset[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [familyUsers, setFamilyUsers] = useState<UserProfile[]>([]);
  const [paymentRecords, setPaymentRecords] = useState<PaymentRecord[]>([]);
  const [settings, setSettings] = useState<SystemSetting | null>(null);
  const [loading, setLoading] = useState(true);

  const [payerModal, setPayerModal] = useState<{
    payerId: string;
    scope: PayerDetailScope;
  } | null>(null);

  const [preset, setPreset] = useState<DashboardDateRangePreset>('BULAN_INI');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return toISODate(d);
  });
  const [customEnd, setCustomEnd] = useState(() => toISODate(new Date()));

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsubData = subscribeDashboardData(family.id, profile.uid, {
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
    const unsubReceipts = subscribeReceipts(family.id, profile.uid, setReceipts);
    const unsubPayments = subscribePaymentRecords(family.id, profile.uid, setPaymentRecords);
    const unsubSettings = subscribeSystemSettings(family.id, setSettings);
    let unsubUsers: (() => void) | undefined;
    if (isAdmin) {
      unsubUsers = subscribeFamilyUsers(family.id, profile.uid, (list) => {
        setFamilyUsers(list);
        syncFamilyMemberUserIds(family, list);
      });
    }
    return () => {
      unsubData();
      unsubReceipts();
      unsubPayments();
      unsubSettings();
      if (unsubUsers) unsubUsers();
    };
  }, [family, profile, isAdmin]);

  const dateBounds = useMemo(() => {
    const now = new Date();
    const todayStr = toISODate(now);
    if (preset === 'HARI_INI') {
      return { start: todayStr, end: todayStr };
    }
    if (preset === 'BULAN_INI') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return { start: toISODate(firstDay), end: toISODate(lastDay) };
    }
    if (preset === 'TAHUN_INI') {
      const jan1 = new Date(now.getFullYear(), 0, 1);
      return { start: toISODate(jan1), end: `${now.getFullYear()}-12-31` };
    }
    return { start: customStart || '1900-01-01', end: customEnd || '2999-12-31' };
  }, [preset, customStart, customEnd]);

  const inRange = (dateStr?: string) => {
    if (!dateStr) return false;
    return dateStr >= dateBounds.start && dateStr <= dateBounds.end;
  };

  const filteredPurchases = useMemo(
    () => purchases.filter((p) => inRange(p.purchaseDate)),
    [purchases, dateBounds]
  );

  const billPaymentSummary = useMemo(() => {
    const nowStr = toISODate(new Date());
    const currentMonthKey = nowStr.slice(0, 7);
    let monthCommitment = 0;
    let monthPaid = 0;
    let totalUnpaidBalance = 0;
    let overdueCount = 0;
    let dueSoonCount = 0;

    paymentRecords.forEach((r) => {
      const paidPortion =
        r.status === 'Sudah Bayar'
          ? r.paidAmount ?? r.amount ?? 0
          : r.status === 'Separa Bayar'
          ? Math.min(r.amount || 0, r.paidAmount ?? 0)
          : 0;
      const unpaidPortion = r.status === 'Sudah Bayar' ? 0 : Math.max(0, (r.amount || 0) - paidPortion);

      if (r.billingMonth === currentMonthKey) {
        monthCommitment += r.amount || 0;
        monthPaid += paidPortion;
      }
      totalUnpaidBalance += unpaidPortion;

      if (isRecordOverdue(r, nowStr)) overdueCount += 1;
      else if (isRecordDueSoon(r, 7, nowStr)) dueSoonCount += 1;
    });

    return {
      currentMonthKey,
      monthCommitment,
      monthPaid,
      totalUnpaidBalance,
      overdueCount,
      dueSoonCount,
      totalRecords: paymentRecords.length,
    };
  }, [paymentRecords]);

  const filteredMaintenance = useMemo(
    () => maintenance.filter((m) => inRange(m.maintenanceDate)),
    [maintenance, dateBounds]
  );

  const filteredUsage = useMemo(
    () => usageLogs.filter((u) => inRange(u.usageDate)),
    [usageLogs, dateBounds]
  );

  const statPeriodBounds = useMemo(() => {
    const now = new Date();
    const todayStr = toISODate(now);

    const weekOffset = (now.getDay() + 6) % 7;
    const weekStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - weekOffset);
    const weekEndDate = new Date(
      weekStartDate.getFullYear(),
      weekStartDate.getMonth(),
      weekStartDate.getDate() + 6
    );
    const weekStartStr = toISODate(weekStartDate);
    const weekEndStr = toISODate(weekEndDate);

    const monthStartStr = toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
    const monthEndStr = toISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0));

    const yearStr = String(now.getFullYear());
    const yearStartStr = `${yearStr}-01-01`;
    const yearEndStr = `${yearStr}-12-31`;

    return {
      HARIAN: {
        start: todayStr,
        end: todayStr,
        label: `Hari Ini (${formatDateMY(todayStr)})`,
      },
      MINGGUAN: {
        start: weekStartStr,
        end: weekEndStr,
        label: `${formatDateMY(weekStartStr)} – ${formatDateMY(weekEndStr)}`,
      },
      BULANAN: {
        start: monthStartStr,
        end: monthEndStr,
        label: `${FULL_MONTH_NAMES_MY[now.getMonth()]} ${yearStr}`,
      },
      TAHUNAN: {
        start: yearStartStr,
        end: yearEndStr,
        label: `Tahun ${yearStr}`,
      },
    };
  }, []);

  const matchedReceiptEntries = useMemo(
    () => buildMatchedReceiptEntries(purchases, receipts),
    [purchases, receipts]
  );

  const purchaseReceiptPayerMap = useMemo(() => {
    const map = new Map<string, string>();
    matchedReceiptEntries.forEach((entry) => {
      const rPayer = (entry.receipt.paidByUserId || '').trim();
      if (rPayer) {
        entry.matchedPurchases.forEach((p) => {
          map.set(p.id, rPayer);
        });
      }
    });
    return map;
  }, [matchedReceiptEntries]);

  const userDisplayNameMap = useMemo(() => {
    const map = new Map<string, string>();
    familyUsers.forEach((u) => {
      if (u.userId) {
        map.set(u.userId.trim().toLowerCase(), u.displayName);
      }
    });
    if (profile?.userId && profile?.displayName) {
      map.set(profile.userId.trim().toLowerCase(), profile.displayName);
    }
    return map;
  }, [familyUsers, profile?.userId, profile?.displayName]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => {
      if (c.id) map.set(c.id, c.name);
      if (c.name) map.set(c.name, c.name);
      if (c.code) map.set(c.code, c.name);
    });
    return map;
  }, [categories]);

  const buildPayerCatalog = useMemo(() => {
    const baseUserIds = new Set<string>();
    if (familyUsers.length > 0) {
      familyUsers
        .filter((u) => u.status === 'AKTIF' && u.userId)
        .forEach((u) => baseUserIds.add(u.userId.trim()));
    } else {
      (family?.memberUserIds || []).forEach((id) => {
        if (id && id.trim()) baseUserIds.add(id.trim());
      });
    }
    if (profile?.userId) baseUserIds.add(profile.userId.trim());

    const resolvePayerId = (p: Purchase) => {
      const direct = (p.paidByUserId || '').trim();
      if (direct) return direct;
      const fromReceipt = purchaseReceiptPayerMap.get(p.id);
      if (fromReceipt) return fromReceipt;
      return 'Tidak Dinyatakan';
    };

    const resolveCatName = (p: Purchase) => {
      if (!p.categoryId) return 'Lain-lain';
      return categoryNameMap.get(p.categoryId) || p.categoryId;
    };

    return (targetPurchases: Purchase[]): {
      entries: PayerCatalogEntry[];
      totalActual: number;
      totalTax: number;
    } => {
      const overallMetrics = computeActualSpendMetrics(targetPurchases, matchedReceiptEntries, true);
      const grouped = new Map<string, Purchase[]>();

      baseUserIds.forEach((id) => {
        grouped.set(id, []);
      });

      targetPurchases.forEach((p) => {
        const pid = resolvePayerId(p);
        const list = grouped.get(pid) || [];
        list.push(p);
        grouped.set(pid, list);
      });

      const entries: PayerCatalogEntry[] = Array.from(grouped.entries()).map(([payerId, items]) => {
        const sortedItems = [...items].sort((a, b) =>
          (b.purchaseDate || '').localeCompare(a.purchaseDate || '')
        );
        const metrics = computeActualSpendMetrics(sortedItems, matchedReceiptEntries, true);
        const receiptKeys = new Set<string>();
        sortedItems.forEach((p) => {
          const rk = (p.receiptNumber || '').trim() || (p.receiptUrl || '').trim();
          if (rk) receiptKeys.add(`${p.purchaseDate || ''}_${rk}`);
        });

        const payMap = new Map<string, { count: number; total: number }>();
        const catMap = new Map<string, { count: number; total: number }>();
        sortedItems.forEach((p) => {
          const method = (p.paymentMethod || '').trim() || 'Tidak Dinyatakan';
          const prevPay = payMap.get(method) || { count: 0, total: 0 };
          prevPay.count += 1;
          prevPay.total += p.totalPrice || 0;
          payMap.set(method, prevPay);

          const cName = resolveCatName(p);
          const prevCat = catMap.get(cName) || { count: 0, total: 0 };
          prevCat.count += 1;
          prevCat.total += p.totalPrice || 0;
          catMap.set(cName, prevCat);
        });

        const paymentBreakdown = Array.from(payMap.entries())
          .map(([method, val]) => ({ method, ...val }))
          .sort((a, b) => b.total - a.total);
        const categoryBreakdown = Array.from(catMap.entries())
          .map(([categoryName, val]) => ({ categoryName, ...val }))
          .sort((a, b) => b.total - a.total);

        const percentage =
          overallMetrics.actualTotal > 0
            ? (metrics.actualTotal / overallMetrics.actualTotal) * 100
            : 0;

        return {
          payerId,
          displayName: userDisplayNameMap.get(payerId.toLowerCase()),
          items: sortedItems,
          metrics,
          receiptCount: receiptKeys.size,
          percentage,
          avgPerTransaction: sortedItems.length > 0 ? metrics.actualTotal / sortedItems.length : 0,
          topPaymentMethod: paymentBreakdown[0]?.method || 'Tiada rekod',
          latestDate: sortedItems[0]?.purchaseDate,
          paymentBreakdown,
          categoryBreakdown,
        };
      });

      entries.sort((a, b) => {
        if (b.metrics.actualTotal !== a.metrics.actualTotal) {
          return b.metrics.actualTotal - a.metrics.actualTotal;
        }
        return a.payerId.localeCompare(b.payerId, 'ms');
      });

      return {
        entries,
        totalActual: overallMetrics.actualTotal,
        totalTax: overallMetrics.taxTotal,
      };
    };
  }, [
    familyUsers,
    family?.memberUserIds,
    profile?.userId,
    purchaseReceiptPayerMap,
    categoryNameMap,
    matchedReceiptEntries,
    userDisplayNameMap,
  ]);

  const periodPayerCatalogs = useMemo(() => {
    const filterByBounds = (start: string, end: string) =>
      purchases.filter((p) => {
        const d = p.purchaseDate || '';
        return d >= start && d <= end;
      });

    return {
      HARIAN: buildPayerCatalog(
        filterByBounds(statPeriodBounds.HARIAN.start, statPeriodBounds.HARIAN.end)
      ),
      MINGGUAN: buildPayerCatalog(
        filterByBounds(statPeriodBounds.MINGGUAN.start, statPeriodBounds.MINGGUAN.end)
      ),
      BULANAN: buildPayerCatalog(
        filterByBounds(statPeriodBounds.BULANAN.start, statPeriodBounds.BULANAN.end)
      ),
      TAHUNAN: buildPayerCatalog(
        filterByBounds(statPeriodBounds.TAHUNAN.start, statPeriodBounds.TAHUNAN.end)
      ),
    };
  }, [buildPayerCatalog, purchases, statPeriodBounds]);

  const activeCatalogDetail = useMemo(() => {
    if (!payerModal) return null;
    const sourceCatalog = periodPayerCatalogs[payerModal.scope];
    const bounds = statPeriodBounds[payerModal.scope];
    const theme = STAT_CATALOG_THEMES[payerModal.scope];

    if (payerModal.payerId === 'SEMUA') {
      const allItems = sourceCatalog.entries
        .flatMap((e) => e.items)
        .sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''));

      const overallMetrics = computeActualSpendMetrics(allItems, matchedReceiptEntries, true);
      const receiptKeys = new Set<string>();
      const payMap = new Map<string, { count: number; total: number }>();
      const catMap = new Map<string, { count: number; total: number }>();

      allItems.forEach((p) => {
        const rk = (p.receiptNumber || '').trim() || (p.receiptUrl || '').trim();
        if (rk) receiptKeys.add(`${p.purchaseDate || ''}_${rk}`);

        const method = (p.paymentMethod || '').trim() || 'Tidak Dinyatakan';
        const prevPay = payMap.get(method) || { count: 0, total: 0 };
        prevPay.count += 1;
        prevPay.total += p.totalPrice || 0;
        payMap.set(method, prevPay);

        const cName = p.categoryId ? categoryNameMap.get(p.categoryId) || p.categoryId : 'Lain-lain';
        const prevCat = catMap.get(cName) || { count: 0, total: 0 };
        prevCat.count += 1;
        prevCat.total += p.totalPrice || 0;
        catMap.set(cName, prevCat);
      });

      const paymentBreakdown = Array.from(payMap.entries())
        .map(([method, val]) => ({ method, ...val }))
        .sort((a, b) => b.total - a.total);
      const categoryBreakdown = Array.from(catMap.entries())
        .map(([categoryName, val]) => ({ categoryName, ...val }))
        .sort((a, b) => b.total - a.total);

      return {
        isAllPayers: true,
        scope: payerModal.scope,
        bounds,
        theme,
        catalogEntries: sourceCatalog.entries,
        catalogTotal: sourceCatalog.totalActual,
        entry: {
          payerId: 'SEMUA',
          displayName: 'Semua Pembayar',
          items: allItems,
          metrics: overallMetrics,
          receiptCount: receiptKeys.size,
          percentage: 100,
          avgPerTransaction: allItems.length > 0 ? overallMetrics.actualTotal / allItems.length : 0,
          topPaymentMethod: paymentBreakdown[0]?.method || 'Tiada rekod',
          latestDate: allItems[0]?.purchaseDate,
          paymentBreakdown,
          categoryBreakdown,
        } satisfies PayerCatalogEntry,
      };
    }

    const entry = sourceCatalog.entries.find((e) => e.payerId === payerModal.payerId) || {
      payerId: payerModal.payerId,
      displayName: userDisplayNameMap.get(payerModal.payerId.toLowerCase()),
      items: [],
      metrics: computeActualSpendMetrics([], matchedReceiptEntries, true),
      receiptCount: 0,
      percentage: 0,
      avgPerTransaction: 0,
      topPaymentMethod: 'Tiada rekod',
      paymentBreakdown: [],
      categoryBreakdown: [],
    };

    return {
      isAllPayers: false,
      scope: payerModal.scope,
      bounds,
      theme,
      catalogEntries: sourceCatalog.entries,
      catalogTotal: sourceCatalog.totalActual,
      entry,
    };
  }, [
    payerModal,
    periodPayerCatalogs,
    statPeriodBounds,
    matchedReceiptEntries,
    categoryNameMap,
    userDisplayNameMap,
  ]);

  // KPI Real Calculations
  const kpis = useMemo(() => {
    const now = new Date();
    const todayStr = toISODate(now);
    const currentYear = String(now.getFullYear());
    const warrantyDays = settings?.warrantyAlertDays ?? 30;
    const serviceDays = settings?.serviceAlertDays ?? 14;

    const warrantyLimit = new Date(now);
    warrantyLimit.setDate(warrantyLimit.getDate() + warrantyDays);
    const warrantyLimitStr = toISODate(warrantyLimit);

    const serviceLimit = new Date(now);
    serviceLimit.setDate(serviceLimit.getDate() + serviceDays);
    const serviceLimitStr = toISODate(serviceLimit);

    const activeAssetsCount = assets.filter((a) => a.status === 'Aktif').length;
    const totalPurchaseAmount = filteredPurchases.reduce((sum, p) => sum + (p.totalPrice || 0), 0);
    const totalMaintenanceCost = filteredMaintenance.reduce((sum, m) => sum + (m.cost || 0), 0);

    const currentYearPurchase = purchases
      .filter((p) => (p.purchaseDate || '').startsWith(currentYear))
      .reduce((sum, p) => sum + (p.totalPrice || 0), 0);
    const currentYearMaintenance = maintenance
      .filter((m) => (m.maintenanceDate || '').startsWith(currentYear))
      .reduce((sum, m) => sum + (m.cost || 0), 0);
    const totalCurrentYearSpend = currentYearPurchase + currentYearMaintenance;

    const systemAlerts = detectSystemAlerts({ assets, maintenance, reminders, settings });

    const upcomingServiceCount = systemAlerts.filter((a) => a.source === 'SERVIS').length;

    const overdueRemindersCount = reminders.filter(
      (r) => r.status !== 'SELESAI' && r.dueDate < todayStr
    ).length;

    const expiringWarrantyCount = assets.filter(
      (a) =>
        a.status !== 'Diarkibkan' &&
        a.status !== 'Dilupuskan' &&
        a.warrantyExpiryDate &&
        a.warrantyExpiryDate >= todayStr &&
        a.warrantyExpiryDate <= warrantyLimitStr
    ).length;

    const urgentReminders = reminders
      .filter((r) => r.status !== 'SELESAI' && r.dueDate <= serviceLimitStr)
      .slice(0, 5);

    return {
      activeAssetsCount,
      purchaseCount: filteredPurchases.length,
      totalPurchaseAmount,
      totalMaintenanceCost,
      totalCurrentYearSpend,
      upcomingServiceCount,
      overdueRemindersCount,
      expiringWarrantyCount,
      systemAlerts: systemAlerts.slice(0, 5),
      urgentReminders,
      warrantyDays,
      serviceDays,
    };
  }, [assets, purchases, maintenance, reminders, filteredPurchases, filteredMaintenance, settings]);

  // Carta 1 & 3: Perbelanjaan mengikut bulan & Kos Pembelian vs Penyelenggaraan
  const monthlySpendData = useMemo(() => {
    const map = new Map<string, { bulan: string; pembelian: number; penyelenggaraan: number; jumlah: number }>();
    for (let m = 0; m < 12; m++) {
      const key = String(m + 1).padStart(2, '0');
      map.set(key, { bulan: MONTH_NAMES_MY[m], pembelian: 0, penyelenggaraan: 0, jumlah: 0 });
    }
    filteredPurchases.forEach((p) => {
      const monthKey = (p.purchaseDate || '').slice(5, 7);
      const entry = map.get(monthKey);
      if (entry) {
        entry.pembelian += p.totalPrice || 0;
        entry.jumlah += p.totalPrice || 0;
      }
    });
    filteredMaintenance.forEach((m) => {
      const monthKey = (m.maintenanceDate || '').slice(5, 7);
      const entry = map.get(monthKey);
      if (entry) {
        entry.penyelenggaraan += m.cost || 0;
        entry.jumlah += m.cost || 0;
      }
    });
    return Array.from(map.values());
  }, [filteredPurchases, filteredMaintenance]);

  const hasMonthlySpend = monthlySpendData.some((d) => d.jumlah > 0);

  // Carta 2: Perbelanjaan mengikut kategori
  const categorySpendData = useMemo(() => {
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const catMap = new Map(categories.map((c) => [c.id, c.name]));
    const totals = new Map<string, number>();

    filteredPurchases.forEach((p) => {
      const catId = p.categoryId || (p.assetId ? assetMap.get(p.assetId)?.categoryId : undefined);
      const label = (catId && catMap.get(catId)) || 'Lain-lain';
      totals.set(label, (totals.get(label) || 0) + (p.totalPrice || 0));
    });

    filteredMaintenance.forEach((m) => {
      const asset = assetMap.get(m.assetId);
      const label = (asset?.categoryId && catMap.get(asset.categoryId)) || 'Penyelenggaraan';
      totals.set(label, (totals.get(label) || 0) + (m.cost || 0));
    });

    return Array.from(totals.entries())
      .map(([name, value]) => ({ name, value }))
      .filter((d) => d.value > 0);
  }, [assets, categories, filteredPurchases, filteredMaintenance]);

  // Carta 4: Trend penggunaan aset
  const usageTrendData = useMemo(() => {
    const map = new Map<string, { bulan: string; rekod: number; kos: number }>();
    for (let m = 0; m < 12; m++) {
      const key = String(m + 1).padStart(2, '0');
      map.set(key, { bulan: MONTH_NAMES_MY[m], rekod: 0, kos: 0 });
    }
    filteredUsage.forEach((u) => {
      const monthKey = (u.usageDate || '').slice(5, 7);
      const entry = map.get(monthKey);
      if (entry) {
        entry.rekod += 1;
        entry.kos += u.cost || 0;
      }
    });
    return Array.from(map.values());
  }, [filteredUsage]);

  const hasUsageData = filteredUsage.length > 0;

  // Carta 5: Rekod servis kenderaan / motosikal
  const vehicleServiceData = useMemo(() => {
    const vehicleCategoryIds = new Set(
      categories
        .filter((c) => ['KENDERAAN', 'MOTOSIKAL'].includes(c.code.toUpperCase()))
        .map((c) => c.id)
    );
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const byAsset = new Map<string, { nama: string; kos: number; bilangan: number }>();

    filteredMaintenance.forEach((m) => {
      const asset = assetMap.get(m.assetId);
      if (!asset) return;
      if (vehicleCategoryIds.size > 0 && !vehicleCategoryIds.has(asset.categoryId)) return;
      const cur = byAsset.get(asset.id) || { nama: asset.name, kos: 0, bilangan: 0 };
      cur.kos += m.cost || 0;
      cur.bilangan += 1;
      byAsset.set(asset.id, cur);
    });

    return Array.from(byAsset.values());
  }, [assets, categories, filteredMaintenance]);

  // Carta 6: Kekerapan pertukaran tong gas LPG
  const lpgFrequencyData = useMemo(() => {
    const lpgLogs = filteredUsage.filter((u) => u.usageType === 'GAS_LPG');
    const map = new Map<string, { bulan: string; pertukaran: number; kos: number }>();
    for (let m = 0; m < 12; m++) {
      const key = String(m + 1).padStart(2, '0');
      map.set(key, { bulan: MONTH_NAMES_MY[m], pertukaran: 0, kos: 0 });
    }
    lpgLogs.forEach((u) => {
      const monthKey = (u.usageDate || '').slice(5, 7);
      const entry = map.get(monthKey);
      if (entry) {
        entry.pertukaran += 1;
        entry.kos += u.cost || 0;
      }
    });
    return {
      hasLpg: lpgLogs.length > 0,
      chart: Array.from(map.values()),
    };
  }, [filteredUsage]);

  const isEmptyDatabase =
    !loading &&
    assets.length === 0 &&
    purchases.length === 0 &&
    maintenance.length === 0 &&
    usageLogs.length === 0;

  return (
    <div className="space-y-6">
      {/* Header dan Penapis Tarikh */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Ringkasan Pengurusan Aset Keluarga
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {family?.name} · Julat dipaparkan: {formatDateMY(dateBounds.start)} – {formatDateMY(dateBounds.end)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-full sm:w-auto">
            {(
              [
                { id: 'HARI_INI', label: 'Hari ini' },
                { id: 'BULAN_INI', label: 'Bulan ini' },
                { id: 'TAHUN_INI', label: 'Tahun ini' },
                { id: 'TERSUI', label: 'Tersuai' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPreset(item.id)}
                className={`flex-1 sm:flex-none text-center px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap min-h-[36px] ${
                  preset === item.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {preset === 'TERSUI' && (
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-2 w-full sm:w-auto">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="flex-1 min-w-0 text-xs font-mono text-slate-800 focus:outline-none min-h-[32px]"
                aria-label="Tarikh mula"
              />
              <span className="text-xs text-slate-400 shrink-0">–</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="flex-1 min-w-0 text-xs font-mono text-slate-800 focus:outline-none min-h-[32px]"
                aria-label="Tarikh akhir"
              />
            </div>
          )}
        </div>
      </div>

      {/* Notis Keadaan Kosong Permulaan */}
      {isEmptyDatabase && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Pangkalan Data Keluarga Sedia Digunakan
            </h3>
            <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
              Semua statistik di bawah dikira secara langsung daripada rekod Firestore anda. Mulakan dengan menyemak atau menambah kategori aset keluarga anda ({categories.length} kategori tersedia).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            <Link
              to="/aset"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Package className="w-4 h-4" />
              <span>Daftar Aset Pertama</span>
            </Link>
            <Link
              to="/kategori"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap"
            >
              <FolderKanban className="w-4 h-4" />
              <span>Urus Kategori</span>
            </Link>
          </div>
        </div>
      )}

      {/* 4 Katalog Statistik (Harian, Mingguan, Bulanan, Tahunan) */}
      {!loading && (
        <section
          aria-label="Katalog Statistik Mengikut Tempoh"
          className="grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          {(['HARIAN', 'MINGGUAN', 'BULANAN', 'TAHUNAN'] as const).map((scope) => {
            const theme = STAT_CATALOG_THEMES[scope];
            const catalog = periodPayerCatalogs[scope];
            const bounds = statPeriodBounds[scope];
            const totalItems = catalog.entries.reduce((sum, e) => sum + e.items.length, 0);

            return (
              <div
                key={scope}
                className={`bg-white border ${theme.cardBorder} rounded-xl overflow-hidden flex flex-col justify-between shadow-xs min-w-0`}
              >
                {/* Header Katalog Boleh Klik untuk Perincian Penuh */}
                <button
                  type="button"
                  onClick={() => setPayerModal({ scope, payerId: 'SEMUA' })}
                  className={`w-full text-left px-4 py-3.5 ${theme.headerBg} hover:opacity-95 transition-opacity cursor-pointer`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-7 h-7 rounded-lg ${theme.iconBg} flex items-center justify-center shrink-0`}>
                          {scope === 'HARIAN' ? (
                            <Calendar className="w-4 h-4 text-white" />
                          ) : scope === 'MINGGUAN' ? (
                            <ShoppingBag className="w-4 h-4 text-white" />
                          ) : scope === 'BULANAN' ? (
                            <CreditCard className="w-4 h-4 text-white" />
                          ) : (
                            <User className="w-4 h-4 text-white" />
                          )}
                        </span>
                        <h3 className="font-display text-sm sm:text-base font-bold text-white truncate">
                          {theme.title}
                        </h3>
                      </div>
                      <p className={`text-xs ${theme.subText} mt-1`}>
                        {bounds.label} · {totalItems} transaksi
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-lg font-bold text-white tabular-nums">
                        {formatRM(catalog.totalActual)}
                      </div>
                      <div className={`text-[11px] font-semibold ${theme.subText} mt-0.5`}>
                        Lihat Perincian →
                      </div>
                    </div>
                  </div>
                </button>

                {/* Pecahan Kandungan Mengikut Dibayar Oleh */}
                <div className="p-4 space-y-2.5 flex-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <span>Pecahan Dibayar Oleh:</span>
                    <span>Klik ID untuk perincian</span>
                  </div>

                  {catalog.entries.length === 0 ? (
                    <div className="py-5 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
                      Tiada rekod ID Pengguna dalam tempoh ini.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {catalog.entries.map((item) => (
                        <button
                          key={`${scope}_${item.payerId}`}
                          type="button"
                          onClick={() => setPayerModal({ scope, payerId: item.payerId })}
                          className={`w-full text-left p-3 rounded-lg border border-slate-200 bg-slate-50/60 ${theme.rowHover} transition-colors cursor-pointer space-y-1.5 min-h-[44px]`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 truncate">
                              <span className="text-[11px] text-slate-500 mr-1">Dibayar oleh:</span>
                              <span className="font-mono text-xs sm:text-sm font-bold text-slate-900">
                                {item.payerId}
                              </span>
                              {item.displayName && (
                                <span className="text-xs text-slate-500 ml-1.5">
                                  ({item.displayName})
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-xs sm:text-sm font-bold text-slate-900 tabular-nums shrink-0">
                              {formatRM(item.metrics.actualTotal)}
                            </span>
                          </div>

                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${theme.barColor} rounded-full transition-all`}
                              style={{ width: `${Math.min(100, item.percentage)}%` }}
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                              <span>{item.items.length} transaksi</span>
                              <span aria-hidden="true">·</span>
                              <span>{item.receiptCount} resit</span>
                              <span aria-hidden="true">·</span>
                              <span>{item.percentage.toFixed(1)}%</span>
                              {item.metrics.taxTotal > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Cukai {formatRM(item.metrics.taxTotal)}</span>
                                </>
                              )}
                            </div>
                            <span className={`font-semibold ${theme.accentText} whitespace-nowrap shrink-0`}>
                              Perincian →
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* 7 Kad KPI */}
      <section aria-label="Petunjuk Prestasi Utama" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-100">
            <span>Jumlah Aset Aktif</span>
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <Package className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold text-white tabular-nums">
            {loading ? '—' : kpis.activeAssetsCount}
          </div>
          <div className="mt-1 text-xs text-emerald-100/90">
            Daripada {assets.length} jumlah rekod aset
          </div>
        </div>

        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-blue-100">
            <span>Jumlah Pembelian</span>
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-white tabular-nums">
            {loading ? '—' : formatRM(kpis.totalPurchaseAmount)}
          </div>
          <div className="mt-1 text-xs text-blue-100/90">
            {kpis.purchaseCount} transaksi dalam julat
          </div>
        </div>

        <div className="bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-purple-100">
            <span>Jumlah Kos Penyelenggaraan</span>
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <Wrench className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-white tabular-nums">
            {loading ? '—' : formatRM(kpis.totalMaintenanceCost)}
          </div>
          <div className="mt-1 text-xs text-purple-100/90">
            {filteredMaintenance.length} rekod servis dalam julat
          </div>
        </div>

        <div className="bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-100">
            <span>Perbelanjaan Tahun Semasa</span>
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <Flame className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="mt-3 font-mono text-2xl font-bold text-white tabular-nums">
            {loading ? '—' : formatRM(kpis.totalCurrentYearSpend)}
          </div>
          <div className="mt-1 text-xs text-amber-100/90">
            Pembelian &amp; servis tahun {new Date().getFullYear()}
          </div>
        </div>

        <Link
          to="/peringatan"
          className="bg-gradient-to-br from-cyan-600 to-blue-700 hover:from-cyan-500 hover:to-blue-600 text-white rounded-2xl p-5 shadow-sm transition-transform hover:scale-[1.01] block"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-cyan-100">
            <span>Servis Tertunggak &amp; Akan Datang</span>
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <Wrench className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold text-white tabular-nums">
            {loading ? '—' : kpis.upcomingServiceCount}
          </div>
          <div className="mt-1 text-xs text-cyan-100/90">
            Dalam {kpis.serviceDays} hari akan datang
          </div>
        </Link>

        <Link
          to="/peringatan"
          className="bg-gradient-to-br from-rose-600 to-pink-700 hover:from-rose-500 hover:to-pink-600 text-white rounded-2xl p-5 shadow-sm transition-transform hover:scale-[1.01] block"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-rose-100">
            <span>Peringatan Tertunggak</span>
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <AlertCircle className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold text-white tabular-nums">
            {loading ? '—' : kpis.overdueRemindersCount}
          </div>
          <div className="mt-1 text-xs text-rose-100/90">
            Memerlukan tindakan segera
          </div>
        </Link>

        <Link
          to="/peringatan"
          className="bg-gradient-to-br from-fuchsia-600 to-purple-700 hover:from-fuchsia-500 hover:to-purple-600 text-white rounded-2xl p-5 sm:col-span-2 lg:col-span-2 shadow-sm transition-transform hover:scale-[1.01] block"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-fuchsia-100">
            <span>Waranti Hampir Tamat</span>
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold text-white tabular-nums">
            {loading ? '—' : kpis.expiringWarrantyCount}
          </div>
          <div className="mt-1 text-xs text-fuchsia-100/90">
            Aset dengan tempoh tamat waranti dalam {kpis.warrantyDays} hari
          </div>
        </Link>
      </section>

      {/* Amaran Segera & Pautan Laporan */}
      {!loading && (kpis.systemAlerts.length > 0 || kpis.urgentReminders.length > 0) && (
        <section
          aria-label="Amaran Penyelenggaraan, Waranti dan Peringatan"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Amaran Penyelenggaraan, Waranti &amp; Peringatan Segera
              </h3>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <Link
                to="/peringatan"
                className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
              >
                <span>Urus Semua Peringatan</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                to="/laporan"
                className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:underline"
              >
                <span>Laporan &amp; Excel</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {kpis.urgentReminders.map((r) => {
              const isOverdue = r.dueDate < toISODate(new Date());
              return (
                <div
                  key={`rem_${r.id}`}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{r.title}</span>
                    <span className="text-slate-300 mx-2">·</span>
                    <span className={isOverdue ? 'text-red-700 font-semibold' : 'text-amber-700 font-medium'}>
                      {isOverdue ? 'Peringatan Tertunggak' : 'Peringatan Aktif'}
                    </span>
                  </div>
                  <div className="font-mono text-slate-600 tabular-nums">
                    {formatDateMY(r.dueDate)}
                  </div>
                </div>
              );
            })}
            {kpis.systemAlerts
              .filter((a) => !a.alreadySaved)
              .map((a) => (
                <div
                  key={a.dedupeKey}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <Link
                      to={`/aset/${a.assetId}`}
                      className="font-semibold text-slate-900 hover:text-emerald-700 hover:underline"
                    >
                      {a.title}
                    </Link>
                    <span className="text-slate-300 mx-2">·</span>
                    <span
                      className={
                        a.severity === 'TERTUNGGAK'
                          ? 'text-red-700 font-semibold'
                          : 'text-amber-700 font-medium'
                      }
                    >
                      {a.source === 'SERVIS' ? 'Jadual Servis' : 'Tamat Waranti'}
                    </span>
                  </div>
                  <div className="font-mono text-slate-600 tabular-nums">
                    {formatDateMY(a.dueDate)}
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Ringkasan Modul Pembayaran Bil & Ansuran */}
      {!loading && (
        <section
          aria-label="Ringkasan Pembayaran Bil dan Ansuran"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-700" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Ringkasan Pembayaran Bil &amp; Ansuran ({billPaymentSummary.currentMonthKey})
              </h3>
            </div>
            <Link
              to="/pembayaran-bil"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
            >
              <span>Buka Pembayaran Bil &amp; Ansuran</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            <div className="p-4">
              <div className="text-[11px] text-slate-500 font-medium">Komitmen Bulan Semasa</div>
              <div className="font-mono text-lg font-bold text-slate-900 mt-1 tabular-nums">
                {formatRM(billPaymentSummary.monthCommitment)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 font-medium">Sudah Dibayar Bulan Ini</div>
              <div className="font-mono text-lg font-bold text-emerald-700 mt-1 tabular-nums">
                {formatRM(billPaymentSummary.monthPaid)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 font-medium">Baki Belum Dijelaskan</div>
              <div className="font-mono text-lg font-bold text-amber-700 mt-1 tabular-nums">
                {formatRM(billPaymentSummary.totalUnpaidBalance)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 font-medium">Amaran Bil &amp; Ansuran</div>
              <div className="text-sm font-bold mt-1 flex flex-wrap items-center gap-2">
                <span className={billPaymentSummary.overdueCount > 0 ? 'text-red-700' : 'text-slate-700'}>
                  {billPaymentSummary.overdueCount} lewat
                </span>
                <span className="text-slate-300">·</span>
                <span className={billPaymentSummary.dueSoonCount > 0 ? 'text-amber-700' : 'text-slate-700'}>
                  {billPaymentSummary.dueSoonCount} hampir tamat
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 6 Carta Analitik */}
      <section aria-label="Analisis Carta" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Carta 1: Perbelanjaan Mengikut Bulan */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 min-w-0">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-1">
            Perbelanjaan Mengikut Bulan
          </h3>
          <p className="text-xs text-slate-500 mb-4">Jumlah pembelian dan penyelenggaraan bulanan (RM)</p>
          {!hasMonthlySpend ? (
            <EmptyChartState
              title="Tiada Rekod Perbelanjaan"
              description="Rekod pembelian dan penyelenggaraan yang ditambah akan dipaparkan secara automatik mengikut bulan."
            />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySpendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="bulan" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip formatter={(val) => formatRM(Number(val ?? 0))} />
                  <Bar dataKey="jumlah" name="Jumlah (RM)" fill="#0F172A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Carta 2: Perbelanjaan Mengikut Kategori */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 min-w-0">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-1">
            Perbelanjaan Mengikut Kategori
          </h3>
          <p className="text-xs text-slate-500 mb-4">Agihan kos mengikut kategori aset keluarga</p>
          {categorySpendData.length === 0 ? (
            <EmptyChartState
              title="Tiada Pecahan Kategori"
              description="Tiada transaksi pembelian atau servis berkait kategori dalam julat tarikh yang dipilih."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categorySpendData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={76}
                    paddingAngle={2}
                  >
                    {categorySpendData.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => formatRM(Number(val ?? 0))} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Carta 3: Kos Pembelian Berbanding Kos Penyelenggaraan */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 min-w-0">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-1">
            Kos Pembelian Berbanding Kos Penyelenggaraan
          </h3>
          <p className="text-xs text-slate-500 mb-4">Perbandingan perbelanjaan aset baharu dan servis (RM)</p>
          {!hasMonthlySpend ? (
            <EmptyChartState
              title="Tiada Data Perbandingan"
              description="Perbandingan antara kos pembelian dan kos penyelenggaraan akan dipaparkan apabila rekod tersedia."
            />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySpendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="bulan" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip formatter={(val) => formatRM(Number(val ?? 0))} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="pembelian" name="Pembelian" fill="#0F172A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="penyelenggaraan" name="Penyelenggaraan" fill="#16A34A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Carta 4: Trend Penggunaan Aset */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 min-w-0">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-1">
            Trend Penggunaan Aset
          </h3>
          <p className="text-xs text-slate-500 mb-4">Kekerapan catatan penggunaan aset bulanan</p>
          {!hasUsageData ? (
            <EmptyChartState
              title="Tiada Rekod Penggunaan"
              description="Catatan penggunaan kenderaan, peralatan rumah dan utiliti akan dipaparkan sebagai graf trend."
            />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={usageTrendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="bulan" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="rekod"
                    name="Bilangan Rekod"
                    stroke="#16A34A"
                    fill="#16A34A"
                    fillOpacity={0.15}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Carta 5: Rekod Servis Kenderaan */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 min-w-0">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-1">
            Rekod Servis Kenderaan
          </h3>
          <p className="text-xs text-slate-500 mb-4">Kos penyelenggaraan mengikut kereta dan motosikal</p>
          {vehicleServiceData.length === 0 ? (
            <EmptyChartState
              title="Tiada Rekod Servis Kenderaan"
              description="Rekod servis kereta atau motosikal akan dipaparkan di sini mengikut kos setiap kenderaan."
            />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={vehicleServiceData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="nama" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip formatter={(val) => formatRM(Number(val ?? 0))} />
                  <Bar dataKey="kos" name="Kos Servis (RM)" fill="#0284C7" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Carta 6: Kekerapan Pertukaran Tong Gas */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 min-w-0">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-1">
            Kekerapan Pertukaran Tong Gas
          </h3>
          <p className="text-xs text-slate-500 mb-4">Bilangan pertukaran tong gas LPG mengikut bulan</p>
          {!lpgFrequencyData.hasLpg ? (
            <EmptyChartState
              title="Tiada Rekod Tong Gas LPG"
              description="Catatan tarikh mula dan ganti tong gas LPG akan mengira kekerapan dan purata tempoh penggunaan."
            />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={lpgFrequencyData.chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="bulan" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Bar dataKey="pertukaran" name="Bilangan Pertukaran" fill="#D97706" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Modal Perincian Katalog Statistik */}
      {payerModal && activeCatalogDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className={`px-4 sm:px-6 py-4 flex items-start justify-between gap-3 ${activeCatalogDetail.theme.headerBg}`}>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-white shrink-0" />
                  <h3 className="font-display text-base font-bold text-white truncate">
                    {activeCatalogDetail.theme.title}
                    {activeCatalogDetail.isAllPayers
                      ? ' — Semua Pembayar'
                      : ` — Dibayar oleh: ${activeCatalogDetail.entry.payerId}`}
                  </h3>
                </div>
                <p className={`text-xs mt-0.5 ${activeCatalogDetail.theme.subText}`}>
                  {activeCatalogDetail.bounds.label}
                  {!activeCatalogDetail.isAllPayers && activeCatalogDetail.entry.displayName
                    ? ` · ${activeCatalogDetail.entry.displayName}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayerModal(null)}
                className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/15 shrink-0"
                aria-label="Tutup modal perincian"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto space-y-5">
              {/* Penukar Katalog Tempoh & Pautan Rekod Pembelian */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['HARIAN', 'MINGGUAN', 'BULANAN', 'TAHUNAN'] as const).map((tabScope) => {
                    const tTheme = STAT_CATALOG_THEMES[tabScope];
                    return (
                      <button
                        key={tabScope}
                        type="button"
                        onClick={() =>
                          setPayerModal({ payerId: payerModal.payerId, scope: tabScope })
                        }
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                          payerModal.scope === tabScope
                            ? tTheme.pillActive
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tTheme.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <Link
                  to="/pembelian"
                  onClick={() => setPayerModal(null)}
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${activeCatalogDetail.theme.accentText} hover:underline whitespace-nowrap`}
                >
                  <span>Lihat di Rekod Pembelian</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {/* Penapis Pantas Dibayar Oleh */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPayerModal({ scope: payerModal.scope, payerId: 'SEMUA' })}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors min-h-[36px] ${
                    payerModal.payerId === 'SEMUA'
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Semua ({formatRM(activeCatalogDetail.catalogTotal)})
                </button>
                {activeCatalogDetail.catalogEntries.map((ce) => (
                  <button
                    key={`filter_${ce.payerId}`}
                    type="button"
                    onClick={() => setPayerModal({ scope: payerModal.scope, payerId: ce.payerId })}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors min-h-[36px] ${
                      payerModal.payerId === ce.payerId
                        ? `${activeCatalogDetail.theme.pillActive} border-transparent`
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="font-mono font-semibold">{ce.payerId}</span> ·{' '}
                    <span className="font-mono tabular-nums">{formatRM(ce.metrics.actualTotal)}</span>
                  </button>
                ))}
              </div>

              {/* Ringkasan 4 Metrik Utama */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">Perbelanjaan Sebenar</div>
                  <div className="font-mono text-base font-bold text-slate-900 mt-1 tabular-nums">
                    {formatRM(activeCatalogDetail.entry.metrics.actualTotal)}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">Harga Item &amp; Cukai</div>
                  <div className="font-mono text-sm font-bold text-slate-900 mt-1 tabular-nums">
                    {formatRM(activeCatalogDetail.entry.metrics.itemsTotal)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    Cukai: +{formatRM(activeCatalogDetail.entry.metrics.taxTotal)}
                    {activeCatalogDetail.entry.metrics.discountTotal > 0
                      ? ` · Diskaun: -${formatRM(activeCatalogDetail.entry.metrics.discountTotal)}`
                      : ''}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">Transaksi &amp; Resit</div>
                  <div className="font-mono text-base font-bold text-slate-900 mt-1 tabular-nums">
                    {activeCatalogDetail.entry.items.length} item
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {activeCatalogDetail.entry.receiptCount} resit · Purata {formatRM(activeCatalogDetail.entry.avgPerTransaction)}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">
                    {activeCatalogDetail.isAllPayers ? 'Bilangan Pembayar' : 'Sumbangan Pembayar'}
                  </div>
                  <div className={`font-mono text-base font-bold ${activeCatalogDetail.theme.accentText} mt-1 tabular-nums`}>
                    {activeCatalogDetail.isAllPayers
                      ? `${activeCatalogDetail.catalogEntries.filter((e) => e.items.length > 0).length} pembayar`
                      : `${activeCatalogDetail.entry.percentage.toFixed(1)}%`}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    Daripada {formatRM(activeCatalogDetail.catalogTotal)}
                  </div>
                </div>
              </div>

              {/* Pecahan Dibayar Oleh (ketika paparan Semua) */}
              {activeCatalogDetail.isAllPayers && activeCatalogDetail.catalogEntries.length > 0 && (
                <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <h4 className="text-xs font-bold text-slate-900">
                    Pecahan Mengikut Dibayar Oleh ({activeCatalogDetail.catalogEntries.length})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeCatalogDetail.catalogEntries.map((ce) => (
                      <button
                        key={`modal_payer_${ce.payerId}`}
                        type="button"
                        onClick={() =>
                          setPayerModal({ scope: payerModal.scope, payerId: ce.payerId })
                        }
                        className={`text-left p-3 rounded-lg border border-slate-200 bg-slate-50/70 ${activeCatalogDetail.theme.rowHover} transition-colors space-y-1.5`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-900 truncate">
                            {ce.payerId}
                            {ce.displayName ? ` (${ce.displayName})` : ''}
                          </span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                            {formatRM(ce.metrics.actualTotal)}
                          </span>
                        </div>
                        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${activeCatalogDetail.theme.barColor} rounded-full`}
                            style={{ width: `${Math.min(100, ce.percentage)}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                          <span>
                            {ce.items.length} transaksi · {ce.percentage.toFixed(1)}%
                          </span>
                          <span className={`font-semibold ${activeCatalogDetail.theme.accentText}`}>
                            Lihat →
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Pecahan Kaedah Bayaran & Kategori */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <h4 className="text-xs font-bold text-slate-900">
                    Pecahan Kaedah Bayaran ({activeCatalogDetail.entry.paymentBreakdown.length})
                  </h4>
                  {activeCatalogDetail.entry.paymentBreakdown.length === 0 ? (
                    <p className="text-xs text-slate-500">Tiada rekod kaedah bayaran.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {activeCatalogDetail.entry.paymentBreakdown.map((pb) => {
                        const pct =
                          activeCatalogDetail.entry.metrics.itemsTotal > 0
                            ? (pb.total / activeCatalogDetail.entry.metrics.itemsTotal) * 100
                            : 0;
                        return (
                          <div key={pb.method} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-800 truncate">{pb.method}</span>
                              <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                                {formatRM(pb.total)} · {pb.count} item
                              </span>
                            </div>
                            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full ${activeCatalogDetail.theme.barColor} rounded-full`}
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <h4 className="text-xs font-bold text-slate-900">
                    Pecahan Mengikut Kategori ({activeCatalogDetail.entry.categoryBreakdown.length})
                  </h4>
                  {activeCatalogDetail.entry.categoryBreakdown.length === 0 ? (
                    <p className="text-xs text-slate-500">Tiada rekod kategori.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {activeCatalogDetail.entry.categoryBreakdown.map((cb) => {
                        const pct =
                          activeCatalogDetail.entry.metrics.itemsTotal > 0
                            ? (cb.total / activeCatalogDetail.entry.metrics.itemsTotal) * 100
                            : 0;
                        return (
                          <div key={cb.categoryName} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-800 truncate">{cb.categoryName}</span>
                              <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                                {formatRM(cb.total)} · {cb.count} item
                              </span>
                            </div>
                            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full ${activeCatalogDetail.theme.barColor} rounded-full`}
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Senarai Transaksi Pembelian */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-900">
                    Senarai Transaksi ({activeCatalogDetail.entry.items.length})
                  </h4>
                </div>
                {activeCatalogDetail.entry.items.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Tiada rekod transaksi pembelian dalam tempoh ini.
                  </div>
                ) : (
                  <>
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                            <th className="py-2.5 px-3 font-semibold">Tarikh</th>
                            <th className="py-2.5 px-3 font-semibold">Barang &amp; Kategori</th>
                            {activeCatalogDetail.isAllPayers && (
                              <th className="py-2.5 px-3 font-semibold">Dibayar Oleh</th>
                            )}
                            <th className="py-2.5 px-3 font-semibold">Pembekal / Resit</th>
                            <th className="py-2.5 px-3 font-semibold">Kaedah Bayaran</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Jumlah</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activeCatalogDetail.entry.items.map((p) => {
                            const catLabel = p.categoryId ? categoryNameMap.get(p.categoryId) || p.categoryId : 'Lain-lain';
                            const resolvedPayer =
                              (p.paidByUserId || '').trim() ||
                              purchaseReceiptPayerMap.get(p.id) ||
                              '-';
                            return (
                              <tr key={p.id} className="hover:bg-slate-50">
                                <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap tabular-nums">
                                  {formatDateMY(p.purchaseDate)}
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-semibold text-slate-900">{p.itemName}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {catLabel}
                                    {p.subcategory ? ` · ${p.subcategory}` : ''}
                                  </div>
                                </td>
                                {activeCatalogDetail.isAllPayers && (
                                  <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                                    {resolvedPayer}
                                  </td>
                                )}
                                <td className="py-2.5 px-3 text-slate-600">
                                  <div>{p.supplier || '-'}</div>
                                  {p.receiptNumber && (
                                    <div className="text-[11px] font-mono text-slate-500">
                                      Resit: {p.receiptNumber}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-slate-700">
                                  {p.paymentMethod || '-'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                                  {formatRM(p.totalPrice)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="sm:hidden divide-y divide-slate-100">
                      {activeCatalogDetail.entry.items.map((p) => {
                        const catLabel = p.categoryId ? categoryNameMap.get(p.categoryId) || p.categoryId : 'Lain-lain';
                        const resolvedPayer =
                          (p.paidByUserId || '').trim() ||
                          purchaseReceiptPayerMap.get(p.id) ||
                          '-';
                        return (
                          <div key={p.id} className="p-3 space-y-1 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-semibold text-slate-900">{p.itemName}</div>
                              <div className="font-mono font-bold text-slate-900 shrink-0 tabular-nums">
                                {formatRM(p.totalPrice)}
                              </div>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatDateMY(p.purchaseDate)} · {catLabel}
                              {p.subcategory ? ` · ${p.subcategory}` : ''}
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {activeCatalogDetail.isAllPayers ? `Dibayar: ${resolvedPayer} · ` : ''}
                              {p.paymentMethod || 'Tiada kaedah'}
                              {p.supplier ? ` · ${p.supplier}` : ''}
                              {p.receiptNumber ? ` · Resit: ${p.receiptNumber}` : ''}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setPayerModal(null)}
                className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold min-h-[40px]"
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
