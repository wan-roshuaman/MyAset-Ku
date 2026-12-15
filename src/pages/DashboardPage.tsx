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
  Flame,
  FolderKanban,
  Package,
  ShieldCheck,
  ShoppingBag,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { subscribeDashboardData, subscribeSystemSettings } from '../services/firestoreService';
import { detectSystemAlerts } from '../services/reminderService';
import type {
  Asset,
  Category,
  DashboardDateRangePreset,
  MaintenanceRecord,
  Purchase,
  Reminder,
  SystemSetting,
  UsageLog,
} from '../types';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';

const CHART_COLORS = ['#0F172A', '#16A34A', '#0284C7', '#D97706', '#64748B', '#0D9488'];

const MONTH_NAMES_MY = [
  'Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun',
  'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis',
];

function EmptyChartState({ title, description }: { title: string; description: string }) {
  return (
    <div className="h-60 flex flex-col items-center justify-center text-center px-4 border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">{description}</p>
    </div>
  );
}

export function DashboardPage() {
  const { family, profile } = useAuth();

  const [assets, setAssets] = useState<Asset[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [settings, setSettings] = useState<SystemSetting | null>(null);
  const [loading, setLoading] = useState(true);

  const [preset, setPreset] = useState<DashboardDateRangePreset>('TAHUN_INI');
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
    const unsubSettings = subscribeSystemSettings(family.id, setSettings);
    return () => {
      unsubData();
      unsubSettings();
    };
  }, [family, profile]);

  const dateBounds = useMemo(() => {
    const now = new Date();
    const todayStr = toISODate(now);
    if (preset === 'HARI_INI') {
      return { start: todayStr, end: todayStr };
    }
    if (preset === 'BULAN_INI') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      return { start: toISODate(firstDay), end: todayStr };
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

  const filteredMaintenance = useMemo(
    () => maintenance.filter((m) => inRange(m.maintenanceDate)),
    [maintenance, dateBounds]
  );

  const filteredUsage = useMemo(
    () => usageLogs.filter((u) => inRange(u.usageDate)),
    [usageLogs, dateBounds]
  );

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
    </div>
  );
}
