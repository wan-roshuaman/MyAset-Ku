import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderCog,
  ListFilter,
  Package,
  Plus,
  Printer,
  Repeat,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { PaymentCategoryModal } from '../components/PaymentCategoryModal';
import { PaymentProofPreviewModal } from '../components/PaymentProofPreviewModal';
import { PaymentRecordForm, type MemberOptionItem } from '../components/PaymentRecordForm';
import { subscribeAssets } from '../services/assetService';
import {
  subscribeFamily,
  subscribeFamilyUsers,
  syncFamilyMemberUserIds,
} from '../services/firestoreService';
import {
  exportPaymentRecordsCsv,
  exportPaymentRecordsExcel,
} from '../services/paymentExportService';
import {
  computeNextRecurrenceDates,
  ensureDefaultPaymentCategories,
  findDuplicatePaymentRecord,
  generateNextRecurringPayment,
  getDaysUntilDue,
  isRecordDueSoon,
  isRecordOverdue,
  quickUpdatePaymentStatus,
  softDeletePaymentRecord,
  subscribePaymentCategories,
  subscribePaymentRecords,
} from '../services/paymentRecordService';
import type {
  Asset,
  Family,
  PaymentCategory,
  PaymentMethodBill,
  PaymentRecord,
  PaymentStatus,
  UserProfile,
} from '../types';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';
import {
  BILL_PAYMENT_METHOD_OPTIONS,
  DEFAULT_PAYMENT_CATEGORIES,
  INSTALLMENT_CATEGORY_NAME,
  PAYMENT_STATUS_OPTIONS,
} from '../utils/paymentCategoriesDefaults';

type BillModuleTab = 'DASHBOARD' | 'SENARAI' | 'TAMBAH' | 'BERULANG' | 'PERINGATAN';
type ReportSubTab = 'BULANAN' | 'KATEGORI' | 'AHLI' | 'TERTUNGGAK';
type ListSortField = 'dueDate' | 'billDate' | 'paymentDate' | 'amount' | 'status';

const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
const MONTH_NAMES_FULL = [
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

const CHART_COLORS = ['#0F172A', '#16A34A', '#0284C7', '#D97706', '#7C3AED', '#DC2626', '#0D9488'];

const STATUS_BADGE_MAP: Record<PaymentStatus, string> = {
  'Sudah Bayar': 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'Belum Bayar': 'bg-slate-100 text-slate-700 border-slate-200',
  'Lewat Bayar': 'bg-red-100 text-red-800 border-red-200',
  'Separa Bayar': 'bg-amber-100 text-amber-800 border-amber-200',
};

function getPaidPortion(r: PaymentRecord): number {
  if (r.status === 'Sudah Bayar') return r.paidAmount ?? r.amount ?? 0;
  if (r.status === 'Separa Bayar') return Math.min(r.amount || 0, r.paidAmount ?? 0);
  return 0;
}

function getUnpaidPortion(r: PaymentRecord): number {
  if (r.status === 'Sudah Bayar') return 0;
  return Math.max(0, (r.amount || 0) - getPaidPortion(r));
}

export function BillPaymentsPage() {
  const { family: authFamily, profile } = useAuth();
  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  const [liveFamily, setLiveFamily] = useState<Family | null>(authFamily);
  const activeFamily = liveFamily || authFamily;

  const [familyUsers, setFamilyUsers] = useState<UserProfile[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [categories, setCategories] = useState<PaymentCategory[]>([]);
  const [records, setRecords] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const seededRef = useRef(false);

  const [activeTab, setActiveTab] = useState<BillModuleTab>('DASHBOARD');
  const [reportTab, setReportTab] = useState<ReportSubTab>('BULANAN');
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Dashboard & Global Filter Controls
  const currentYear = String(new Date().getFullYear());
  const currentMonthNum = toISODate(new Date()).slice(5, 7);
  const [dashYear, setDashYear] = useState<string>(currentYear);
  const [dashMonth, setDashMonth] = useState<string>('SEMUA');
  const [dashCategory, setDashCategory] = useState<string>('SEMUA');
  const [dashMember, setDashMember] = useState<string>('SEMUA');

  // Senarai Pembayaran Filters & Sort
  const [searchTerm, setSearchTerm] = useState('');
  const [listCategory, setListCategory] = useState('SEMUA');
  const [listSubcategory, setListSubcategory] = useState('SEMUA');
  const [listYear, setListYear] = useState('SEMUA');
  const [listMonth, setListMonth] = useState('SEMUA');
  const [listStatus, setListStatus] = useState('SEMUA');
  const [listMember, setListMember] = useState('SEMUA');
  const [sortField, setSortField] = useState<ListSortField>('dueDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Modals
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<PaymentRecord | null>(null);
  const [previewProofRecord, setPreviewProofRecord] = useState<PaymentRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PaymentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Quick Status Modal
  const [statusTarget, setStatusTarget] = useState<PaymentRecord | null>(null);
  const [quickStatus, setQuickStatus] = useState<PaymentStatus>('Sudah Bayar');
  const [quickPaymentDate, setQuickPaymentDate] = useState(() => toISODate(new Date()));
  const [quickPaidAmount, setQuickPaidAmount] = useState('');
  const [quickPaymentMethod, setQuickPaymentMethod] = useState<PaymentMethodBill>('FPX');
  const [quickPaidBy, setQuickPaidBy] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Recurring generation state
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [generatingBatch, setGeneratingBatch] = useState(false);

  useEffect(() => {
    setLiveFamily(authFamily);
  }, [authFamily]);

  useEffect(() => {
    if (!authFamily || !profile) return;
    setLoading(true);
    seededRef.current = false;

    const unsubFamily = subscribeFamily(authFamily.id, (fam) => {
      if (fam) setLiveFamily(fam);
    });

    const unsubCats = subscribePaymentCategories(authFamily.id, profile.uid, (cats) => {
      setCategories(cats);
      const seedStorageKey = `myasetku_pcat_seeded_${authFamily.id}`;
      const alreadyAttempted =
        seededRef.current || localStorage.getItem(seedStorageKey) === '1';
      if (isAdmin && cats.length === 0 && !alreadyAttempted) {
        seededRef.current = true;
        localStorage.setItem(seedStorageKey, '1');
        ensureDefaultPaymentCategories(authFamily, profile, cats).catch((err) => {
          localStorage.removeItem(seedStorageKey);
          console.error('Gagal menyemai kategori pembayaran lalai:', err);
        });
      }
    });

    const unsubRecords = subscribePaymentRecords(authFamily.id, profile.uid, (items) => {
      setRecords(items);
      setLoading(false);
    });

    const unsubAssets = subscribeAssets(authFamily.id, profile.uid, setAssets);

    let unsubUsers: (() => void) | undefined;
    if (isAdmin) {
      unsubUsers = subscribeFamilyUsers(authFamily.id, profile.uid, (list) => {
        setFamilyUsers(list);
        syncFamilyMemberUserIds(authFamily, list);
      });
    }

    return () => {
      unsubFamily();
      unsubCats();
      unsubRecords();
      unsubAssets();
      if (unsubUsers) unsubUsers();
    };
  }, [authFamily, profile, isAdmin]);

  // Kategori berkesan: Firestore jika wujud, atau lalai sementara sebelum Admin menyemai
  const effectiveCategories: PaymentCategory[] = useMemo(() => {
    if (categories.length > 0) return categories;
    return DEFAULT_PAYMENT_CATEGORIES.map((seed) => ({
      id: `fallback_${seed.code}`,
      familyId: activeFamily?.id || '',
      memberUids: activeFamily?.memberUids || [],
      code: seed.code,
      name: seed.name,
      subcategories: seed.subcategories,
      isActive: true,
      isSystemDefault: true,
      sortOrder: seed.sortOrder,
      createdBy: profile?.uid || '',
    }));
  }, [categories, activeFamily, profile]);

  // Integrasi langsung Pengurusan Pengguna (tanpa koleksi pengguna berasingan)
  const memberOptions: MemberOptionItem[] = useMemo(() => {
    const map = new Map<string, MemberOptionItem>();

    // 1. Jika admin: baca terus daripada koleksi users masa nyata
    if (familyUsers.length > 0) {
      familyUsers
        .filter((u) => !u.uid.startsWith('usr_') && u.userId?.trim())
        .forEach((u) => {
          const uidClean = u.userId.trim();
          const dName = (u.displayName || uidClean).trim();
          map.set(uidClean, {
            userId: uidClean,
            displayName: dName,
            label: `${dName} (${uidClean})`,
            status: u.status || 'AKTIF',
          });
        });
    }

    // 2. Untuk ahli biasa (dan sandaran reaktif): baca memberDirectory & memberUserIds pada family doc
    (activeFamily?.memberDirectory || []).forEach((m) => {
      const uidClean = (m.userId || '').trim();
      if (!uidClean || map.has(uidClean)) return;
      const dName = (m.displayName || uidClean).trim();
      map.set(uidClean, {
        userId: uidClean,
        displayName: dName,
        label: `${dName} (${uidClean})`,
        status: m.status || 'AKTIF',
      });
    });

    (activeFamily?.memberUserIds || []).forEach((id) => {
      const uidClean = (id || '').trim();
      if (!uidClean || map.has(uidClean)) return;
      map.set(uidClean, {
        userId: uidClean,
        displayName: uidClean,
        label: `${uidClean} (${uidClean})`,
        status: 'AKTIF',
      });
    });

    if (profile?.userId && !map.has(profile.userId)) {
      const dName = (profile.displayName || profile.userId).trim();
      map.set(profile.userId, {
        userId: profile.userId,
        displayName: dName,
        label: `${dName} (${profile.userId})`,
        status: profile.status || 'AKTIF',
      });
    }

    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'ms'));
  }, [familyUsers, activeFamily?.memberDirectory, activeFamily?.memberUserIds, profile]);

  const memberLabelMap = useMemo(() => {
    const m = new Map<string, string>();
    memberOptions.forEach((opt) => m.set(opt.userId, opt.label));
    return m;
  }, [memberOptions]);

  const resolvePayerLabel = (userId?: string): string => {
    const clean = (userId || '').trim();
    if (!clean) return '-';
    return memberLabelMap.get(clean) || `${clean} (Rekod Lama)`;
  };

  const assetMap = useMemo(() => {
    const m = new Map<string, Asset>();
    assets.forEach((a) => m.set(a.id, a));
    return m;
  }, [assets]);

  const resolveAssetLabel = (assetId?: string): string => {
    const clean = (assetId || '').trim();
    if (!clean) return '-';
    const found = assetMap.get(clean);
    return found ? `${found.name} (${found.assetCode})` : clean;
  };

  // Senarai semua ahli yang muncul dalam rekod sejarah + ahli aktif untuk penapis & laporan
  const filterMemberOptions = useMemo(() => {
    const map = new Map<string, string>();
    memberOptions.forEach((m) => map.set(m.userId, m.label));
    records.forEach((r) => {
      const pid = (r.paidByUserId || '').trim();
      if (pid && !map.has(pid)) {
        map.set(pid, `${pid} (Rekod Lama)`);
      }
    });
    return Array.from(map.entries())
      .map(([userId, label]) => ({ userId, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ms'));
  }, [memberOptions, records]);

  // Pilihan tahun daripada rekod + tahun semasa
  const availableYears = useMemo(() => {
    const set = new Set<string>([currentYear]);
    records.forEach((r) => {
      const y = (r.billingMonth || r.dueDate || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [records, currentYear]);

  const todayStr = toISODate(new Date());

  // =========================================================================
  // PENGIRAAN DASHBOARD & ANALISIS
  // =========================================================================
  const dashboardYearRecords = useMemo(() => {
    return records.filter((r) => {
      if (dashYear !== 'SEMUA' && !(r.billingMonth || '').startsWith(dashYear)) return false;
      if (dashCategory !== 'SEMUA' && r.category !== dashCategory) return false;
      if (dashMember !== 'SEMUA' && (r.paidByUserId || '') !== dashMember) return false;
      return true;
    });
  }, [records, dashYear, dashCategory, dashMember]);

  const dashboardFilteredRecords = useMemo(() => {
    return dashboardYearRecords.filter((r) => {
      if (dashMonth !== 'SEMUA' && (r.billingMonth || '').slice(5, 7) !== dashMonth) return false;
      return true;
    });
  }, [dashboardYearRecords, dashMonth]);

  const dashboardStats = useMemo(() => {
    const targetMonthKey =
      dashYear === 'SEMUA'
        ? todayStr.slice(0, 7)
        : dashMonth !== 'SEMUA'
        ? `${dashYear}-${dashMonth}`
        : `${dashYear}-${currentMonthNum}`;

    const monthScopeRecords = records.filter((r) => {
      if (r.billingMonth !== targetMonthKey) return false;
      if (dashCategory !== 'SEMUA' && r.category !== dashCategory) return false;
      if (dashMember !== 'SEMUA' && (r.paidByUserId || '') !== dashMember) return false;
      return true;
    });

    const jumlahPembayaranBulanIni = monthScopeRecords.reduce(
      (sum, r) => sum + getPaidPortion(r),
      0
    );
    const jumlahAnsuranBulanIni = monthScopeRecords
      .filter((r) => r.category === INSTALLMENT_CATEGORY_NAME)
      .reduce((sum, r) => sum + (r.amount || 0), 0);
    const jumlahKomitmenBulanan = monthScopeRecords.reduce((sum, r) => sum + (r.amount || 0), 0);

    const jumlahSudahDibayar = dashboardFilteredRecords.reduce(
      (sum, r) => sum + getPaidPortion(r),
      0
    );
    const jumlahBelumDibayar = dashboardFilteredRecords.reduce(
      (sum, r) => sum + getUnpaidPortion(r),
      0
    );

    const overdueList = dashboardFilteredRecords.filter((r) => isRecordOverdue(r, todayStr));
    const jumlahPembayaranLewat = overdueList.reduce((sum, r) => sum + getUnpaidPortion(r), 0);

    const jumlahKomitmenTahunan = dashboardYearRecords.reduce((sum, r) => sum + (r.amount || 0), 0);

    return {
      targetMonthKey,
      jumlahPembayaranBulanIni,
      jumlahAnsuranBulanIni,
      jumlahKomitmenBulanan,
      jumlahSudahDibayar,
      jumlahBelumDibayar,
      jumlahPembayaranLewat,
      overdueCount: overdueList.length,
      jumlahKomitmenTahunan,
      overdueList,
    };
  }, [
    records,
    dashboardFilteredRecords,
    dashboardYearRecords,
    dashYear,
    dashMonth,
    dashCategory,
    dashMember,
    currentMonthNum,
    todayStr,
  ]);

  // Carta 1: Perbelanjaan mengikut kategori & pecahan subkategori
  const categoryBreakdown = useMemo(() => {
    const catMap = new Map<string, { kategori: string; jumlah: number; dibayar: number; bil: number }>();
    const subMap = new Map<string, { subkategori: string; kategori: string; jumlah: number; bil: number }>();

    dashboardFilteredRecords.forEach((r) => {
      const cCur = catMap.get(r.category) || {
        kategori: r.category,
        jumlah: 0,
        dibayar: 0,
        bil: 0,
      };
      cCur.jumlah += r.amount || 0;
      cCur.dibayar += getPaidPortion(r);
      cCur.bil += 1;
      catMap.set(r.category, cCur);

      const sKey = `${r.category}::${r.subcategory}`;
      const sCur = subMap.get(sKey) || {
        subkategori: r.subcategory,
        kategori: r.category,
        jumlah: 0,
        bil: 0,
      };
      sCur.jumlah += r.amount || 0;
      sCur.bil += 1;
      subMap.set(sKey, sCur);
    });

    return {
      categories: Array.from(catMap.values()).sort((a, b) => b.jumlah - a.jumlah),
      subcategories: Array.from(subMap.values()).sort((a, b) => b.jumlah - a.jumlah),
    };
  }, [dashboardFilteredRecords]);

  // Carta 2: Trend pembayaran bulanan (12 bulan)
  const monthlyTrendData = useMemo(() => {
    const map = new Map<
      string,
      { bulan: string; bulanPenuh: string; komitmen: number; sudahBayar: number; bil: number }
    >();
    for (let i = 0; i < 12; i++) {
      const mKey = String(i + 1).padStart(2, '0');
      map.set(mKey, {
        bulan: MONTH_NAMES_SHORT[i],
        bulanPenuh: MONTH_NAMES_FULL[i],
        komitmen: 0,
        sudahBayar: 0,
        bil: 0,
      });
    }
    dashboardYearRecords.forEach((r) => {
      const mKey = (r.billingMonth || '').slice(5, 7);
      const entry = map.get(mKey);
      if (entry) {
        entry.komitmen += r.amount || 0;
        entry.sudahBayar += getPaidPortion(r);
        entry.bil += 1;
      }
    });
    return Array.from(map.values());
  }, [dashboardYearRecords]);

  // Carta 3: Perbandingan pembayaran mengikut ahli keluarga
  const memberComparisonData = useMemo(() => {
    const map = new Map<
      string,
      { userId: string; nama: string; komitmen: number; sudahBayar: number; belumBayar: number; bil: number }
    >();
    dashboardFilteredRecords.forEach((r) => {
      const uid = (r.paidByUserId || '').trim() || 'Tidak Ditetapkan';
      const label = uid === 'Tidak Ditetapkan' ? uid : resolvePayerLabel(uid);
      const cur = map.get(uid) || {
        userId: uid,
        nama: label,
        komitmen: 0,
        sudahBayar: 0,
        belumBayar: 0,
        bil: 0,
      };
      cur.komitmen += r.amount || 0;
      cur.sudahBayar += getPaidPortion(r);
      cur.belumBayar += getUnpaidPortion(r);
      cur.bil += 1;
      map.set(uid, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.komitmen - a.komitmen);
  }, [dashboardFilteredRecords, memberLabelMap]);

  // Carta 4: Status pembayaran
  const statusChartData = useMemo(() => {
    const counts: Record<PaymentStatus, { name: string; value: number; amount: number }> = {
      'Sudah Bayar': { name: 'Sudah Bayar', value: 0, amount: 0 },
      'Belum Bayar': { name: 'Belum Bayar', value: 0, amount: 0 },
      'Lewat Bayar': { name: 'Lewat Bayar', value: 0, amount: 0 },
      'Separa Bayar': { name: 'Separa Bayar', value: 0, amount: 0 },
    };
    dashboardFilteredRecords.forEach((r) => {
      const effective: PaymentStatus =
        r.status === 'Belum Bayar' && isRecordOverdue(r, todayStr) ? 'Lewat Bayar' : r.status;
      counts[effective].value += 1;
      counts[effective].amount += r.amount || 0;
    });
    return Object.values(counts).filter((c) => c.value > 0);
  }, [dashboardFilteredRecords, todayStr]);

  // =========================================================================
  // PENAPISAN & SUSUNAN SENARAI PEMBAYARAN
  // =========================================================================
  const listSubcategoryOptions = useMemo(() => {
    const set = new Set<string>();
    effectiveCategories.forEach((c) => {
      if (listCategory === 'SEMUA' || c.name === listCategory) {
        (c.subcategories || []).forEach((s) => set.add(s));
      }
    });
    records.forEach((r) => {
      if ((listCategory === 'SEMUA' || r.category === listCategory) && r.subcategory) {
        set.add(r.subcategory);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ms'));
  }, [effectiveCategories, listCategory, records]);

  const filteredListRecords = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = records.filter((r) => {
      if (listCategory !== 'SEMUA' && r.category !== listCategory) return false;
      if (listSubcategory !== 'SEMUA' && r.subcategory !== listSubcategory) return false;
      if (listYear !== 'SEMUA' && !(r.billingMonth || '').startsWith(listYear)) return false;
      if (listMonth !== 'SEMUA' && (r.billingMonth || '').slice(5, 7) !== listMonth) return false;
      if (listStatus !== 'SEMUA') {
        if (listStatus === 'Lewat Bayar') {
          if (!isRecordOverdue(r, todayStr)) return false;
        } else if (r.status !== listStatus) {
          return false;
        }
      }
      if (listMember !== 'SEMUA' && (r.paidByUserId || '') !== listMember) return false;

      if (q) {
        const match =
          (r.paymentName || '').toLowerCase().includes(q) ||
          (r.provider || '').toLowerCase().includes(q) ||
          (r.accountNumber || '').toLowerCase().includes(q) ||
          (r.paymentId || '').toLowerCase().includes(q) ||
          (r.subcategory || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'amount':
          return ((a.amount || 0) - (b.amount || 0)) * dir;
        case 'billDate':
          return (a.billDate || '').localeCompare(b.billDate || '') * dir;
        case 'paymentDate':
          return (a.paymentDate || '').localeCompare(b.paymentDate || '') * dir;
        case 'status':
          return (a.status || '').localeCompare(b.status || '', 'ms') * dir;
        case 'dueDate':
        default:
          return (a.dueDate || '').localeCompare(b.dueDate || '') * dir;
      }
    });
  }, [
    records,
    searchTerm,
    listCategory,
    listSubcategory,
    listYear,
    listMonth,
    listStatus,
    listMember,
    sortField,
    sortDir,
    todayStr,
  ]);

  const listTotals = useMemo(() => {
    return filteredListRecords.reduce(
      (acc, r) => {
        acc.total += r.amount || 0;
        acc.paid += getPaidPortion(r);
        acc.unpaid += getUnpaidPortion(r);
        return acc;
      },
      { total: 0, paid: 0, unpaid: 0 }
    );
  }, [filteredListRecords]);

  // =========================================================================
  // PEMBAYARAN BERULANG & PERINGATAN
  // =========================================================================
  const recurringSeries = useMemo(() => {
    const groups = new Map<string, PaymentRecord>();
    const recurring = records.filter((r) => r.isRecurring);
    recurring.forEach((r) => {
      const key =
        r.recurrenceParentId ||
        `${r.paymentName.trim().toLowerCase()}|${r.provider.trim().toLowerCase()}|${(r.accountNumber || '').trim().toLowerCase()}`;
      const existing = groups.get(key);
      if (!existing || (r.dueDate || '') > (existing.dueDate || '')) {
        groups.set(key, r);
      }
    });

    return Array.from(groups.values())
      .map((latest) => {
        const nextInfo = computeNextRecurrenceDates({
          dueDate: latest.dueDate,
          billingMonth: latest.billingMonth,
          billDate: latest.billDate,
          frequency: latest.recurrenceFrequency,
          customIntervalDays: latest.customIntervalDays,
        });
        const nextExists = Boolean(
          findDuplicatePaymentRecord(records, {
            paymentName: latest.paymentName,
            provider: latest.provider,
            accountNumber: latest.accountNumber,
            billingMonth: nextInfo.nextBillingMonth,
            dueDate: nextInfo.nextDueDate,
            isRecurring: true,
            recurrenceFrequency: latest.recurrenceFrequency,
          })
        );
        return { latest, nextInfo, nextExists };
      })
      .sort((a, b) => a.nextInfo.nextDueDate.localeCompare(b.nextInfo.nextDueDate));
  }, [records]);

  const paymentReminders = useMemo(() => {
    const overdue: PaymentRecord[] = [];
    const dueSoon: PaymentRecord[] = [];
    const upcoming: PaymentRecord[] = [];

    records.forEach((r) => {
      if (r.status === 'Sudah Bayar') return;
      if (isRecordOverdue(r, todayStr)) {
        overdue.push(r);
      } else if (isRecordDueSoon(r, 7, todayStr)) {
        dueSoon.push(r);
      } else {
        const diff = getDaysUntilDue(r.dueDate, todayStr);
        if (diff > 7 && diff <= 30) {
          upcoming.push(r);
        }
      }
    });

    overdue.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    dueSoon.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    upcoming.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

    return { overdue, dueSoon, upcoming };
  }, [records, todayStr]);

  const urgentAlertsCount = paymentReminders.overdue.length + paymentReminders.dueSoon.length;

  // =========================================================================
  // TINDAKAN (ACTIONS)
  // =========================================================================
  const openQuickStatus = (record: PaymentRecord) => {
    setStatusTarget(record);
    setQuickStatus(record.status === 'Belum Bayar' ? 'Sudah Bayar' : record.status);
    setQuickPaymentDate(record.paymentDate || todayStr);
    setQuickPaidAmount(
      record.paidAmount !== undefined ? String(record.paidAmount) : String(record.amount)
    );
    setQuickPaymentMethod(record.paymentMethod || 'FPX');
    setQuickPaidBy(record.paidByUserId || profile?.userId || '');
  };

  const handleConfirmQuickStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusTarget || !activeFamily || !profile) return;
    setUpdatingStatus(true);
    setErrorMsg('');
    try {
      await quickUpdatePaymentStatus(statusTarget, activeFamily, profile, quickStatus, {
        paymentDate: quickPaymentDate,
        paidAmount:
          quickStatus === 'Separa Bayar'
            ? Number(quickPaidAmount) || 0
            : quickStatus === 'Sudah Bayar'
            ? statusTarget.amount
            : undefined,
        paymentMethod: quickPaymentMethod,
        paidByUserId: quickPaidBy || profile.userId,
      });
      setNotice(`Status "${statusTarget.paymentName}" dikemas kini kepada ${quickStatus}.`);
      setStatusTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengemas kini status pembayaran.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleMarkPaidNow = async (record: PaymentRecord) => {
    if (!activeFamily || !profile) return;
    setErrorMsg('');
    try {
      await quickUpdatePaymentStatus(record, activeFamily, profile, 'Sudah Bayar', {
        paymentDate: todayStr,
        paidAmount: record.amount,
        paidByUserId: record.paidByUserId || profile.userId,
      });
      setNotice(`"${record.paymentName}" (${record.paymentId}) ditandakan Sudah Bayar.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menandakan pembayaran.');
    }
  };

  const handleGenerateNext = async (source: PaymentRecord) => {
    if (!activeFamily || !profile) return;
    setGeneratingId(source.id);
    setErrorMsg('');
    try {
      const res = await generateNextRecurringPayment(source, activeFamily, profile, records);
      if (res.created) {
        setNotice(
          `Rekod tempoh seterusnya (${res.newPaymentId}) bagi "${source.paymentName}" berjaya dijana sebagai Belum Bayar.`
        );
      } else {
        setNotice(res.reason || 'Rekod bagi tempoh seterusnya sudah wujud.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjana rekod berulang.');
    } finally {
      setGeneratingId(null);
    }
  };

  const handleGenerateAllPending = async () => {
    if (!activeFamily || !profile) return;
    const pendingItems = recurringSeries.filter((s) => !s.nextExists);
    if (pendingItems.length === 0) {
      setNotice('Semua rekod pembayaran berulang bagi tempoh seterusnya telah pun dijana.');
      return;
    }

    setGeneratingBatch(true);
    setErrorMsg('');
    let createdCount = 0;
    try {
      for (const item of pendingItems) {
        const res = await generateNextRecurringPayment(item.latest, activeFamily, profile, records);
        if (res.created) createdCount += 1;
      }
      setNotice(`${createdCount} rekod pembayaran berulang tempoh seterusnya berjaya dijana (status Belum Bayar).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjana rekod berulang secara pukal.');
    } finally {
      setGeneratingBatch(false);
    }
  };

  const handleConfirmSoftDelete = async () => {
    if (!deleteTarget || !activeFamily || !profile || !isAdmin) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      await softDeletePaymentRecord(deleteTarget, activeFamily, profile);
      setNotice(`Rekod ${deleteTarget.paymentId} (${deleteTarget.paymentName}) berjaya dipadamkan.`);
      setDeleteTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memadam rekod pembayaran.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportExcel = () => {
    if (!activeFamily || !isAdmin) return;
    const dataToExport = activeTab === 'SENARAI' ? filteredListRecords : dashboardFilteredRecords;
    exportPaymentRecordsExcel({
      familyName: activeFamily.name,
      records: dataToExport,
      resolvePayerLabel,
      resolveAssetLabel,
    });
  };

  const handleExportCsv = () => {
    if (!activeFamily || !isAdmin) return;
    const dataToExport = activeTab === 'SENARAI' ? filteredListRecords : dashboardFilteredRecords;
    if (dataToExport.length === 0) {
      setErrorMsg('Tiada rekod untuk dieksport ke CSV.');
      return;
    }
    exportPaymentRecordsCsv({
      familyName: activeFamily.name,
      records: dataToExport,
      resolvePayerLabel,
      resolveAssetLabel,
    });
  };

  const selectableQuickPayers = useMemo(() => {
    const activeOnly = memberOptions.filter((m) => m.status === 'AKTIF');
    if (
      statusTarget?.paidByUserId &&
      !activeOnly.some((m) => m.userId === statusTarget.paidByUserId)
    ) {
      return [
        ...activeOnly,
        {
          userId: statusTarget.paidByUserId,
          displayName: statusTarget.paidByUserId,
          label: resolvePayerLabel(statusTarget.paidByUserId),
          status: 'TIDAK_AKTIF' as const,
        },
      ];
    }
    return activeOnly;
  }, [memberOptions, statusTarget, memberLabelMap]);

  if (!activeFamily || !profile) {
    return null;
  }

  return (
    <div className="space-y-6">
      {/* Header Modul */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 no-print">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Pembayaran Bil dan Ansuran
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeFamily.name} · Pengurusan bil utiliti, pembiayaan, cukai, takaful dan komitmen berkala keluarga
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('TAMBAH')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Pembayaran</span>
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setShowCategoryModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold min-h-[44px] whitespace-nowrap"
              >
                <FolderCog className="w-4 h-4" />
                <span>Urus Kategori</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold min-h-[44px] whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>Eksport Excel</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold min-h-[44px] whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-blue-700" />
                <span>Eksport CSV</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold min-h-[44px] whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak / PDF</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Print Header (hanya kelihatan semasa cetak) */}
      <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
        <h1 className="text-lg font-bold text-slate-900">
          Laporan Pembayaran Bil dan Ansuran — {activeFamily.name}
        </h1>
        <p className="text-xs text-slate-600">
          Dicetak pada: {formatDateMY(todayStr)} · Jumlah Rekod: {records.length}
        </p>
      </div>

      {/* Notis & Ralat */}
      {notice && (
        <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-center justify-between gap-3 no-print">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="text-emerald-700 hover:text-emerald-900 shrink-0"
            aria-label="Tutup notis"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700 flex items-center justify-between gap-3 no-print">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-700 hover:text-red-900 shrink-0"
            aria-label="Tutup ralat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 5 Tab Utama Modul */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200 no-print">
        {(
          [
            { id: 'DASHBOARD', label: 'Dashboard Pembayaran', icon: CreditCard },
            { id: 'SENARAI', label: `Senarai Pembayaran (${records.length})`, icon: ListFilter },
            { id: 'TAMBAH', label: 'Tambah Pembayaran', icon: Plus },
            { id: 'BERULANG', label: `Pembayaran Berulang (${recurringSeries.length})`, icon: Repeat },
            {
              id: 'PERINGATAN',
              label:
                urgentAlertsCount > 0
                  ? `Peringatan Pembayaran (${urgentAlertsCount})`
                  : 'Peringatan Pembayaran',
              icon: Bell,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-t-lg text-xs font-semibold whitespace-nowrap border-b-2 transition-colors min-h-[44px] ${
                isActive
                  ? 'border-emerald-600 text-emerald-700 bg-emerald-50/70'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: DASHBOARD PEMBAYARAN                                         */}
      {/* =================================================================== */}
      {activeTab === 'DASHBOARD' && (
        <div className="space-y-6">
          {/* Penapis Dashboard */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 no-print">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tahun
                </label>
                <select
                  value={dashYear}
                  onChange={(e) => setDashYear(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                >
                  <option value="SEMUA">Semua Tahun</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Bulan
                </label>
                <select
                  value={dashMonth}
                  onChange={(e) => setDashMonth(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                >
                  <option value="SEMUA">Semua Bulan</option>
                  {MONTH_NAMES_FULL.map((mName, idx) => {
                    const code = String(idx + 1).padStart(2, '0');
                    return (
                      <option key={code} value={code}>
                        {mName}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Kategori
                </label>
                <select
                  value={dashCategory}
                  onChange={(e) => setDashCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                >
                  <option value="SEMUA">Semua Kategori</option>
                  {effectiveCategories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Ahli Keluarga (Dibayar Oleh)
                </label>
                <select
                  value={dashMember}
                  onChange={(e) => setDashMember(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                >
                  <option value="SEMUA">Semua Ahli Keluarga</option>
                  {filterMemberOptions.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 7 Kad Statistik Khusus */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-100">
                <span>Jumlah Pembayaran Bulan Ini</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-100 shrink-0" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : formatRM(dashboardStats.jumlahPembayaranBulanIni)}
              </div>
              <div className="mt-1 text-[11px] text-emerald-100/90">
                Tempoh rujukan: {dashboardStats.targetMonthKey}
              </div>
            </div>

            <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-blue-100">
                <span>Jumlah Ansuran Bulan Ini</span>
                <CreditCard className="w-4 h-4 text-blue-100 shrink-0" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : formatRM(dashboardStats.jumlahAnsuranBulanIni)}
              </div>
              <div className="mt-1 text-[11px] text-blue-100/90">
                Kategori Ansuran &amp; Pembiayaan
              </div>
            </div>

            <div className="bg-gradient-to-br from-slate-800 to-slate-900 text-white rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span>Jumlah Komitmen Bulanan</span>
                <CalendarClock className="w-4 h-4 text-slate-300 shrink-0" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : formatRM(dashboardStats.jumlahKomitmenBulanan)}
              </div>
              <div className="mt-1 text-[11px] text-slate-300">
                Semua bil &amp; ansuran bulan {dashboardStats.targetMonthKey}
              </div>
            </div>

            <div className="bg-gradient-to-br from-teal-600 to-cyan-700 text-white rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-cyan-100">
                <span>Jumlah Sudah Dibayar</span>
                <CheckCircle2 className="w-4 h-4 text-cyan-100 shrink-0" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : formatRM(dashboardStats.jumlahSudahDibayar)}
              </div>
              <div className="mt-1 text-[11px] text-cyan-100/90">
                Mengikut penapis aktif
              </div>
            </div>

            <div className="bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-100">
                <span>Jumlah Belum Dibayar</span>
                <Clock className="w-4 h-4 text-amber-100 shrink-0" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : formatRM(dashboardStats.jumlahBelumDibayar)}
              </div>
              <div className="mt-1 text-[11px] text-amber-100/90">
                Baki belum dijelaskan
              </div>
            </div>

            <div className="bg-gradient-to-br from-rose-600 to-red-700 text-white rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-rose-100">
                <span>Jumlah Pembayaran Lewat</span>
                <AlertCircle className="w-4 h-4 text-rose-100 shrink-0" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : formatRM(dashboardStats.jumlahPembayaranLewat)}
              </div>
              <div className="mt-1 text-[11px] text-rose-100/90">
                {dashboardStats.overdueCount} bil / ansuran tertunggak
              </div>
            </div>

            <div className="bg-gradient-to-br from-violet-600 to-purple-700 text-white rounded-2xl p-5 sm:col-span-2 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-violet-100">
                <span>Jumlah Komitmen Tahunan ({dashYear === 'SEMUA' ? 'Semua Tahun' : dashYear})</span>
                <Users className="w-4 h-4 text-violet-100 shrink-0" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-bold tabular-nums">
                {loading ? '—' : formatRM(dashboardStats.jumlahKomitmenTahunan)}
              </div>
              <div className="mt-1 text-[11px] text-violet-100/90">
                {dashboardYearRecords.length} rekod bil &amp; ansuran tahunan
              </div>
            </div>
          </section>

          {/* 4 Carta Analitik */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Carta 1: Perbelanjaan Mengikut Kategori & Subkategori */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Perbelanjaan Mengikut Kategori &amp; Subkategori
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Agihan komitmen bil dan ansuran mengikut kategori utama
                </p>
              </div>
              {categoryBreakdown.categories.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                  Tiada data kategori bagi penapis dipilih.
                </div>
              ) : (
                <>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={categoryBreakdown.categories}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis
                          dataKey="kategori"
                          tick={{ fontSize: 10, fill: '#64748B' }}
                          tickFormatter={(v: string) => (v.length > 14 ? `${v.slice(0, 14)}…` : v)}
                        />
                        <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                        <Tooltip formatter={(val) => formatRM(Number(val ?? 0))} />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar dataKey="jumlah" name="Komitmen (RM)" fill="#0F172A" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="dibayar" name="Sudah Dibayar (RM)" fill="#16A34A" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="border-t border-slate-100 pt-3">
                    <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2">
                      Subkategori Tertinggi
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {categoryBreakdown.subcategories.slice(0, 6).map((s) => (
                        <div
                          key={`${s.kategori}_${s.subkategori}`}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70 text-xs"
                        >
                          <span className="truncate text-slate-700 font-medium">{s.subkategori}</span>
                          <span className="font-mono font-bold text-slate-900 shrink-0 tabular-nums">
                            {formatRM(s.jumlah)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Carta 2: Trend Pembayaran Bulanan */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Trend Pembayaran Bulanan ({dashYear === 'SEMUA' ? 'Keseluruhan' : dashYear})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perbandingan komitmen bil berbanding jumlah sudah dibayar setiap bulan
                </p>
              </div>
              {dashboardYearRecords.length === 0 ? (
                <div className="h-64 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                  Tiada rekod trend bulanan dalam tahun ini.
                </div>
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={monthlyTrendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="bulan" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip formatter={(val) => formatRM(Number(val ?? 0))} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Area
                        type="monotone"
                        dataKey="komitmen"
                        name="Jumlah Komitmen (RM)"
                        stroke="#0284C7"
                        fill="#0284C7"
                        fillOpacity={0.15}
                      />
                      <Area
                        type="monotone"
                        dataKey="sudahBayar"
                        name="Sudah Dibayar (RM)"
                        stroke="#16A34A"
                        fill="#16A34A"
                        fillOpacity={0.2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Carta 3: Perbandingan Pembayaran Mengikut Ahli Keluarga */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Perbandingan Pembayaran Mengikut Ahli Keluarga
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Berdasarkan rekod Dibayar Oleh (Nama Ahli Keluarga &amp; ID Pengguna)
                </p>
              </div>
              {memberComparisonData.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                  Tiada data pembayar bagi penapis dipilih.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={memberComparisonData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="nama" tick={{ fontSize: 10, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip formatter={(val) => formatRM(Number(val ?? 0))} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="sudahBayar" name="Sudah Dibayar (RM)" fill="#16A34A" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="belumBayar" name="Belum Bayar (RM)" fill="#D97706" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Carta 4: Status Pembayaran */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Taburan Status Pembayaran
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bilangan dan jumlah RM mengikut status semasa bil dan ansuran
                </p>
              </div>
              {statusChartData.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                  Tiada rekod status untuk dipaparkan.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusChartData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={45}
                        outerRadius={78}
                        paddingAngle={2}
                      >
                        {statusChartData.map((entry, idx) => {
                          const color =
                            entry.name === 'Sudah Bayar'
                              ? '#16A34A'
                              : entry.name === 'Lewat Bayar'
                              ? '#DC2626'
                              : entry.name === 'Separa Bayar'
                              ? '#D97706'
                              : CHART_COLORS[idx % CHART_COLORS.length];
                          return <Cell key={entry.name} fill={color} />;
                        })}
                      </Pie>
                      <Tooltip
                        formatter={(val, _name, props) =>
                          `${val} rekod (${formatRM(Number(props?.payload?.amount ?? 0))})`
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </section>

          {/* Laporan & Ringkasan Berstruktur */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Laporan Terperinci Pembayaran Bil &amp; Ansuran
              </h3>
              <div className="flex flex-wrap gap-1.5 no-print">
                {(
                  [
                    { id: 'BULANAN', label: 'Bulanan & Tahunan' },
                    { id: 'KATEGORI', label: 'Mengikut Kategori' },
                    { id: 'AHLI', label: 'Mengikut Ahli Keluarga' },
                    { id: 'TERTUNGGAK', label: `Tertunggak (${dashboardStats.overdueList.length})` },
                  ] as const
                ).map((rt) => (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => setReportTab(rt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] ${
                      reportTab === rt.id
                        ? 'bg-[#0F172A] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {rt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 sm:p-5 overflow-x-auto">
              {reportTab === 'BULANAN' && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600 bg-slate-50">
                      <th className="py-2.5 px-3 font-semibold">Bulan</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Bil. Rekod</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Jumlah Komitmen</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Sudah Dibayar</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Baki Belum Bayar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthlyTrendData.map((row) => (
                      <tr key={row.bulan} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{row.bulanPenuh}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.bil}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatRM(row.komitmen)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-semibold tabular-nums">
                          {formatRM(row.sudahBayar)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-amber-700 tabular-nums">
                          {formatRM(Math.max(0, row.komitmen - row.sudahBayar))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {reportTab === 'KATEGORI' && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600 bg-slate-50">
                      <th className="py-2.5 px-3 font-semibold">Kategori Utama</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Bil. Rekod</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Jumlah Komitmen</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Sudah Dibayar</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Baki Belum Bayar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {categoryBreakdown.categories.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          Tiada data kategori bagi julat ini.
                        </td>
                      </tr>
                    ) : (
                      categoryBreakdown.categories.map((c) => (
                        <tr key={c.kategori} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{c.kategori}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.bil}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatRM(c.jumlah)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-semibold tabular-nums">
                            {formatRM(c.dibayar)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-amber-700 tabular-nums">
                            {formatRM(Math.max(0, c.jumlah - c.dibayar))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {reportTab === 'AHLI' && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600 bg-slate-50">
                      <th className="py-2.5 px-3 font-semibold">Ahli Keluarga (ID Pengguna)</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Bil. Rekod</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Jumlah Komitmen</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Sudah Dibayar</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Belum Dibayar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {memberComparisonData.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-500">
                          Tiada rekod pembayar bagi julat ini.
                        </td>
                      </tr>
                    ) : (
                      memberComparisonData.map((m) => (
                        <tr key={m.userId} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{m.nama}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.bil}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatRM(m.komitmen)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-semibold tabular-nums">
                            {formatRM(m.sudahBayar)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-amber-700 tabular-nums">
                            {formatRM(m.belumBayar)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {reportTab === 'TERTUNGGAK' && (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600 bg-slate-50">
                      <th className="py-2.5 px-3 font-semibold">ID Rekod</th>
                      <th className="py-2.5 px-3 font-semibold">Nama Pembayaran</th>
                      <th className="py-2.5 px-3 font-semibold">Penyedia</th>
                      <th className="py-2.5 px-3 font-semibold">Tarikh Akhir</th>
                      <th className="py-2.5 px-3 font-semibold">Dibayar Oleh</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Baki Tertunggak</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboardStats.overdueList.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-emerald-700 font-medium">
                          Tiada pembayaran tertunggak atau lewat tempoh.
                        </td>
                      </tr>
                    ) : (
                      dashboardStats.overdueList.map((r) => (
                        <tr key={r.id} className="hover:bg-red-50/40">
                          <td className="py-2.5 px-3 font-mono text-slate-700">{r.paymentId}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{r.paymentName}</td>
                          <td className="py-2.5 px-3 text-slate-600">{r.provider}</td>
                          <td className="py-2.5 px-3 font-mono text-red-700 font-semibold tabular-nums">
                            {formatDateMY(r.dueDate)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            {resolvePayerLabel(r.paidByUserId)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-red-700 tabular-nums">
                            {formatRM(getUnpaidPortion(r))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: SENARAI PEMBAYARAN                                           */}
      {/* =================================================================== */}
      {activeTab === 'SENARAI' && (
        <div className="space-y-4">
          {/* Carian & Penapis */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama pembayaran, penyedia, nombor akaun atau ID rekod..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                />
              </div>
              <div className="flex gap-2">
                <select
                  value={sortField}
                  onChange={(e) => setSortField(e.target.value as ListSortField)}
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
                  aria-label="Susun mengikut"
                >
                  <option value="dueDate">Susun: Tarikh Akhir</option>
                  <option value="billDate">Susun: Tarikh Bil</option>
                  <option value="paymentDate">Susun: Tarikh Pembayaran</option>
                  <option value="amount">Susun: Jumlah (RM)</option>
                  <option value="status">Susun: Status</option>
                </select>
                <button
                  type="button"
                  onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 min-h-[44px] whitespace-nowrap"
                >
                  {sortDir === 'asc' ? 'Menaik ↑' : 'Menurun ↓'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <select
                value={listCategory}
                onChange={(e) => {
                  setListCategory(e.target.value);
                  setListSubcategory('SEMUA');
                }}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                aria-label="Tapis kategori"
              >
                <option value="SEMUA">Semua Kategori</option>
                {effectiveCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={listSubcategory}
                onChange={(e) => setListSubcategory(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                aria-label="Tapis subkategori"
              >
                <option value="SEMUA">Semua Subkategori</option>
                {listSubcategoryOptions.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>

              <select
                value={listMonth}
                onChange={(e) => setListMonth(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                aria-label="Tapis bulan"
              >
                <option value="SEMUA">Semua Bulan</option>
                {MONTH_NAMES_FULL.map((mName, idx) => (
                  <option key={mName} value={String(idx + 1).padStart(2, '0')}>
                    {mName}
                  </option>
                ))}
              </select>

              <select
                value={listYear}
                onChange={(e) => setListYear(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                aria-label="Tapis tahun"
              >
                <option value="SEMUA">Semua Tahun</option>
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <select
                value={listStatus}
                onChange={(e) => setListStatus(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                aria-label="Tapis status"
              >
                <option value="SEMUA">Semua Status</option>
                {PAYMENT_STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={listMember}
                onChange={(e) => setListMember(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                aria-label="Tapis ahli keluarga"
              >
                <option value="SEMUA">Semua Ahli Keluarga</option>
                {filterMemberOptions.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Ringkasan Hasil Tapisan */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-900 text-white rounded-xl text-xs">
            <div className="font-semibold">
              Jumlah hasil tapisan: <span className="font-mono">{filteredListRecords.length}</span> rekod
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
              <span>Jumlah: {formatRM(listTotals.total)}</span>
              <span className="text-emerald-300">Dibayar: {formatRM(listTotals.paid)}</span>
              <span className="text-amber-300">Baki: {formatRM(listTotals.unpaid)}</span>
            </div>
          </div>

          {/* Jadual Desktop & Kad Mudah Alih */}
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              Memuatkan rekod pembayaran bil dan ansuran...
            </div>
          ) : filteredListRecords.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">Tiada Rekod Pembayaran Ditemui</p>
              <p className="text-xs text-slate-500">
                Cuba laraskan penapis carian atau tambah rekod pembayaran bil baharu.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('TAMBAH')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold mt-2 min-h-[40px]"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Pembayaran Pertama</span>
              </button>
            </div>
          ) : (
            <>
              {/* Jadual Desktop */}
              <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-3 px-3 font-semibold">ID &amp; Pembayaran</th>
                      <th className="py-3 px-3 font-semibold">Kategori / Penyedia</th>
                      <th className="py-3 px-3 font-semibold">Bulan / Tarikh Akhir</th>
                      <th className="py-3 px-3 font-semibold">Dibayar Oleh</th>
                      <th className="py-3 px-3 font-semibold text-right">Jumlah</th>
                      <th className="py-3 px-3 font-semibold">Status &amp; Kaedah</th>
                      <th className="py-3 px-3 font-semibold text-right no-print">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredListRecords.map((r) => {
                      const overdue = isRecordOverdue(r, todayStr);
                      const badgeCls = overdue
                        ? STATUS_BADGE_MAP['Lewat Bayar']
                        : STATUS_BADGE_MAP[r.status];
                      return (
                        <tr key={r.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-3">
                            <div className="font-mono text-[11px] text-slate-500 flex items-center gap-1.5">
                              <span>{r.paymentId}</span>
                              {r.isRecurring && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-sans font-semibold"
                                  title={`Berulang: ${r.recurrenceFrequency}`}
                                >
                                  {r.recurrenceFrequency}
                                </span>
                              )}
                            </div>
                            <div className="font-semibold text-slate-900 mt-0.5">{r.paymentName}</div>
                            {r.accountNumber && (
                              <div className="text-[11px] font-mono text-slate-500">
                                Akaun: {r.accountNumber}
                              </div>
                            )}
                            {r.assetId && (
                              <Link
                                to={`/aset/${r.assetId}`}
                                className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-200 text-[11px] font-medium"
                              >
                                <Package className="w-3 h-3 shrink-0" />
                                <span className="truncate max-w-[200px]">
                                  {resolveAssetLabel(r.assetId)}
                                </span>
                              </Link>
                            )}
                          </td>

                          <td className="py-3 px-3">
                            <div className="font-medium text-slate-800">{r.category}</div>
                            <div className="text-[11px] text-slate-500">
                              {r.subcategory} · {r.provider}
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-mono font-semibold text-slate-800">
                              Bil: {r.billingMonth}
                            </div>
                            <div
                              className={`text-[11px] font-mono tabular-nums ${
                                overdue ? 'text-red-700 font-bold' : 'text-slate-600'
                              }`}
                            >
                              Akhir: {formatDateMY(r.dueDate)}
                            </div>
                            {r.paymentDate && (
                              <div className="text-[11px] font-mono text-emerald-700 tabular-nums">
                                Bayar: {formatDateMY(r.paymentDate)}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 text-slate-800 font-medium">
                            {resolvePayerLabel(r.paidByUserId)}
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-bold text-slate-900">{formatRM(r.amount)}</div>
                            {r.status === 'Separa Bayar' && (
                              <div className="text-[11px] text-amber-700">
                                Dibayar: {formatRM(r.paidAmount || 0)}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3">
                            <button
                              type="button"
                              onClick={() => openQuickStatus(r)}
                              className={`inline-flex items-center px-2 py-1 rounded-md border text-[11px] font-semibold ${badgeCls} hover:opacity-85`}
                              title="Klik untuk kemas kini status pembayaran"
                            >
                              {overdue && r.status === 'Belum Bayar' ? 'Lewat Bayar' : r.status}
                            </button>
                            <div className="text-[11px] text-slate-500 mt-1">{r.paymentMethod}</div>
                          </td>

                          <td className="py-3 px-3 text-right whitespace-nowrap no-print">
                            <div className="inline-flex items-center gap-1">
                              {r.receiptUrl && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewProofRecord(r)}
                                  className="p-2 rounded-lg border border-slate-200 text-emerald-700 hover:bg-emerald-50"
                                  title="Pratonton & muat turun bukti pembayaran"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setEditingRecord(r)}
                                className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                                title="Sunting rekod"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(r)}
                                  className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                                  title="Padam rekod (Admin)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Kad Responsif Telefon Pintar / Tablet */}
              <div className="lg:hidden space-y-3">
                {filteredListRecords.map((r) => {
                  const overdue = isRecordOverdue(r, todayStr);
                  const badgeCls = overdue
                    ? STATUS_BADGE_MAP['Lewat Bayar']
                    : STATUS_BADGE_MAP[r.status];
                  return (
                    <div
                      key={r.id}
                      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                            <span>{r.paymentId}</span>
                            {r.isRecurring && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-sans font-semibold">
                                {r.recurrenceFrequency}
                              </span>
                            )}
                          </div>
                          <h4 className="font-semibold text-sm text-slate-900 mt-0.5">
                            {r.paymentName}
                          </h4>
                          <p className="text-xs text-slate-500">
                            {r.category} · {r.subcategory}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono text-base font-bold text-slate-900 tabular-nums">
                            {formatRM(r.amount)}
                          </div>
                          <button
                            type="button"
                            onClick={() => openQuickStatus(r)}
                            className={`mt-1 inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeCls}`}
                          >
                            {overdue && r.status === 'Belum Bayar' ? 'Lewat Bayar' : r.status}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <div>
                          <span className="text-slate-500 block text-[11px]">Penyedia &amp; Akaun</span>
                          <span className="font-medium text-slate-800">{r.provider}</span>
                          {r.accountNumber && (
                            <span className="block font-mono text-[11px] text-slate-500">
                              {r.accountNumber}
                            </span>
                          )}
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[11px]">Tarikh Akhir ({r.billingMonth})</span>
                          <span className={`font-mono font-semibold ${overdue ? 'text-red-700' : 'text-slate-800'}`}>
                            {formatDateMY(r.dueDate)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[11px]">Dibayar Oleh</span>
                          <span className="font-medium text-slate-800">
                            {resolvePayerLabel(r.paidByUserId)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[11px]">Kaedah Bayaran</span>
                          <span className="font-medium text-slate-800">{r.paymentMethod}</span>
                        </div>
                        {r.assetId && (
                          <div className="col-span-2 pt-1 border-t border-slate-200/70">
                            <span className="text-slate-500 block text-[11px]">Aset Berkaitan</span>
                            <Link
                              to={`/aset/${r.assetId}`}
                              className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-semibold mt-0.5"
                            >
                              <Package className="w-3 h-3 shrink-0" />
                              <span>{resolveAssetLabel(r.assetId)}</span>
                            </Link>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1 no-print">
                        {r.status !== 'Sudah Bayar' && (
                          <button
                            type="button"
                            onClick={() => handleMarkPaidNow(r)}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold min-h-[40px]"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Sudah Bayar</span>
                          </button>
                        )}
                        {r.receiptUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewProofRecord(r)}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold min-h-[40px]"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Bukti</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingRecord(r)}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold min-h-[40px]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold min-h-[40px]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: TAMBAH PEMBAYARAN                                            */}
      {/* =================================================================== */}
      {activeTab === 'TAMBAH' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <div className="mb-5 pb-3 border-b border-slate-200">
            <h3 className="font-display text-base font-bold text-slate-900">
              Tambah Rekod Pembayaran Bil / Ansuran Baharu
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Lengkapkan butiran bil, jumlah, status, pembayar ahli keluarga dan muat naik bukti jika ada. ID Rekod dijana secara automatik.
            </p>
          </div>
          <PaymentRecordForm
            family={activeFamily}
            profile={profile}
            categories={effectiveCategories}
            assets={assets}
            existingRecords={records}
            memberOptions={memberOptions}
            onSuccess={(msg) => {
              setNotice(msg);
              setActiveTab('SENARAI');
            }}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: PEMBAYARAN BERULANG                                          */}
      {/* =================================================================== */}
      {activeTab === 'BERULANG' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Jadual &amp; Penjanaan Pembayaran Berulang
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Sistem menjana rekod tempoh seterusnya dengan status <span className="font-semibold text-slate-700">Belum Bayar</span> dan menghalang pendua secara automatik.
              </p>
            </div>
            <button
              type="button"
              disabled={generatingBatch || recurringSeries.every((s) => s.nextExists)}
              onClick={handleGenerateAllPending}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[44px] disabled:opacity-50 whitespace-nowrap"
            >
              <Repeat className="w-4 h-4" />
              <span>
                {generatingBatch
                  ? 'Menjana...'
                  : 'Jana Semua Tempoh Seterusnya'}
              </span>
            </button>
          </div>

          {recurringSeries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                Tiada Rekod Pembayaran Berulang Ditetapkan
              </p>
              <p className="text-xs text-slate-500">
                Tandakan pilihan &ldquo;Tetapkan Sebagai Pembayaran Berulang&rdquo; semasa menambah atau menyunting mana-mana bil atau ansuran.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {recurringSeries.map(({ latest, nextInfo, nextExists }) => (
                <div
                  key={latest.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
                            {latest.recurrenceFrequency || 'Bulanan'}
                            {latest.recurrenceFrequency === 'Tersuai' && latest.customIntervalDays
                              ? ` (${latest.customIntervalDays} hari)`
                              : ''}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {latest.paymentId}
                          </span>
                        </div>
                        <h4 className="font-semibold text-sm text-slate-900 mt-1">
                          {latest.paymentName}
                        </h4>
                        <p className="text-xs text-slate-500">
                          {latest.provider} · {latest.subcategory}
                        </p>
                      </div>
                      <div className="font-mono text-base font-bold text-slate-900 shrink-0 tabular-nums">
                        {formatRM(latest.amount)}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-lg border border-slate-100">
                      <div>
                        <span className="text-slate-500 block text-[11px]">Rekod Terkini</span>
                        <span className="font-mono font-semibold text-slate-800">
                          {latest.billingMonth} · {formatDateMY(latest.dueDate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Tempoh Seterusnya</span>
                        <span className="font-mono font-semibold text-emerald-700">
                          {nextInfo.nextBillingMonth} · {formatDateMY(nextInfo.nextDueDate)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <span className="text-[11px] text-slate-600">
                      {resolvePayerLabel(latest.paidByUserId)}
                    </span>
                    {nextExists ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Sudah Dijana</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={generatingId === latest.id}
                        onClick={() => handleGenerateNext(latest)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold min-h-[40px] disabled:opacity-60"
                      >
                        <Repeat className="w-3.5 h-3.5" />
                        <span>
                          {generatingId === latest.id ? 'Menjana...' : 'Jana Tempoh Seterusnya'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: PERINGATAN PEMBAYARAN                                        */}
      {/* =================================================================== */}
      {activeTab === 'PERINGATAN' && (
        <div className="space-y-6">
          {/* Tertunggak */}
          <section className="bg-white border border-red-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 bg-red-50 border-b border-red-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-700" />
                <h3 className="font-display text-sm font-bold text-red-900">
                  Pembayaran Tertunggak / Lewat Tempoh ({paymentReminders.overdue.length})
                </h3>
              </div>
            </div>
            {paymentReminders.overdue.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Tiada bil atau ansuran tertunggak buat masa ini.
              </div>
            ) : (
              <div className="divide-y divide-red-100">
                {paymentReminders.overdue.map((r) => {
                  const lateDays = Math.abs(getDaysUntilDue(r.dueDate, todayStr));
                  return (
                    <div
                      key={r.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[11px] font-bold">
                            Lewat {lateDays > 0 ? `${lateDays} hari` : 'Tempoh'}
                          </span>
                          <span className="font-mono text-xs text-slate-500">{r.paymentId}</span>
                        </div>
                        <div className="font-semibold text-sm text-slate-900 mt-1">
                          {r.paymentName}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {r.provider} · Akhir: <span className="font-mono font-semibold text-red-700">{formatDateMY(r.dueDate)}</span> ·{' '}
                          {resolvePayerLabel(r.paidByUserId)}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="font-mono text-base font-bold text-red-700 mr-2 tabular-nums">
                          {formatRM(getUnpaidPortion(r))}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleMarkPaidNow(r)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[40px]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Bayar Penuh</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openQuickStatus(r)}
                          className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 min-h-[40px]"
                        >
                          Kemaskini Status
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Hampir Tamat Tempoh (<= 7 Hari) */}
          <section className="bg-white border border-amber-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-700" />
                <h3 className="font-display text-sm font-bold text-amber-900">
                  Hampir Tamat Tempoh — Dalam 7 Hari ({paymentReminders.dueSoon.length})
                </h3>
              </div>
            </div>
            {paymentReminders.dueSoon.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Tiada bil atau ansuran yang hampir tamat tempoh dalam 7 hari akan datang.
              </div>
            ) : (
              <div className="divide-y divide-amber-100">
                {paymentReminders.dueSoon.map((r) => {
                  const daysLeft = getDaysUntilDue(r.dueDate, todayStr);
                  return (
                    <div
                      key={r.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-bold">
                            {daysLeft === 0 ? 'Hari Ini' : daysLeft === 1 ? 'Esok' : `${daysLeft} hari lagi`}
                          </span>
                          <span className="font-mono text-xs text-slate-500">{r.paymentId}</span>
                        </div>
                        <div className="font-semibold text-sm text-slate-900 mt-1">
                          {r.paymentName}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {r.provider} · Akhir: <span className="font-mono font-semibold text-amber-800">{formatDateMY(r.dueDate)}</span> ·{' '}
                          {resolvePayerLabel(r.paidByUserId)}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="font-mono text-base font-bold text-slate-900 mr-2 tabular-nums">
                          {formatRM(getUnpaidPortion(r))}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleMarkPaidNow(r)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[40px]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Bayar Penuh</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openQuickStatus(r)}
                          className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 min-h-[40px]"
                        >
                          Kemaskini Status
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Akan Datang (8 - 30 Hari) */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-slate-700" />
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Komitmen Akan Datang — 8 hingga 30 Hari ({paymentReminders.upcoming.length})
                </h3>
              </div>
            </div>
            {paymentReminders.upcoming.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Tiada komitmen berjadual dalam 8 hingga 30 hari akan datang.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {paymentReminders.upcoming.map((r) => {
                  const daysLeft = getDaysUntilDue(r.dueDate, todayStr);
                  return (
                    <div
                      key={r.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-semibold text-sm text-slate-900">{r.paymentName}</div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {r.provider} · Akhir: {formatDateMY(r.dueDate)} ({daysLeft} hari lagi) ·{' '}
                          {resolvePayerLabel(r.paidByUserId)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                          {formatRM(getUnpaidPortion(r))}
                        </span>
                        <button
                          type="button"
                          onClick={() => openQuickStatus(r)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 min-h-[36px]"
                        >
                          Kemaskini
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL-MODAL PENGURUSAN                                              */}
      {/* =================================================================== */}

      {/* Modal Kategori Pembayaran */}
      <PaymentCategoryModal
        open={showCategoryModal}
        onClose={() => setShowCategoryModal(false)}
        family={activeFamily}
        profile={profile}
        categories={effectiveCategories}
      />

      {/* Modal Pratonton Bukti Pembayaran */}
      <PaymentProofPreviewModal
        record={previewProofRecord}
        onClose={() => setPreviewProofRecord(null)}
      />

      {/* Modal Sunting Rekod Pembayaran */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Sunting Rekod Pembayaran — {editingRecord.paymentId}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{editingRecord.paymentName}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100"
                aria-label="Tutup modal sunting"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto">
              <PaymentRecordForm
                family={activeFamily}
                profile={profile}
                categories={effectiveCategories}
                assets={assets}
                existingRecords={records}
                memberOptions={memberOptions}
                editingRecord={editingRecord}
                onCancel={() => setEditingRecord(null)}
                onSuccess={(msg) => {
                  setEditingRecord(null);
                  setNotice(msg);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal Kemaskini Status Pantas */}
      {statusTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleConfirmQuickStatus}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Kemaskini Status Pembayaran
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {statusTarget.paymentName} ({formatRM(statusTarget.amount)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStatusTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Status Baharu
                </label>
                <select
                  value={quickStatus}
                  onChange={(e) => setQuickStatus(e.target.value as PaymentStatus)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                >
                  {PAYMENT_STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              {(quickStatus === 'Sudah Bayar' || quickStatus === 'Separa Bayar') && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tarikh Pembayaran
                    </label>
                    <input
                      type="date"
                      required
                      value={quickPaymentDate}
                      onChange={(e) => setQuickPaymentDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white min-h-[42px]"
                    />
                  </div>
                  {quickStatus === 'Separa Bayar' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Jumlah Sudah Dibayar (RM)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={quickPaidAmount}
                        onChange={(e) => setQuickPaidAmount(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white min-h-[42px]"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Kaedah Pembayaran
                    </label>
                    <select
                      value={quickPaymentMethod}
                      onChange={(e) => setQuickPaymentMethod(e.target.value as PaymentMethodBill)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                    >
                      {BILL_PAYMENT_METHOD_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Dibayar Oleh (ID Pengguna)
                    </label>
                    <select
                      value={quickPaidBy}
                      onChange={(e) => setQuickPaidBy(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[42px]"
                    >
                      {selectableQuickPayers.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 min-h-[40px]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={updatingStatus}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[40px] disabled:opacity-60"
              >
                {updatingStatus ? 'Menyimpan...' : 'Simpan Status'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Pengesahan Padam (Soft Delete - Admin Sahaja) */}
      {deleteTarget && isAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Padam Rekod Pembayaran?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Anda pasti ingin memadam rekod{' '}
                  <span className="font-semibold text-slate-900">{deleteTarget.paymentName}</span> (
                  <span className="font-mono">{deleteTarget.paymentId}</span> ·{' '}
                  {formatRM(deleteTarget.amount)})? Rekod akan diarkibkan (soft delete) daripada senarai dan statistik aktif.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 min-h-[40px]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmSoftDelete}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold min-h-[40px] disabled:opacity-60"
              >
                {deleting ? 'Memadam...' : 'Ya, Padam Rekod'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
