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
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Link2,
  Plus,
  Receipt,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SortableTh, toggleSort, type SortState } from '../components/SortableTh';
import { useAuth } from '../contexts/AuthContext';
import { subscribeAssets } from '../services/assetService';
import {
  exportPurchasesWorkbook,
  formatImportSummaryMessage,
  importPurchasesFromFile,
} from '../services/excelDataService';
import {
  subscribeCategories,
  subscribeFamilyUsers,
  syncFamilyMemberUserIds,
} from '../services/firestoreService';
import {
  bulkLinkPurchasesToAsset,
  createPurchase,
  deletePurchase,
  deletePurchasesByCategory,
  deletePurchasesByReceipt,
  subscribePurchases,
  updatePurchase,
  type PurchaseInput,
} from '../services/transactionService';
import type { Asset, Category, Purchase, UserProfile } from '../types';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';
import {
  PAYMENT_METHOD_OPTIONS,
  suggestCategoryAndSubcategory,
  suggestSubcategoryForCategory,
} from '../utils/purchaseClassifier';

type PurchaseSortKey =
  | 'purchaseDate'
  | 'categorySubcategory'
  | 'itemName'
  | 'supplier'
  | 'quantity'
  | 'totalPrice'
  | 'paidByUserId';
type MonthlySortKey = 'monthIndex' | 'bilangan' | 'jumlah';
type YearlySortKey = 'tahun' | 'bilangan' | 'purataBulanan' | 'jumlah';

function normalizePaymentMethod(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  const lower = val.toLowerCase().replace(/\s+/g, ' ');
  if (
    lower === 'tunai' ||
    lower === 'cash' ||
    lower === 'wang tunai' ||
    lower === 'tunai (cash)' ||
    lower.includes('tunai')
  ) {
    return 'Tunai';
  }
  if (
    lower === 'pemindahan bank / fpx' ||
    lower === 'pemindahan bank' ||
    lower === 'fpx' ||
    lower === 'bank transfer' ||
    lower === 'online transfer' ||
    lower === 'online banking' ||
    lower === 'duitnow transfer' ||
    lower.includes('fpx') ||
    lower.includes('pemindahan bank')
  ) {
    return 'Pemindahan Bank / FPX';
  }
  if (
    lower === 'kad debit / kredit' ||
    lower === 'kad debit' ||
    lower === 'kad kredit' ||
    lower === 'credit card' ||
    lower === 'debit card' ||
    lower === 'card' ||
    lower.includes('kad debit') ||
    lower.includes('kad kredit')
  ) {
    return 'Kad Debit / Kredit';
  }
  if (
    lower === 'dompet digital (e-wallet)' ||
    lower === 'dompet digital' ||
    lower === 'e-wallet' ||
    lower === 'ewallet' ||
    lower === 'qrpay' ||
    lower === 'duitnow qr' ||
    lower === 'tng' ||
    lower.includes('e-wallet') ||
    lower.includes('ewallet') ||
    lower.includes('dompet digital')
  ) {
    return 'Dompet Digital (e-Wallet)';
  }
  if (lower === 'ansuran' || lower === 'installment' || lower.includes('ansuran')) {
    return 'Ansuran';
  }
  if (lower === 'lain-lain' || lower === 'lain' || lower === 'other' || lower === 'others') {
    return 'Lain-lain';
  }
  return val;
}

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

type ViewTab = 'SENARAI' | 'RINGKASAN';

export function PurchasesPage() {
  const { family, profile } = useAuth();
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [familyUsers, setFamilyUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ViewTab>('SENARAI');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('SEMUA');
  const [subcategoryFilter, setSubcategoryFilter] = useState('SEMUA');
  const [supplierFilter, setSupplierFilter] = useState('SEMUA');
  const [monthFilter, setMonthFilter] = useState(''); // YYYY-MM
  const [yearFilter, setYearFilter] = useState('SEMUA');
  const [paymentFilter, setPaymentFilter] = useState('SEMUA');
  const [receiptFilter, setReceiptFilter] = useState('SEMUA');
  const [deleteMode, setDeleteMode] = useState<'ITEM' | 'RECEIPT' | 'CATEGORY' | null>(null);
  const [targetPurchase, setTargetPurchase] = useState<Purchase | null>(null);
  const [targetReceiptNumber, setTargetReceiptNumber] = useState('');
  const [targetCategoryId, setTargetCategoryId] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const [bulkAssetId, setBulkAssetId] = useState('');
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkLinking, setBulkLinking] = useState(false);
  const [flashcardModal, setFlashcardModal] = useState<'MONTH' | 'YEAR' | 'ALL' | 'COUNT' | null>(null);

  const receiptItemCountMap = useMemo(() => {
    const map = new Map<string, number>();
    purchases.forEach((p) => {
      const rc = (p.receiptNumber || '').trim();
      if (rc) {
        map.set(rc, (map.get(rc) || 0) + 1);
      }
    });
    return map;
  }, [purchases]);

  const availableReceipts = useMemo(() => {
    return Array.from(receiptItemCountMap.keys()).sort((a, b) => a.localeCompare(b, 'ms'));
  }, [receiptItemCountMap]);

  const multiItemReceipts = useMemo(
    () => availableReceipts.filter((rc) => (receiptItemCountMap.get(rc) || 0) > 1),
    [availableReceipts, receiptItemCountMap]
  );
  const [purchaseSort, setPurchaseSort] = useState<SortState<PurchaseSortKey>>({
    key: 'purchaseDate',
    dir: 'desc',
  });
  const [monthlySort, setMonthlySort] = useState<SortState<MonthlySortKey>>({
    key: 'monthIndex',
    dir: 'asc',
  });
  const [yearlySort, setYearlySort] = useState<SortState<YearlySortKey>>({
    key: 'tahun',
    dir: 'desc',
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<Purchase | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Form states
  const [itemName, setItemName] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(toISODate(new Date()));
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('0');
  const [totalPrice, setTotalPrice] = useState('0');
  const [autoCalcTotal, setAutoCalcTotal] = useState(true);
  const [categoryId, setCategoryId] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [customSubcategoryMode, setCustomSubcategoryMode] = useState(false);
  const [manualCategoryPicked, setManualCategoryPicked] = useState(false);
  const [manualSubcategoryPicked, setManualSubcategoryPicked] = useState(false);
  const [autoClassifiedHint, setAutoClassifiedHint] = useState('');
  const [assetId, setAssetId] = useState('');
  const [supplier, setSupplier] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Pemindahan Bank / FPX');
  const [paidByUserId, setPaidByUserId] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [existingReceiptUrl, setExistingReceiptUrl] = useState('');
  const [notes, setNotes] = useState('');

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsubPurchases = subscribePurchases(family.id, profile.uid, (items) => {
      setPurchases(items);
      setLoading(false);
    });
    const unsubAssets = subscribeAssets(family.id, profile.uid, setAssets);
    const unsubCats = subscribeCategories(family.id, profile.uid, setCategories);
    let unsubUsers: (() => void) | undefined;
    if (isAdmin) {
      unsubUsers = subscribeFamilyUsers(family.id, profile.uid, (users) => {
        setFamilyUsers(users);
        syncFamilyMemberUserIds(family, users);
      });
    }
    return () => {
      unsubPurchases();
      unsubAssets();
      unsubCats();
      if (unsubUsers) unsubUsers();
    };
  }, [family, profile, isAdmin]);

  const activeCategories = useMemo(
    () =>
      categories
        .filter((c) => !c.isArchived)
        .sort((a, b) => a.name.localeCompare(b.name, 'ms', { sensitivity: 'base' })),
    [categories]
  );

  const linkableAssets = useMemo(
    () =>
      assets
        .filter((a) => a.status !== 'Diarkibkan')
        .sort((a, b) => {
          const cmp = a.name.localeCompare(b.name, 'ms', { sensitivity: 'base' });
          return cmp !== 0
            ? cmp
            : a.assetCode.localeCompare(b.assetCode, 'ms', { sensitivity: 'base' });
        }),
    [assets]
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => {
      map.set(c.id, c.name);
      map.set(c.name, c.name);
      map.set(c.code, c.name);
    });
    return map;
  }, [categories]);

  const getCategoryName = (p: Purchase) => {
    if (!p.categoryId) return 'Tanpa kategori';
    if (categoryMap.has(p.categoryId)) return categoryMap.get(p.categoryId)!;
    if (p.assetId) {
      const asset = assetMap.get(p.assetId);
      if (asset?.categoryId && categoryMap.has(asset.categoryId)) {
        return categoryMap.get(asset.categoryId)!;
      }
    }
    return p.categoryId;
  };

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const payerUserOptions = useMemo(() => {
    const map = new Map<string, string>();
    if (familyUsers.length > 0) {
      familyUsers
        .filter((u) => u.status === 'AKTIF' || u.userId === paidByUserId)
        .forEach((u) => {
          const uidClean = (u.userId || '').trim();
          if (!uidClean) return;
          const label = u.displayName ? `${uidClean} — ${u.displayName}` : uidClean;
          map.set(uidClean, label);
        });
    } else {
      (family?.memberUserIds || []).forEach((id) => {
        const uidClean = (id || '').trim();
        if (uidClean) map.set(uidClean, uidClean);
      });
    }
    if (profile?.userId && !map.has(profile.userId)) {
      map.set(
        profile.userId,
        profile.displayName ? `${profile.userId} — ${profile.displayName}` : profile.userId
      );
    }
    if (paidByUserId && paidByUserId.trim() && !map.has(paidByUserId.trim())) {
      map.set(paidByUserId.trim(), paidByUserId.trim());
    }
    return Array.from(map.entries())
      .map(([userId, label]) => ({ userId, label }))
      .sort((a, b) => a.userId.localeCompare(b.userId, 'ms'));
  }, [familyUsers, family?.memberUserIds, profile?.userId, profile?.displayName, paidByUserId]);

  const selectedFormCategory = useMemo(
    () => categories.find((c) => c.id === categoryId),
    [categories, categoryId]
  );

  const selectedCategorySubcategories = useMemo(() => {
    const dedup = new Map<string, string>();
    const addSub = (val?: string) => {
      const trimmed = (val || '').trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!dedup.has(key)) dedup.set(key, trimmed);
    };
    (selectedFormCategory?.subcategories || []).forEach(addSub);
    addSub(subcategory);
    return Array.from(dedup.values()).sort((a, b) =>
      a.localeCompare(b, 'ms', { sensitivity: 'base' })
    );
  }, [selectedFormCategory, subcategory]);

  const availableYears = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear())]);
    purchases.forEach((p) => {
      if (p.purchaseDate && p.purchaseDate.length >= 4) {
        years.add(p.purchaseDate.slice(0, 4));
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [purchases]);

  const categoryResolverMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => {
      map.set(c.id, c.id);
      map.set(c.id.toLowerCase(), c.id);
      if (c.code) {
        map.set(c.code, c.id);
        map.set(c.code.toLowerCase(), c.id);
      }
      if (c.name) {
        map.set(c.name, c.id);
        map.set(c.name.toLowerCase(), c.id);
      }
    });
    return map;
  }, [categories]);

  const resolvePurchaseCategoryId = (p: Purchase): string => {
    const raw = (p.categoryId || (p.assetId ? assetMap.get(p.assetId)?.categoryId : '') || '').trim();
    if (!raw) return '';
    return categoryResolverMap.get(raw) || categoryResolverMap.get(raw.toLowerCase()) || raw;
  };

  const availableCategoriesSorted = useMemo(() => {
    return [...categories].sort((a, b) => a.name.localeCompare(b.name, 'ms', { sensitivity: 'base' }));
  }, [categories]);

  const availableSubcategories = useMemo(() => {
    const dedup = new Map<string, string>();
    const addSub = (val?: string) => {
      const trimmed = (val || '').trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!dedup.has(key)) dedup.set(key, trimmed);
    };

    if (categoryFilter === 'SEMUA') {
      categories.forEach((c) => (c.subcategories || []).forEach(addSub));
      purchases.forEach((p) => addSub(p.subcategory));
    } else {
      const selectedCat = categories.find((c) => c.id === categoryFilter);
      (selectedCat?.subcategories || []).forEach(addSub);
      purchases.forEach((p) => {
        if (resolvePurchaseCategoryId(p) === categoryFilter) {
          addSub(p.subcategory);
        }
      });
    }

    return Array.from(dedup.values()).sort((a, b) =>
      a.localeCompare(b, 'ms', { sensitivity: 'base' })
    );
  }, [categories, purchases, categoryFilter, categoryResolverMap, assetMap]);

  const hasEmptySubcategory = useMemo(() => {
    return purchases.some((p) => {
      if (categoryFilter !== 'SEMUA' && resolvePurchaseCategoryId(p) !== categoryFilter) {
        return false;
      }
      return !(p.subcategory || '').trim();
    });
  }, [purchases, categoryFilter, categoryResolverMap, assetMap]);

  useEffect(() => {
    if (subcategoryFilter === 'SEMUA' || subcategoryFilter === 'TIADA_SUBKATEGORI') return;
    const stillExists = availableSubcategories.some(
      (s) => s.toLowerCase() === subcategoryFilter.toLowerCase()
    );
    if (!stillExists) {
      setSubcategoryFilter('SEMUA');
    }
  }, [categoryFilter, availableSubcategories, subcategoryFilter]);

  const availableSuppliers = useMemo(() => {
    const dedup = new Map<string, string>();
    purchases.forEach((p) => {
      const trimmed = (p.supplier || '').trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!dedup.has(key)) dedup.set(key, trimmed);
    });
    return Array.from(dedup.values()).sort((a, b) =>
      a.localeCompare(b, 'ms', { sensitivity: 'base' })
    );
  }, [purchases]);

  const hasEmptySupplier = useMemo(
    () => purchases.some((p) => !(p.supplier || '').trim()),
    [purchases]
  );

  const availablePaymentMethods = useMemo(() => {
    const dedup = new Map<string, string>();
    const addMethod = (val?: string) => {
      const normalized = normalizePaymentMethod(val);
      if (!normalized) return;
      const key = normalized.toLowerCase();
      if (!dedup.has(key)) dedup.set(key, normalized);
    };
    PAYMENT_METHOD_OPTIONS.forEach(addMethod);
    purchases.forEach((p) => addMethod(p.paymentMethod));
    return Array.from(dedup.values()).sort((a, b) =>
      a.localeCompare(b, 'ms', { sensitivity: 'base' })
    );
  }, [purchases]);

  const hasEmptyPaymentMethod = useMemo(
    () => purchases.some((p) => !(p.paymentMethod || '').trim()),
    [purchases]
  );

  const categoriesWithRecords = useMemo(() => {
    const catIdsWithPurchases = new Set<string>();
    purchases.forEach((p) => {
      const resolvedId = resolvePurchaseCategoryId(p);
      if (resolvedId) {
        catIdsWithPurchases.add(resolvedId);
      }
    });
    return categories.filter((c) => catIdsWithPurchases.has(c.id));
  }, [categories, purchases, assetMap, categoryResolverMap]);

  // Real KPI summary
  const summary = useMemo(() => {
    const now = new Date();
    const curMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const curYearPrefix = String(now.getFullYear());

    const monthTotal = purchases
      .filter((p) => (p.purchaseDate || '').startsWith(curMonthPrefix))
      .reduce((sum, p) => sum + (p.totalPrice || 0), 0);

    const yearTotal = purchases
      .filter((p) => (p.purchaseDate || '').startsWith(curYearPrefix))
      .reduce((sum, p) => sum + (p.totalPrice || 0), 0);

    const allTimeTotal = purchases.reduce((sum, p) => sum + (p.totalPrice || 0), 0);

    return {
      monthTotal,
      yearTotal,
      allTimeTotal,
      count: purchases.length,
    };
  }, [purchases]);

  // Filtered purchases
  const filteredPurchases = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return purchases.filter((p) => {
      if (monthFilter && !(p.purchaseDate || '').startsWith(monthFilter)) return false;
      if (!monthFilter && yearFilter !== 'SEMUA' && !(p.purchaseDate || '').startsWith(yearFilter)) {
        return false;
      }
      if (categoryFilter !== 'SEMUA') {
        const resolvedCatId = resolvePurchaseCategoryId(p);
        if (resolvedCatId !== categoryFilter) return false;
      }
      if (subcategoryFilter === 'TIADA_SUBKATEGORI') {
        if ((p.subcategory || '').trim()) return false;
      } else if (subcategoryFilter !== 'SEMUA') {
        if ((p.subcategory || '').trim().toLowerCase() !== subcategoryFilter.toLowerCase()) {
          return false;
        }
      }
      if (supplierFilter === 'TIADA_PEMBEKAL') {
        if ((p.supplier || '').trim()) return false;
      } else if (supplierFilter !== 'SEMUA') {
        if ((p.supplier || '').trim().toLowerCase() !== supplierFilter.toLowerCase()) {
          return false;
        }
      }
      if (paymentFilter === 'TIDAK_DINYATAKAN') {
        if ((p.paymentMethod || '').trim()) return false;
      } else if (paymentFilter !== 'SEMUA') {
        const normalizedRecordPm = normalizePaymentMethod(p.paymentMethod);
        const normalizedFilterPm = normalizePaymentMethod(paymentFilter);
        if (normalizedRecordPm.toLowerCase() !== normalizedFilterPm.toLowerCase()) return false;
      }
      if (receiptFilter === 'ADA_RESIT') {
        if (!(p.receiptNumber && p.receiptNumber.trim()) && !p.receiptUrl) return false;
      } else if (receiptFilter === 'ADA_FAIL') {
        if (!p.receiptUrl) return false;
      } else if (receiptFilter === 'TIADA_RESIT') {
        if ((p.receiptNumber && p.receiptNumber.trim()) || p.receiptUrl) return false;
      } else if (receiptFilter !== 'SEMUA') {
        if ((p.receiptNumber || '').trim() !== receiptFilter) return false;
      }
      if (!q) return true;
      const catName = getCategoryName(p);
      const linkedAssetName = p.assetId ? assetMap.get(p.assetId)?.name || '' : '';
      return (
        p.itemName.toLowerCase().includes(q) ||
        p.purchaseCode.toLowerCase().includes(q) ||
        (p.supplier || '').toLowerCase().includes(q) ||
        (p.receiptNumber || '').toLowerCase().includes(q) ||
        (p.subcategory || '').toLowerCase().includes(q) ||
        (p.paidByUserId || '').toLowerCase().includes(q) ||
        (p.paymentMethod || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q) ||
        catName.toLowerCase().includes(q) ||
        linkedAssetName.toLowerCase().includes(q)
      );
    });
  }, [
    purchases,
    monthFilter,
    yearFilter,
    categoryFilter,
    subcategoryFilter,
    supplierFilter,
    paymentFilter,
    receiptFilter,
    searchTerm,
    assetMap,
    categoryMap,
    categoryResolverMap,
  ]);

  const sortedPurchases = useMemo(() => {
    const dir = purchaseSort.dir === 'asc' ? 1 : -1;
    return [...filteredPurchases].sort((a, b) => {
      switch (purchaseSort.key) {
        case 'categorySubcategory': {
          const catCmp = getCategoryName(a).localeCompare(getCategoryName(b), 'ms');
          if (catCmp !== 0) return catCmp * dir;
          const subCmp = (a.subcategory || '').localeCompare(b.subcategory || '', 'ms');
          if (subCmp !== 0) return subCmp * dir;
          const itemCmp = a.itemName.localeCompare(b.itemName, 'ms');
          if (itemCmp !== 0) return itemCmp * dir;
          return (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
        }
        case 'itemName':
          return a.itemName.localeCompare(b.itemName, 'ms') * dir;
        case 'supplier':
          return (a.supplier || '').localeCompare(b.supplier || '', 'ms') * dir;
        case 'quantity':
          return ((a.quantity || 0) - (b.quantity || 0)) * dir;
        case 'totalPrice':
          return ((a.totalPrice || 0) - (b.totalPrice || 0)) * dir;
        case 'paidByUserId':
          return (a.paidByUserId || '').localeCompare(b.paidByUserId || '', 'ms') * dir;
        case 'purchaseDate':
        default: {
          const cmp = (a.purchaseDate || '').localeCompare(b.purchaseDate || '');
          if (cmp !== 0) return cmp * dir;
          return a.purchaseCode.localeCompare(b.purchaseCode, 'ms') * dir;
        }
      }
    });
  }, [filteredPurchases, purchaseSort, categoryMap, assetMap]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    monthFilter,
    yearFilter,
    categoryFilter,
    subcategoryFilter,
    supplierFilter,
    paymentFilter,
    receiptFilter,
    pageSize,
    purchaseSort,
  ]);

  const totalPages = Math.max(1, Math.ceil(sortedPurchases.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPurchases = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedPurchases.slice(start, start + pageSize);
  }, [sortedPurchases, safePage, pageSize]);

  const filteredTotalAmount = useMemo(
    () => filteredPurchases.reduce((sum, p) => sum + (p.totalPrice || 0), 0),
    [filteredPurchases]
  );

  const isSpecificReceiptSelected = !['SEMUA', 'ADA_RESIT', 'ADA_FAIL', 'TIADA_RESIT'].includes(receiptFilter);
  const editableFilteredPurchases = useMemo(
    () => filteredPurchases.filter((p) => isAdmin || p.createdBy === profile?.uid),
    [filteredPurchases, isAdmin, profile?.uid]
  );

  useEffect(() => {
    if (isSpecificReceiptSelected) {
      setBulkSelectedIds(editableFilteredPurchases.map((p) => p.id));
    } else {
      setBulkSelectedIds([]);
      setBulkAssetId('');
    }
  }, [receiptFilter, isSpecificReceiptSelected, editableFilteredPurchases]);

  // Monthly & Annual Report Calculations
  const reportYear = yearFilter === 'SEMUA' ? String(new Date().getFullYear()) : yearFilter;

  const monthlyBreakdown = useMemo(() => {
    const months = MONTH_NAMES_MY.map((name, idx) => {
      const mKey = `${reportYear}-${String(idx + 1).padStart(2, '0')}`;
      const list = purchases.filter((p) => (p.purchaseDate || '').startsWith(mKey));
      const total = list.reduce((sum, p) => sum + (p.totalPrice || 0), 0);
      return {
        monthIndex: idx,
        monthKey: mKey,
        bulan: name,
        short: MONTH_SHORT_MY[idx],
        bilangan: list.length,
        jumlah: total,
      };
    });
    return months;
  }, [purchases, reportYear]);

  const sortedMonthlyBreakdown = useMemo(() => {
    const dir = monthlySort.dir === 'asc' ? 1 : -1;
    return [...monthlyBreakdown].sort((a, b) => {
      switch (monthlySort.key) {
        case 'bilangan':
          return (a.bilangan - b.bilangan) * dir;
        case 'jumlah':
          return (a.jumlah - b.jumlah) * dir;
        case 'monthIndex':
        default:
          return (a.monthIndex - b.monthIndex) * dir;
      }
    });
  }, [monthlyBreakdown, monthlySort]);

  const yearlyBreakdown = useMemo(() => {
    const dir = yearlySort.dir === 'asc' ? 1 : -1;
    return availableYears
      .map((yr) => {
        const list = purchases.filter((p) => (p.purchaseDate || '').startsWith(yr));
        const total = list.reduce((sum, p) => sum + (p.totalPrice || 0), 0);
        return {
          tahun: yr,
          bilangan: list.length,
          jumlah: total,
          purataBulanan: total / 12,
        };
      })
      .sort((a, b) => {
        switch (yearlySort.key) {
          case 'bilangan':
            return (a.bilangan - b.bilangan) * dir;
          case 'purataBulanan':
            return (a.purataBulanan - b.purataBulanan) * dir;
          case 'jumlah':
            return (a.jumlah - b.jumlah) * dir;
          case 'tahun':
          default:
            return a.tahun.localeCompare(b.tahun) * dir;
        }
      });
  }, [purchases, availableYears, yearlySort]);

  const openCreateModal = () => {
    setEditingRecord(null);
    setItemName('');
    setPurchaseDate(toISODate(new Date()));
    setQuantity('1');
    setUnitPrice('0');
    setTotalPrice('0');
    setAutoCalcTotal(true);
    setCategoryId('');
    setSubcategory('');
    setCustomSubcategoryMode(false);
    setManualCategoryPicked(false);
    setManualSubcategoryPicked(false);
    setAutoClassifiedHint('');
    setAssetId('');
    setSupplier('');
    setPaymentMethod('Pemindahan Bank / FPX');
    setPaidByUserId(profile?.userId || '');
    setWarrantyMonths('');
    setReceiptNumber('');
    setExistingReceiptUrl('');
    setNotes('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (record: Purchase) => {
    setEditingRecord(record);
    setItemName(record.itemName);
    setPurchaseDate(record.purchaseDate || toISODate(new Date()));
    setQuantity(String(record.quantity ?? 1));
    setUnitPrice(String(record.unitPrice ?? 0));
    setTotalPrice(String(record.totalPrice ?? 0));
    setAutoCalcTotal(false);

    const suggestion = suggestCategoryAndSubcategory(record.itemName, categories, record.categoryId);
    const resolvedCatId = record.categoryId || suggestion.categoryId;
    const resolvedSub =
      record.subcategory ||
      (record.categoryId
        ? suggestSubcategoryForCategory(
            record.itemName,
            categories.find((c) => c.id === record.categoryId)
          )
        : suggestion.subcategory);

    setCategoryId(resolvedCatId);
    setSubcategory(resolvedSub);
    const resolvedCatObj = categories.find((c) => c.id === resolvedCatId);
    setCustomSubcategoryMode(
      Boolean(resolvedSub && resolvedCatObj && !(resolvedCatObj.subcategories || []).includes(resolvedSub))
    );
    setManualCategoryPicked(Boolean(record.categoryId));
    setManualSubcategoryPicked(Boolean(record.subcategory));
    setAutoClassifiedHint(
      !record.categoryId || !record.subcategory
        ? `Dicadangkan automatik: ${suggestion.categoryName}${resolvedSub ? ` › ${resolvedSub}` : ''}`
        : ''
    );
    setAssetId(record.assetId || '');
    setSupplier(record.supplier || '');
    setPaymentMethod(normalizePaymentMethod(record.paymentMethod) || 'Pemindahan Bank / FPX');
    setPaidByUserId(record.paidByUserId || profile?.userId || '');
    setWarrantyMonths(
      record.warrantyMonths !== undefined && record.warrantyMonths !== null
        ? String(record.warrantyMonths)
        : ''
    );
    setReceiptNumber(record.receiptNumber || '');
    setExistingReceiptUrl(record.receiptUrl || '');
    setNotes(record.notes || '');
    setFormError('');
    setModalOpen(true);
  };

  const handleItemNameChange = (nextName: string) => {
    setItemName(nextName);
    if (!editingRecord && (!manualCategoryPicked || !manualSubcategoryPicked)) {
      const suggestion = suggestCategoryAndSubcategory(
        nextName,
        categories,
        manualCategoryPicked ? categoryId : undefined
      );
      if (suggestion.matched) {
        if (!manualCategoryPicked) {
          setCategoryId(suggestion.categoryId);
          setSubcategory(suggestion.subcategory);
          setAutoClassifiedHint(
            `Auto-susun: ${suggestion.categoryName} › ${suggestion.subcategory}`
          );
        } else if (!manualSubcategoryPicked) {
          const currentCat = categories.find((c) => c.id === categoryId);
          const nextSub = suggestSubcategoryForCategory(nextName, currentCat);
          setSubcategory(nextSub);
          setAutoClassifiedHint(
            `Auto-subkategori: ${currentCat?.name || ''} › ${nextSub}`
          );
        }
      } else if (!manualCategoryPicked) {
        setAutoClassifiedHint('');
      }
    }
  };

  const handleCategoryChange = (nextCatId: string) => {
    setCategoryId(nextCatId);
    setManualCategoryPicked(true);
    const nextCat = categories.find((c) => c.id === nextCatId);
    if (!nextCat) {
      setSubcategory('');
      return;
    }
    const nextSub = suggestSubcategoryForCategory(itemName, nextCat);
    setSubcategory(nextSub);
    setManualSubcategoryPicked(false);
    if (itemName.trim().length >= 2) {
      setAutoClassifiedHint(`Auto-subkategori: ${nextCat.name} › ${nextSub}`);
    }
  };

  const handleAutoClassifyClick = () => {
    if (!itemName.trim()) return;
    const suggestion = suggestCategoryAndSubcategory(itemName, categories);
    setCategoryId(suggestion.categoryId);
    setSubcategory(suggestion.subcategory);
    setManualCategoryPicked(false);
    setManualSubcategoryPicked(false);
    setAutoClassifiedHint(
      `Disusun automatik: ${suggestion.categoryName} › ${suggestion.subcategory}`
    );
  };

  const handleQtyOrPriceChange = (nextQtyStr: string, nextUnitStr: string) => {
    setQuantity(nextQtyStr);
    setUnitPrice(nextUnitStr);
    if (autoCalcTotal) {
      const q = Math.max(0, Number(nextQtyStr) || 0);
      const u = Math.max(0, Number(nextUnitStr) || 0);
      setTotalPrice((q * u).toFixed(2));
    }
  };

  const handleAssetSelection = (selectedId: string) => {
    setAssetId(selectedId);
    if (selectedId && !categoryId) {
      const found = assetMap.get(selectedId);
      if (found?.categoryId) {
        setCategoryId(found.categoryId);
        if (found.subcategory) {
          setSubcategory(found.subcategory);
        }
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!family || !profile) return;

    const trimmedName = itemName.trim();
    if (trimmedName.length < 2) {
      setFormError('Nama item pembelian mestilah sekurang-kurangnya 2 aksara.');
      return;
    }
    if (!purchaseDate || purchaseDate.length < 8) {
      setFormError('Sila pilih tarikh pembelian yang sah.');
      return;
    }
    const trimmedQty = quantity.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmedQty)) {
      setFormError('Kuantiti mestilah nombor sah sehingga 2 tempat perpuluhan (contoh: 1, 0.5, 2.25).');
      return;
    }
    const qtyNum = Math.round(Number(trimmedQty) * 100) / 100;
    const unitNum = Number(unitPrice);
    const totalNum = Number(totalPrice);
    if (Number.isNaN(qtyNum) || qtyNum <= 0) {
      setFormError('Kuantiti mestilah lebih daripada 0.');
      return;
    }
    if (Number.isNaN(unitNum) || unitNum < 0 || Number.isNaN(totalNum) || totalNum < 0) {
      setFormError('Harga seunit dan jumlah harga tidak boleh negatif.');
      return;
    }

    const autoSuggestion = suggestCategoryAndSubcategory(trimmedName, categories, categoryId || undefined);
    const resolvedCategoryId = categoryId || autoSuggestion.categoryId || undefined;
    const resolvedCategoryObj = categories.find((c) => c.id === resolvedCategoryId);
    const resolvedSubcategory =
      subcategory.trim() ||
      (resolvedCategoryObj ? suggestSubcategoryForCategory(trimmedName, resolvedCategoryObj) : undefined);

    const input: PurchaseInput = {
      itemName: trimmedName,
      purchaseDate,
      quantity: qtyNum,
      unitPrice: unitNum,
      totalPrice: totalNum,
      assetId: assetId || undefined,
      categoryId: resolvedCategoryId,
      subcategory: resolvedSubcategory,
      supplier: supplier.trim() || undefined,
      paymentMethod: paymentMethod || undefined,
      paidByUserId: paidByUserId.trim() || profile.userId,
      warrantyMonths: warrantyMonths !== '' ? Number(warrantyMonths) : '',
      receiptNumber: receiptNumber.trim() || undefined,
      receiptUrl: existingReceiptUrl || undefined,
      notes: notes.trim() || undefined,
    };

    setSubmitting(true);
    setFormError('');
    try {
      if (editingRecord) {
        const res = await updatePurchase(editingRecord, family, profile, input, null);
        setFeedback({
          type: res.uploadWarning ? 'warning' : 'success',
          message:
            res.uploadWarning ||
            `Rekod pembelian ${editingRecord.purchaseCode} berjaya dikemas kini.`,
        });
      } else {
        const res = await createPurchase(family, profile, input, null);
        setFeedback({
          type: res.uploadWarning ? 'warning' : 'success',
          message:
            res.uploadWarning ||
            `Pembelian "${trimmedName}" (${res.purchaseCode}) berjaya direkodkan.`,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Ralat semasa menyimpan rekod pembelian.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!targetPurchase || !family || !profile || !isAdmin) return;
    setDeleteSubmitting(true);
    setDeleteError('');
    try {
      await deletePurchase(targetPurchase.id, family, profile);
      setFeedback({ type: 'success', message: `Rekod pembelian "${targetPurchase.itemName}" berjaya dipadamkan.` });
      setDeleteMode(null);
      setTargetPurchase(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal memadam rekod.');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleDeleteByReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetReceiptNumber || !deletePassword || !family || !profile || !isAdmin) return;
    setDeleteSubmitting(true);
    setDeleteError('');
    try {
      const count = await deletePurchasesByReceipt(targetReceiptNumber, deletePassword, family, profile);
      setFeedback({ type: 'success', message: `${count} rekod pembelian di bawah No. Resit "${targetReceiptNumber}" berjaya dipadamkan.` });
      setDeleteMode(null);
      setTargetReceiptNumber('');
      setDeletePassword('');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal memadam. Sila semak kata laluan.');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleDeleteByCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetCategoryId || !deletePassword || !family || !profile || !isAdmin) return;
    setDeleteSubmitting(true);
    setDeleteError('');
    try {
      const count = await deletePurchasesByCategory(targetCategoryId, deletePassword, family, profile);
      const catName = categories.find((c) => c.id === targetCategoryId)?.name || 'Kategori';
      setFeedback({ type: 'success', message: `${count} rekod pembelian di bawah kategori "${catName}" berjaya dipadamkan.` });
      setDeleteMode(null);
      setTargetCategoryId('');
      setDeletePassword('');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal memadam. Sila semak kata laluan.');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleExportPurchases = () => {
    if (!family || !isAdmin) return;
    const hasCustomFilter = Boolean(
      searchTerm.trim() ||
        monthFilter ||
        categoryFilter !== 'SEMUA' ||
        paymentFilter !== 'SEMUA' ||
        receiptFilter !== 'SEMUA' ||
        yearFilter !== String(new Date().getFullYear())
    );
    const listToExport = hasCustomFilter ? filteredPurchases : purchases;
    exportPurchasesWorkbook(listToExport, categories, assets, family.name);
    setFeedback({
      type: 'success',
      message: `${listToExport.length} rekod pembelian telah dimuat turun dalam fail Excel (.xlsx).`,
    });
  };

  const handleImportPurchasesFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !family || !profile || !isAdmin) return;

    setImportingExcel(true);
    setFeedback(null);
    try {
      const summaryRes = await importPurchasesFromFile(
        file,
        family,
        profile,
        purchases,
        categories,
        assets
      );
      setFeedback({
        type: summaryRes.skipped > 0 ? 'warning' : 'success',
        message: formatImportSummaryMessage('Rekod Pembelian', summaryRes),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memuat naik fail Excel pembelian.',
      });
    } finally {
      setImportingExcel(false);
    }
  };

  const handleBulkLinkToAsset = async () => {
    if (!family || !profile) return;
    if (bulkSelectedIds.length === 0) {
      setFeedback({ type: 'error', message: 'Sila pilih sekurang-kurangnya satu item dalam resit ini.' });
      return;
    }
    if (!bulkAssetId) {
      setFeedback({ type: 'error', message: 'Sila pilih aset untuk dipautkan atau pilih Nyahpaut Aset.' });
      return;
    }

    const targetAssetId = bulkAssetId === '__UNLINK__' ? '' : bulkAssetId;
    const targetAssetName = targetAssetId ? assetMap.get(targetAssetId)?.name || '' : '';

    setBulkLinking(true);
    setFeedback(null);
    try {
      const updatedCount = await bulkLinkPurchasesToAsset(
        bulkSelectedIds,
        targetAssetId,
        family,
        profile,
        targetAssetName,
        isSpecificReceiptSelected ? receiptFilter : undefined
      );
      setFeedback({
        type: 'success',
        message: targetAssetId
          ? `${updatedCount} item pembelian di bawah resit "${receiptFilter}" berjaya dipautkan kepada aset "${targetAssetName}".`
          : `${updatedCount} item pembelian di bawah resit "${receiptFilter}" telah dinyahpaut daripada aset.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memautkan item secara pukal.',
      });
    } finally {
      setBulkLinking(false);
    }
  };

  if (!family || !profile) return null;

  const nowDate = new Date();
  const curMonthPrefix = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
  const curYearPrefix = String(nowDate.getFullYear());
  const monthPurchasesList = purchases.filter((p) => (p.purchaseDate || '').startsWith(curMonthPrefix));
  const yearPurchasesList = purchases.filter((p) => (p.purchaseDate || '').startsWith(curYearPrefix));

  const startIndex = filteredPurchases.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, filteredPurchases.length);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">Pengurusan Pembelian</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Rekod transaksi pembelian keluarga dalam RM, muat naik resit dan pantau perbelanjaan bulanan serta tahunan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportPurchases}
                disabled={loading}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap min-h-[44px]"
              >
                <Download className="w-4 h-4 text-emerald-700" />
                <span>Muat Turun</span>
              </button>
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportPurchasesFile}
                className="hidden"
                aria-label="Muat naik fail Excel pembelian"
              />
              <button
                type="button"
                onClick={() => excelInputRef.current?.click()}
                disabled={importingExcel}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap min-h-[44px]"
              >
                <Upload className={`w-4 h-4 text-indigo-700 ${importingExcel ? 'animate-pulse' : ''}`} />
                <span>{importingExcel ? 'Memuat naik...' : 'Muat Naik'}</span>
              </button>
            </>
          )}
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => {
                  setDeleteMode('RECEIPT');
                  setDeletePassword('');
                  setTargetReceiptNumber('');
                  setDeleteError('');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold whitespace-nowrap min-h-[44px]"
              >
                <Trash2 className="w-4 h-4" />
                <span>Padam Mengikut Resit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeleteMode('CATEGORY');
                  setDeletePassword('');
                  setTargetCategoryId('');
                  setDeleteError('');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold whitespace-nowrap min-h-[44px]"
              >
                <Trash2 className="w-4 h-4" />
                <span>Padam Mengikut Kategori</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Rekod Pembelian Baharu</span>
          </button>
        </div>
      </div>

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

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setFlashcardModal('MONTH')}
          className="text-left bg-gradient-to-br from-indigo-600 to-blue-700 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-indigo-100">Perbelanjaan Bulan Semasa</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.monthTotal)}
          </div>
          <div className="text-[11px] text-indigo-100/90 mt-2">
            {monthPurchasesList.length} transaksi · Perincian →
          </div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('YEAR')}
          className="text-left bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-emerald-100">Perbelanjaan Tahun {new Date().getFullYear()}</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.yearTotal)}
          </div>
          <div className="text-[11px] text-emerald-100/90 mt-2">
            {yearPurchasesList.length} transaksi · Perincian →
          </div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('ALL')}
          className="text-left bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-purple-100">Jumlah Keseluruhan</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.allTimeTotal)}
          </div>
          <div className="text-[11px] text-purple-100/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('COUNT')}
          className="text-left bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-amber-100">Bilangan Transaksi</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {summary.count}
          </div>
          <div className="text-[11px] text-amber-100/90 mt-2">Klik untuk perincian →</div>
        </button>
      </div>

      {/* View Switcher Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('SENARAI')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors min-h-[44px] ${
            activeTab === 'SENARAI'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Senarai Transaksi ({purchases.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('RINGKASAN')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors min-h-[44px] ${
            activeTab === 'RINGKASAN'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Laporan Bulanan &amp; Tahunan
        </button>
      </div>

      {activeTab === 'SENARAI' ? (
        <>
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
              <div className="sm:col-span-2 lg:col-span-6 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama item, kod BLI, pembekal, no. resit..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                />
              </div>

              <div className="lg:col-span-3">
                <select
                  aria-label="Tapis tahun pembelian"
                  value={yearFilter}
                  onChange={(e) => {
                    setYearFilter(e.target.value);
                    setMonthFilter('');
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                >
                  <option value="SEMUA">Semua Tahun</option>
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      Tahun {yr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-3">
                <input
                  type="month"
                  aria-label="Tapis bulan pembelian"
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                />
              </div>

              <div className="lg:col-span-4">
                <select
                  aria-label="Tapis kategori pembelian"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                >
                  <option value="SEMUA">Semua Kategori</option>
                  {availableCategoriesSorted.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-4">
                <select
                  aria-label="Tapis subkategori pembelian"
                  value={subcategoryFilter}
                  onChange={(e) => setSubcategoryFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                >
                  <option value="SEMUA">Semua Subkategori</option>
                  {availableSubcategories.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                  {hasEmptySubcategory && (
                    <option value="TIADA_SUBKATEGORI">Tiada Subkategori</option>
                  )}
                </select>
              </div>

              <div className="lg:col-span-4">
                <select
                  aria-label="Tapis pembekal atau kedai"
                  value={supplierFilter}
                  onChange={(e) => setSupplierFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                >
                  <option value="SEMUA">Semua Pembekal / Kedai</option>
                  {availableSuppliers.map((sup) => (
                    <option key={sup} value={sup}>
                      {sup}
                    </option>
                  ))}
                  {hasEmptySupplier && (
                    <option value="TIADA_PEMBEKAL">Tiada Pembekal</option>
                  )}
                </select>
              </div>

              <div className="lg:col-span-6">
                <select
                  aria-label="Tapis kaedah bayaran"
                  value={paymentFilter}
                  onChange={(e) => setPaymentFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                >
                  <option value="SEMUA">Semua Kaedah Bayaran</option>
                  {availablePaymentMethods.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                  {hasEmptyPaymentMethod && (
                    <option value="TIDAK_DINYATAKAN">Tidak Dinyatakan</option>
                  )}
                </select>
              </div>

              <div className="lg:col-span-6">
                <select
                  aria-label="Tapis mengikut resit"
                  value={receiptFilter}
                  onChange={(e) => setReceiptFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                >
                  <option value="SEMUA">Semua Resit</option>
                  <option value="ADA_RESIT">Ada No. atau Fail Resit</option>
                  <option value="ADA_FAIL">Ada Fail Resit Dilampirkan</option>
                  <option value="TIADA_RESIT">Tiada Resit</option>
                  {availableReceipts.map((rc) => (
                    <option key={rc} value={rc}>
                      No. Resit: {rc} ({receiptItemCountMap.get(rc) || 0} item)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="text-2xl leading-snug font-medium text-slate-600">
                Jumlah hasil tapisan:{' '}
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {filteredPurchases.length} transaksi
                </span>{' '}
                · Nilai:{' '}
                <span className="font-mono font-bold text-emerald-700 tabular-nums">
                  {formatRM(filteredTotalAmount)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <select
                  aria-label="Susunan senarai pembelian"
                  value={`${purchaseSort.key}:${purchaseSort.dir}`}
                  onChange={(e) => {
                    const [k, d] = e.target.value.split(':') as [PurchaseSortKey, 'asc' | 'desc'];
                    setPurchaseSort({ key: k, dir: d });
                  }}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 min-h-[36px]"
                >
                  <option value="purchaseDate:desc">Susun: Tarikh Terkini</option>
                  <option value="purchaseDate:asc">Susun: Tarikh Terawal</option>
                  <option value="categorySubcategory:asc">Susun: Kategori &amp; Subkategori (A–Z)</option>
                  <option value="itemName:asc">Susun: Nama Barang (A–Z)</option>
                  <option value="totalPrice:desc">Susun: Nilai Tertinggi</option>
                </select>
                {(searchTerm ||
                  monthFilter ||
                  categoryFilter !== 'SEMUA' ||
                  subcategoryFilter !== 'SEMUA' ||
                  supplierFilter !== 'SEMUA' ||
                  paymentFilter !== 'SEMUA' ||
                  receiptFilter !== 'SEMUA' ||
                  yearFilter !== 'SEMUA') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setMonthFilter('');
                      setCategoryFilter('SEMUA');
                      setSubcategoryFilter('SEMUA');
                      setSupplierFilter('SEMUA');
                      setPaymentFilter('SEMUA');
                      setReceiptFilter('SEMUA');
                      setYearFilter('SEMUA');
                    }}
                    className="text-xs font-medium text-emerald-700 hover:underline"
                  >
                    Set semula penapis
                  </button>
                )}
              </div>
            </div>

            {/* Quick-select chips for multi-item receipts when viewing ADA_RESIT / ADA_FAIL */}
            {(receiptFilter === 'ADA_RESIT' || receiptFilter === 'ADA_FAIL') && multiItemReceipts.length > 0 && (
              <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-600">
                  Resit dengan lebih daripada 1 item (klik untuk tapis &amp; pautkan ke aset secara pukal):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {multiItemReceipts.map((rc) => (
                    <button
                      key={rc}
                      type="button"
                      onClick={() => {
                        setReceiptFilter(rc);
                        setYearFilter('SEMUA');
                        setMonthFilter('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold min-h-[36px]"
                    >
                      <Receipt className="w-3 h-3" />
                      <span>{rc} ({receiptItemCountMap.get(rc)} item)</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bulk Link to Asset Bar when filtered by a receipt with >1 item */}
          {isSpecificReceiptSelected && filteredPurchases.length > 1 && (
            <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Link2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      Pautkan ke Aset (Pilihan) Secara Pukal — Resit {receiptFilter}
                    </h3>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Resit ini mempunyai {filteredPurchases.length} item. Pilih item yang hendak dipautkan dan pilih aset sasaran di bawah.
                    </p>
                  </div>
                </div>
                {editableFilteredPurchases.length > 0 && (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setBulkSelectedIds(editableFilteredPurchases.map((p) => p.id))}
                      className="text-emerald-700 font-semibold hover:underline"
                    >
                      Pilih Semua ({editableFilteredPurchases.length})
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setBulkSelectedIds([])}
                      className="text-slate-600 hover:underline"
                    >
                      Kosongkan
                    </button>
                  </div>
                )}
              </div>

              {editableFilteredPurchases.length === 0 ? (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  Anda hanya mempunyai kebenaran melihat item dalam resit ini (hanya pentadbir atau pencipta asal boleh mengemas kini pautan aset).
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {editableFilteredPurchases.map((p) => {
                      const checked = bulkSelectedIds.includes(p.id);
                      const linked = p.assetId ? assetMap.get(p.assetId) : undefined;
                      return (
                        <label
                          key={p.id}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors min-h-[38px] ${
                            checked
                              ? 'bg-white border-emerald-500 text-slate-900 shadow-xs'
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setBulkSelectedIds((prev) => Array.from(new Set([...prev, p.id])));
                              } else {
                                setBulkSelectedIds((prev) => prev.filter((id) => id !== p.id));
                              }
                            }}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                          />
                          <span className="font-medium truncate max-w-[180px]">{p.itemName}</span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {formatRM(p.totalPrice)}
                          </span>
                          {linked && (
                            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                              {linked.name}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1">
                    <select
                      aria-label="Pilih aset untuk pautan pukal"
                      value={bulkAssetId}
                      onChange={(e) => setBulkAssetId(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                    >
                      <option value="">-- Pilih Aset untuk Pautan Pukal (Pilihan) --</option>
                      <option value="__UNLINK__">-- Tiada pautan aset (Nyahpaut semua dipilih) --</option>
                      {linkableAssets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.assetCode})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={bulkLinking || bulkSelectedIds.length === 0 || !bulkAssetId}
                      onClick={handleBulkLinkToAsset}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold min-h-[44px] whitespace-nowrap"
                    >
                      <Link2 className="w-4 h-4" />
                      <span>
                        {bulkLinking
                          ? 'Memautkan...'
                          : bulkAssetId === '__UNLINK__'
                            ? `Nyahpaut (${bulkSelectedIds.length} Item)`
                            : `Pautkan ke Aset (${bulkSelectedIds.length} Item)`}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Purchases List */}
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              Memuatkan rekod pembelian...
            </div>
          ) : filteredPurchases.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <Receipt className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-sm font-semibold text-slate-800">
                Tiada Rekod Pembelian Ditemui
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {purchases.length === 0
                  ? 'Belum ada transaksi pembelian direkodkan. Klik "Rekod Pembelian Baharu" untuk menambah rekod beserta resit.'
                  : 'Tiada transaksi yang sepadan dengan kriteria carian atau penapis semasa anda.'}
              </p>
              {purchases.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setMonthFilter('');
                    setCategoryFilter('SEMUA');
                    setSubcategoryFilter('SEMUA');
                    setSupplierFilter('SEMUA');
                    setPaymentFilter('SEMUA');
                    setReceiptFilter('SEMUA');
                    setYearFilter('SEMUA');
                  }}
                  className="mt-4 inline-flex items-center justify-center px-4 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold min-h-[40px]"
                >
                  Set Semula Semua Penapis
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {/* Desktop Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      <SortableTh
                        label="Tarikh & Kod"
                        sortKey="purchaseDate"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Item, Kategori & Subkategori"
                        sortKey="categorySubcategory"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Pembekal & Bayaran"
                        sortKey="supplier"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k))}
                      />
                      <SortableTh
                        label="Ktt × Harga"
                        sortKey="quantity"
                        align="right"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Jumlah"
                        sortKey="totalPrice"
                        align="right"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Paid by:"
                        sortKey="paidByUserId"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k))}
                      />
                      <th className="py-3 px-4 text-right">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {paginatedPurchases.map((p) => {
                      const catName = getCategoryName(p);
                      const linkedAsset = p.assetId ? assetMap.get(p.assetId) : undefined;
                      const canEdit = isAdmin || p.createdBy === profile.uid;
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-mono font-medium text-slate-900 tabular-nums">
                              {formatDateMY(p.purchaseDate)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                              {p.purchaseCode}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-900">{p.itemName}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {catName || 'Tanpa kategori'}
                              {p.subcategory ? ` › ${p.subcategory}` : ''}
                              {linkedAsset ? (
                                <>
                                  {' · '}
                                  <Link
                                    to={`/aset/${linkedAsset.id}`}
                                    className="text-emerald-700 hover:underline font-medium"
                                  >
                                    {linkedAsset.name}
                                  </Link>
                                </>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="text-slate-800">{p.supplier || '-'}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {p.paymentMethod || 'Tidak dinyatakan'}
                              {p.receiptNumber ? ` · No. ${p.receiptNumber}` : ''}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-slate-600 whitespace-nowrap tabular-nums">
                            {p.quantity} × {formatRM(p.unitPrice)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                            {formatRM(p.totalPrice)}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-mono font-medium text-slate-900">
                              {p.paidByUserId || '-'}
                            </div>
                            {p.receiptUrl && (
                              <a
                                href={p.receiptUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-emerald-700 hover:underline font-medium mt-0.5"
                              >
                                <FileText className="w-3 h-3" />
                                <span>Lihat Resit</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {canEdit || isAdmin ? (
                              <div className="flex items-center justify-end gap-1.5">
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(p)}
                                    className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium min-h-[36px]"
                                    aria-label={`Sunting ${p.itemName}`}
                                    title="Sunting"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeleteMode('ITEM');
                                      setTargetPurchase(p);
                                      setDeleteError('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium min-h-[36px]"
                                    aria-label="Padam item"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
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
                {paginatedPurchases.map((p) => {
                  const catName = getCategoryName(p);
                  const linkedAsset = p.assetId ? assetMap.get(p.assetId) : undefined;
                  const canEdit = isAdmin || p.createdBy === profile.uid;
                  return (
                    <div key={p.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900">{p.itemName}</div>
                          <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                            {formatDateMY(p.purchaseDate)} · {p.purchaseCode}
                          </div>
                        </div>
                        <div className="font-mono text-sm font-bold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatRM(p.totalPrice)}
                        </div>
                      </div>

                      <div className="text-xs text-slate-600 space-y-0.5">
                        <div>
                          {catName || 'Tanpa kategori'}
                          {p.subcategory ? ` › ${p.subcategory}` : ''}
                          {p.supplier ? ` · ${p.supplier}` : ''}
                        </div>
                        <div>
                          {p.quantity} unit × {formatRM(p.unitPrice)} · {p.paymentMethod || '-'}
                          {p.receiptNumber ? ` · No. Resit: ${p.receiptNumber}` : ''}
                        </div>
                        <div>
                          Paid by:{' '}
                          <span className="font-mono font-medium text-slate-800">
                            {p.paidByUserId || '-'}
                          </span>
                        </div>
                        {linkedAsset && (
                          <div>
                            Aset:{' '}
                            <Link
                              to={`/aset/${linkedAsset.id}`}
                              className="text-emerald-700 font-medium hover:underline"
                            >
                              {linkedAsset.name}
                            </Link>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-1 gap-2">
                        {p.receiptUrl ? (
                          <a
                            href={p.receiptUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline min-h-[44px]"
                          >
                            <FileText className="w-4 h-4" />
                            <span>Buka Resit</span>
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {p.receiptNumber ? `No. Resit: ${p.receiptNumber}` : 'Tiada fail resit'}
                          </span>
                        )}

                        {(canEdit || isAdmin) && (
                          <div className="flex items-center gap-1.5">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditModal(p)}
                                className="inline-flex items-center justify-center p-2.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 min-h-[44px]"
                                aria-label={`Sunting ${p.itemName}`}
                                title="Sunting"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteMode('ITEM');
                                  setTargetPurchase(p);
                                  setDeleteError('');
                                }}
                                className="inline-flex items-center justify-center p-2.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 min-h-[44px]"
                                aria-label="Padam item"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <span className="tabular-nums">
                    Memaparkan {startIndex}–{endIndex} daripada {filteredPurchases.length} rekod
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
            </div>
          )}
        </>
      ) : (
        /* Laporan Bulanan & Tahunan */
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Corak Perbelanjaan Bulanan Tahun {reportYear}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Dikira secara masa nyata daripada rekod pembelian keluarga di Firestore.
                </p>
              </div>
              <select
                aria-label="Pilih tahun laporan"
                value={reportYear}
                onChange={(e) => setYearFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Tahun {yr}
                  </option>
                ))}
              </select>
            </div>

            {monthlyBreakdown.every((m) => m.jumlah === 0) ? (
              <div className="h-56 flex items-center justify-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                Tiada rekod pembelian direkodkan bagi tahun {reportYear}.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyBreakdown} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="short" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip
                      formatter={(value) => formatRM(Number(value ?? 0))}
                      contentStyle={{ fontSize: '12px', borderRadius: '8px' }}
                    />
                    <Bar dataKey="jumlah" name="Jumlah Pembelian (RM)" fill="#16A34A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Jadual Bulanan */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Pecahan Bulanan ({reportYear})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse whitespace-nowrap">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <SortableTh
                        label="Bulan"
                        sortKey="monthIndex"
                        currentSort={monthlySort}
                        onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k))}
                        className="py-2.5"
                      />
                      <SortableTh
                        label="Transaksi"
                        sortKey="bilangan"
                        align="right"
                        currentSort={monthlySort}
                        onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k, 'desc'))}
                        className="py-2.5"
                      />
                      <SortableTh
                        label="Jumlah (RM)"
                        sortKey="jumlah"
                        align="right"
                        currentSort={monthlySort}
                        onSort={(k) => setMonthlySort((prev) => toggleSort(prev, k, 'desc'))}
                        className="py-2.5"
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedMonthlyBreakdown.map((m) => (
                      <tr key={m.monthKey}>
                        <td className="py-2.5 px-4 font-medium text-slate-800">{m.bulan}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {m.bilangan}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatRM(m.jumlah)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Jadual Tahunan */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden self-start min-w-0">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Ringkasan Tahunan
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse whitespace-nowrap">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <SortableTh
                        label="Tahun"
                        sortKey="tahun"
                        currentSort={yearlySort}
                        onSort={(k) => setYearlySort((prev) => toggleSort(prev, k, 'desc'))}
                        className="py-2.5"
                      />
                      <SortableTh
                        label="Transaksi"
                        sortKey="bilangan"
                        align="right"
                        currentSort={yearlySort}
                        onSort={(k) => setYearlySort((prev) => toggleSort(prev, k, 'desc'))}
                        className="py-2.5"
                      />
                      <SortableTh
                        label="Purata / Bulan"
                        sortKey="purataBulanan"
                        align="right"
                        currentSort={yearlySort}
                        onSort={(k) => setYearlySort((prev) => toggleSort(prev, k, 'desc'))}
                        className="py-2.5"
                      />
                      <SortableTh
                        label="Jumlah (RM)"
                        sortKey="jumlah"
                        align="right"
                        currentSort={yearlySort}
                        onSort={(k) => setYearlySort((prev) => toggleSort(prev, k, 'desc'))}
                        className="py-2.5"
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {yearlyBreakdown.map((y) => (
                      <tr key={y.tahun}>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{y.tahun}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {y.bilangan}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {formatRM(y.purataBulanan)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {formatRM(y.jumlah)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Purchase Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="purchase-modal-title"
        >
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="purchase-modal-title" className="text-base font-bold text-slate-900">
                {editingRecord
                  ? `Kemaskini Pembelian (${editingRecord.purchaseCode})`
                  : 'Rekod Pembelian Baharu'}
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
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Nama Item / Perbelanjaan <span className="text-red-600">*</span>
                    </label>
                    {itemName.trim().length >= 2 && (
                      <button
                        type="button"
                        onClick={handleAutoClassifyClick}
                        className="text-[11px] font-semibold text-emerald-700 hover:underline"
                      >
                        Auto-kelaskan Kategori &amp; Subkategori
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={itemName}
                    onChange={(e) => handleItemNameChange(e.target.value)}
                    placeholder="Contoh: Peti Sejuk Inverter 2 Pintu atau Penapis Udara"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                  {autoClassifiedHint && (
                    <p className="text-[11px] text-emerald-700 mt-1">{autoClassifiedHint}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tarikh Pembelian <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="">-- Pilih Kategori (Auto jika kosong) --</option>
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subkategori
                  </label>
                  <select
                    value={
                      customSubcategoryMode
                        ? '__CUSTOM__'
                        : selectedCategorySubcategories.includes(subcategory)
                          ? subcategory
                          : subcategory
                            ? '__CUSTOM__'
                            : ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setManualSubcategoryPicked(true);
                      if (val === '__CUSTOM__') {
                        setCustomSubcategoryMode(true);
                        if (selectedCategorySubcategories.includes(subcategory)) {
                          setSubcategory('');
                        }
                      } else {
                        setCustomSubcategoryMode(false);
                        setSubcategory(val);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="">-- Pilih Subkategori (Pilihan) --</option>
                    {selectedCategorySubcategories.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                    <option value="__CUSTOM__">Taip Subkategori Tersuai...</option>
                  </select>
                  {(customSubcategoryMode ||
                    (!selectedCategorySubcategories.includes(subcategory) && subcategory !== '') ||
                    selectedCategorySubcategories.length === 0) && (
                    <input
                      type="text"
                      maxLength={60}
                      value={subcategory}
                      onChange={(e) => {
                        setManualSubcategoryPicked(true);
                        setSubcategory(e.target.value);
                      }}
                      placeholder="Masukkan nama subkategori..."
                      className="w-full mt-2 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dibayar Oleh (ID Pengguna)
                  </label>
                  <select
                    value={paidByUserId}
                    onChange={(e) => setPaidByUserId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="">-- Pilih Pembayar --</option>
                    {payerUserOptions.map((opt) => (
                      <option key={opt.userId} value={opt.userId}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kuantiti <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    required
                    value={quantity}
                    onChange={(e) => handleQtyOrPriceChange(e.target.value, unitPrice)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Harga Seunit (RM) <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={unitPrice}
                    onChange={(e) => handleQtyOrPriceChange(quantity, e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Jumlah Harga (RM) <span className="text-red-600">*</span>
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoCalcTotal}
                        onChange={(e) => setAutoCalcTotal(e.target.checked)}
                      />
                      <span>Kira automatik</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={totalPrice}
                    onChange={(e) => {
                      setAutoCalcTotal(false);
                      setTotalPrice(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-xs font-mono font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pautkan ke Aset (Pilihan)
                  </label>
                  <select
                    value={assetId}
                    onChange={(e) => handleAssetSelection(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="">-- Tiada pautan aset --</option>
                    {linkableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.assetCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pembekal / Kedai
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    placeholder="Contoh: Harvey Norman / Shopee"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kaedah Bayaran
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    {availablePaymentMethods.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombor Resit / Invois
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={receiptNumber}
                    onChange={(e) => setReceiptNumber(e.target.value)}
                    placeholder="Contoh: INV-2026-0891"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tempoh Waranti (Bulan)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="240"
                    value={warrantyMonths}
                    onChange={(e) => setWarrantyMonths(e.target.value)}
                    placeholder="Contoh: 12"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Tambahan
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Sebarang maklumat tambahan mengenai pembelian..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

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
                      : 'Simpan Rekod Pembelian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Item Confirmation Modal */}
      {deleteMode === 'ITEM' && targetPurchase && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 no-print overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl border border-slate-200">
            <h3 className="font-display text-base font-bold text-slate-900">
              Sahkan Pemadaman Rekod Pembelian
            </h3>
            <p className="text-xs text-slate-600">
              Adakah anda pasti ingin memadamkan rekod pembelian <strong className="text-slate-900">{targetPurchase.itemName}</strong> ({targetPurchase.purchaseCode})?
            </p>
            {deleteError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{deleteError}</div>}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteMode(null)}
                className="w-full sm:w-auto px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteItem}
                disabled={deleteSubmitting}
                className="w-full sm:w-auto px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm min-h-[44px]"
              >
                {deleteSubmitting ? 'Memadam...' : 'Ya, Padam'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete By Receipt Modal (Password Required) */}
      {deleteMode === 'RECEIPT' && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 no-print overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl border border-slate-200">
            <h3 className="font-display text-base font-bold text-slate-900">
              Padam Semua Pembelian Mengikut No. Resit
            </h3>
            <form onSubmit={handleDeleteByReceipt} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih atau Masukkan No. Resit *</label>
                <select
                  value={targetReceiptNumber}
                  onChange={(e) => setTargetReceiptNumber(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg mb-2 bg-white min-h-[44px]"
                >
                  <option value="">-- Pilih No. Resit --</option>
                  {availableReceipts.map((rc) => (
                    <option key={rc} value={rc}>Resit: {rc}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={targetReceiptNumber}
                  onChange={(e) => setTargetReceiptNumber(e.target.value)}
                  placeholder="Atau taip No. Resit..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono min-h-[44px]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Laluan Akaun Anda (Pengesahan Admin) *</label>
                <input
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Masukkan kata laluan..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg min-h-[44px]"
                  required
                />
              </div>
              {deleteError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{deleteError}</div>}
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteMode(null)}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={deleteSubmitting}
                  className="w-full sm:w-auto px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm min-h-[44px]"
                >
                  {deleteSubmitting ? 'Memadam...' : 'Padam Mengikut Resit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete By Category Modal (Password Required) */}
      {deleteMode === 'CATEGORY' && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 no-print overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-xl border border-slate-200">
            <h3 className="font-display text-base font-bold text-slate-900">
              Padam Semua Pembelian Mengikut Kategori
            </h3>
            <form onSubmit={handleDeleteByCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih Kategori *</label>
                <select
                  value={targetCategoryId}
                  onChange={(e) => setTargetCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white min-h-[44px]"
                  required
                >
                  <option value="">-- Pilih Kategori yang Ada Rekod --</option>
                  {categoriesWithRecords.map((cat) => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
                {categoriesWithRecords.length === 0 && (
                  <p className="text-[11px] text-amber-600 mt-1">Tiada kategori yang mempunyai rekod pembelian setakat ini.</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Laluan Akaun Anda (Pengesahan Admin) *</label>
                <input
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Masukkan kata laluan..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg min-h-[44px]"
                  required
                />
              </div>
              {deleteError && <div className="p-3 rounded-lg bg-red-50 text-red-700 text-xs">{deleteError}</div>}
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteMode(null)}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={deleteSubmitting}
                  className="w-full sm:w-auto px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm min-h-[44px]"
                >
                  {deleteSubmitting ? 'Memadam...' : 'Padam Mengikut Kategori'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Flashcard Detail Modal */}
      {flashcardModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {flashcardModal === 'MONTH'
                    ? 'Perincian Pembelian Bulan Semasa'
                    : flashcardModal === 'YEAR'
                      ? `Perincian Pembelian Tahun ${nowDate.getFullYear()}`
                      : flashcardModal === 'ALL'
                        ? 'Perincian Jumlah Pembelian Keseluruhan'
                        : 'Perincian Semua Transaksi Pembelian'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {flashcardModal === 'MONTH'
                    ? `${monthPurchasesList.length} transaksi · Jumlah ${formatRM(summary.monthTotal)}`
                    : flashcardModal === 'YEAR'
                      ? `${yearPurchasesList.length} transaksi · Jumlah ${formatRM(summary.yearTotal)}`
                      : `${purchases.length} transaksi · Jumlah ${formatRM(summary.allTimeTotal)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFlashcardModal(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center"
                aria-label="Tutup perincian"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              {(() => {
                const list =
                  flashcardModal === 'MONTH'
                    ? monthPurchasesList
                    : flashcardModal === 'YEAR'
                      ? yearPurchasesList
                      : purchases;

                if (list.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Tiada rekod pembelian ditemui bagi tempoh ini.
                    </div>
                  );
                }

                const byCategory = new Map<string, { count: number; total: number }>();
                list.forEach((p) => {
                  const cname = getCategoryName(p);
                  const cur = byCategory.get(cname) || { count: 0, total: 0 };
                  cur.count += 1;
                  cur.total += p.totalPrice || 0;
                  byCategory.set(cname, cur);
                });
                const catSummary = Array.from(byCategory.entries()).sort((a, b) => b[1].total - a[1].total);

                return (
                  <>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                      <div className="text-xs font-bold text-slate-700">Ringkasan Mengikut Kategori</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {catSummary.map(([cname, info]) => (
                          <div key={cname} className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 truncate">
                              <span className="font-semibold text-slate-800">{cname}</span>
                              <span className="text-slate-400 ml-1">({info.count})</span>
                            </div>
                            <span className="font-mono font-bold text-emerald-700 tabular-nums shrink-0">
                              {formatRM(info.total)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {list.map((p) => (
                        <div key={p.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white hover:bg-slate-50">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-xs font-semibold text-slate-900">{p.itemName}</div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {formatDateMY(p.purchaseDate)} · {p.purchaseCode}
                              {p.supplier ? ` · ${p.supplier}` : ''}
                              {p.receiptNumber ? ` · Resit: ${p.receiptNumber}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                              {formatRM(p.totalPrice)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {p.quantity} × {formatRM(p.unitPrice)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setFlashcardModal(null)}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold min-h-[44px]"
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
