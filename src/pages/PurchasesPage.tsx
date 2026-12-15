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
import { subscribeCategories } from '../services/firestoreService';
import {
  createPurchase,
  deletePurchase,
  deletePurchasesByCategory,
  deletePurchasesByReceipt,
  subscribePurchases,
  updatePurchase,
  type PurchaseInput,
} from '../services/transactionService';
import type { Asset, Category, Purchase } from '../types';
import { formatDateMY, formatRM, toISODate, VALIDATION_LIMITS } from '../utils/formatters';

type PurchaseSortKey = 'purchaseDate' | 'itemName' | 'supplier' | 'quantity' | 'totalPrice';
type MonthlySortKey = 'monthIndex' | 'bilangan' | 'jumlah';
type YearlySortKey = 'tahun' | 'bilangan' | 'purataBulanan' | 'jumlah';

const PAYMENT_METHODS = [
  'Tunai',
  'Pemindahan Bank / FPX',
  'Kad Debit / Kredit',
  'Dompet Digital (e-Wallet)',
  'Ansuran',
  'Lain-lain',
];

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
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ViewTab>('SENARAI');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('SEMUA');
  const [monthFilter, setMonthFilter] = useState(''); // YYYY-MM
  const [yearFilter, setYearFilter] = useState(String(new Date().getFullYear()));
  const [paymentFilter, setPaymentFilter] = useState('SEMUA');
  const [receiptFilter, setReceiptFilter] = useState('SEMUA');
  const [deleteMode, setDeleteMode] = useState<'ITEM' | 'RECEIPT' | 'CATEGORY' | null>(null);
  const [targetPurchase, setTargetPurchase] = useState<Purchase | null>(null);
  const [targetReceiptNumber, setTargetReceiptNumber] = useState('');
  const [targetCategoryId, setTargetCategoryId] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const availableReceipts = useMemo(() => {
    const set = new Set<string>();
    purchases.forEach((p) => {
      if (p.receiptNumber && p.receiptNumber.trim()) {
        set.add(p.receiptNumber.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ms'));
  }, [purchases]);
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
  const [assetId, setAssetId] = useState('');
  const [supplier, setSupplier] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Pemindahan Bank / FPX');
  const [warrantyMonths, setWarrantyMonths] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [existingReceiptUrl, setExistingReceiptUrl] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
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
    return () => {
      unsubPurchases();
      unsubAssets();
      unsubCats();
    };
  }, [family, profile]);

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.isArchived),
    [categories]
  );

  const linkableAssets = useMemo(
    () => assets.filter((a) => a.status !== 'Diarkibkan'),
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

  const availableYears = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear())]);
    purchases.forEach((p) => {
      if (p.purchaseDate && p.purchaseDate.length >= 4) {
        years.add(p.purchaseDate.slice(0, 4));
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [purchases]);

  const categoriesWithRecords = useMemo(() => {
    const catIdsWithPurchases = new Set<string>();
    purchases.forEach((p) => {
      if (p.categoryId) {
        catIdsWithPurchases.add(p.categoryId);
      } else if (p.assetId) {
        const foundAsset = assetMap.get(p.assetId);
        if (foundAsset?.categoryId) {
          catIdsWithPurchases.add(foundAsset.categoryId);
        }
      }
    });
    return categories.filter((c) => catIdsWithPurchases.has(c.id));
  }, [categories, purchases, assetMap]);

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
        const resolvedCat =
          p.categoryId || (p.assetId ? assetMap.get(p.assetId)?.categoryId : '');
        if (resolvedCat !== categoryFilter) return false;
      }
      if (paymentFilter !== 'SEMUA' && (p.paymentMethod || '') !== paymentFilter) return false;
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
        catName.toLowerCase().includes(q) ||
        linkedAssetName.toLowerCase().includes(q)
      );
    });
  }, [purchases, monthFilter, yearFilter, categoryFilter, paymentFilter, receiptFilter, searchTerm, assetMap, categoryMap]);

  const sortedPurchases = useMemo(() => {
    const dir = purchaseSort.dir === 'asc' ? 1 : -1;
    return [...filteredPurchases].sort((a, b) => {
      switch (purchaseSort.key) {
        case 'itemName':
          return a.itemName.localeCompare(b.itemName, 'ms') * dir;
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
          return a.purchaseCode.localeCompare(b.purchaseCode, 'ms') * dir;
        }
      }
    });
  }, [filteredPurchases, purchaseSort]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, monthFilter, yearFilter, categoryFilter, paymentFilter, receiptFilter, pageSize, purchaseSort]);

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
    setAssetId('');
    setSupplier('');
    setPaymentMethod('Pemindahan Bank / FPX');
    setWarrantyMonths('');
    setReceiptNumber('');
    setExistingReceiptUrl('');
    setReceiptFile(null);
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
    setCategoryId(record.categoryId || '');
    setAssetId(record.assetId || '');
    setSupplier(record.supplier || '');
    setPaymentMethod(record.paymentMethod || 'Pemindahan Bank / FPX');
    setWarrantyMonths(
      record.warrantyMonths !== undefined && record.warrantyMonths !== null
        ? String(record.warrantyMonths)
        : ''
    );
    setReceiptNumber(record.receiptNumber || '');
    setExistingReceiptUrl(record.receiptUrl || '');
    setReceiptFile(null);
    setNotes(record.notes || '');
    setFormError('');
    setModalOpen(true);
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
      }
    }
  };

  const handleReceiptSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    const isAllowed = file.type.startsWith('image/') || file.type === 'application/pdf';
    if (!isAllowed) {
      setFormError('Format resit mestilah fail imej (JPG, PNG, WEBP) atau PDF sahaja.');
      return;
    }
    if (file.size > VALIDATION_LIMITS.maxImageBytes) {
      setFormError('Saiz fail resit melebihi had maksimum 5MB.');
      return;
    }
    setFormError('');
    setReceiptFile(file);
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
    const qtyNum = Number(quantity);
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

    const input: PurchaseInput = {
      itemName: trimmedName,
      purchaseDate,
      quantity: qtyNum,
      unitPrice: unitNum,
      totalPrice: totalNum,
      assetId: assetId || undefined,
      categoryId: categoryId || undefined,
      supplier: supplier.trim() || undefined,
      paymentMethod: paymentMethod || undefined,
      warrantyMonths: warrantyMonths !== '' ? Number(warrantyMonths) : '',
      receiptNumber: receiptNumber.trim() || undefined,
      receiptUrl: existingReceiptUrl || undefined,
      notes: notes.trim() || undefined,
    };

    setSubmitting(true);
    setFormError('');
    try {
      if (editingRecord) {
        const res = await updatePurchase(editingRecord, family, profile, input, receiptFile);
        setFeedback({
          type: res.uploadWarning ? 'warning' : 'success',
          message:
            res.uploadWarning ||
            `Rekod pembelian ${editingRecord.purchaseCode} berjaya dikemas kini.`,
        });
      } else {
        const res = await createPurchase(family, profile, input, receiptFile);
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
    if (!targetPurchase || !family || !profile) return;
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
    if (!targetReceiptNumber || !deletePassword || !family || !profile) return;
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
    if (!targetCategoryId || !deletePassword || !family || !profile) return;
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
    if (!family) return;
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
    if (!file || !family || !profile) return;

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

  if (!family || !profile) return null;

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
        <div className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-indigo-100">Perbelanjaan Bulan Semasa</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.monthTotal)}
          </div>
        </div>
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-emerald-100">Perbelanjaan Tahun {new Date().getFullYear()}</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.yearTotal)}
          </div>
        </div>
        <div className="bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-purple-100">Jumlah Keseluruhan</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.allTimeTotal)}
          </div>
        </div>
        <div className="bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-amber-100">Bilangan Transaksi</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {summary.count}
          </div>
        </div>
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
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-4">
                <select
                  aria-label="Tapis kaedah bayaran"
                  value={paymentFilter}
                  onChange={(e) => setPaymentFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                >
                  <option value="SEMUA">Semua Kaedah Bayaran</option>
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-4">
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
                      No. Resit: {rc}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
              <div>
                Jumlah hasil tapisan:{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {filteredPurchases.length} transaksi
                </span>{' '}
                · Nilai:{' '}
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {formatRM(filteredTotalAmount)}
                </span>
              </div>
              {(searchTerm ||
                monthFilter ||
                categoryFilter !== 'SEMUA' ||
                paymentFilter !== 'SEMUA' ||
                receiptFilter !== 'SEMUA' ||
                yearFilter !== 'SEMUA') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setMonthFilter('');
                    setCategoryFilter('SEMUA');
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
                  : 'Tiada transaksi yang sepadan dengan kriteria carian atau penapis bulan anda.'}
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
                        label="Tarikh & Kod"
                        sortKey="purchaseDate"
                        currentSort={purchaseSort}
                        onSort={(k) => setPurchaseSort((prev) => toggleSort(prev, k, 'desc'))}
                      />
                      <SortableTh
                        label="Item & Aset Berkaitan"
                        sortKey="itemName"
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
                      <th className="py-3 px-4">Resit</th>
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
                            {p.receiptUrl ? (
                              <a
                                href={p.receiptUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>Lihat Resit</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              <span className="text-slate-400">Tiada</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {canEdit ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(p)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-medium min-h-[36px]"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Sunting</span>
                                </button>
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
                          {p.supplier ? ` · ${p.supplier}` : ''}
                        </div>
                        <div>
                          {p.quantity} unit × {formatRM(p.unitPrice)} · {p.paymentMethod || '-'}
                          {p.receiptNumber ? ` · No. Resit: ${p.receiptNumber}` : ''}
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
                            {p.receiptNumber ? `No. Resit: ${p.receiptNumber}` : 'Tiada resit dilampirkan'}
                          </span>
                        )}

                        {canEdit && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Sunting</span>
                            </button>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Item / Perbelanjaan <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    placeholder="Contoh: Peti Sejuk Inverter 2 Pintu atau Penapis Udara"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  />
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
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 min-h-[44px]"
                  >
                    <option value="">-- Pilih Kategori (Pilihan) --</option>
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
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
                    min="1"
                    step="1"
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
                    {PAYMENT_METHODS.map((pm) => (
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
                    Muat Naik Resit (Gambar atau PDF, maks 5MB)
                  </label>
                  <div className="border border-dashed border-slate-300 rounded-lg p-3.5 bg-slate-50/60 space-y-2">
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer min-h-[44px]">
                      <Upload className="w-4 h-4 text-slate-500" />
                      <span>{receiptFile ? 'Tukar Fail Resit' : 'Pilih Fail Resit'}</span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={handleReceiptSelect}
                        className="sr-only"
                      />
                    </label>
                    {receiptFile && (
                      <div className="flex items-center justify-between text-xs text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded">
                        <span className="truncate">{receiptFile.name}</span>
                        <button
                          type="button"
                          onClick={() => setReceiptFile(null)}
                          className="text-slate-500 hover:text-red-600 ml-2"
                        >
                          Batal
                        </button>
                      </div>
                    )}
                    {!receiptFile && existingReceiptUrl && (
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <a
                          href={existingReceiptUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-700 hover:underline inline-flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Resit sedia ada dilampirkan</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => setExistingReceiptUrl('')}
                          className="text-red-600 hover:underline"
                        >
                          Alih keluar resit
                        </button>
                      </div>
                    )}
                  </div>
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
      {deleteMode === 'ITEM' && targetPurchase && (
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
      {deleteMode === 'RECEIPT' && (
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
      {deleteMode === 'CATEGORY' && (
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
    </div>
  );
}
