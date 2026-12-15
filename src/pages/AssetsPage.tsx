import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  Package,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { AssetFormModal } from '../components/AssetFormModal';
import { SortableTh, toggleSort, type SortState } from '../components/SortableTh';
import { useAuth } from '../contexts/AuthContext';
import { archiveOrRestoreAsset, subscribeAssets } from '../services/assetService';
import {
  exportAssetsWorkbook,
  formatImportSummaryMessage,
  importAssetsFromFile,
} from '../services/excelDataService';
import { subscribeCategories } from '../services/firestoreService';
import type { Asset, AssetStatus, Category } from '../types';
import { formatDateMY, formatRM, toISODate } from '../utils/formatters';

type SortOption =
  | 'TERBARU'
  | 'NAMA_ASC'
  | 'NAMA_DESC'
  | 'TARIKH_DESC'
  | 'HARGA_DESC'
  | 'HARGA_ASC'
  | 'CUSTOM';

type AssetSortKey =
  | 'createdAt'
  | 'name'
  | 'category'
  | 'location'
  | 'purchaseDate'
  | 'purchasePrice'
  | 'status';

type AssetFlashcardKey = 'ACTIVE' | 'TOTAL_VALUE' | 'REPAIR' | 'WARRANTY_EXPIRING';

function statusColorClass(status: AssetStatus): string {
  switch (status) {
    case 'Aktif':
      return 'text-emerald-700';
    case 'Dalam pembaikan':
      return 'text-amber-700';
    case 'Dilupuskan':
      return 'text-red-700';
    case 'Diarkibkan':
    case 'Tidak aktif':
    default:
      return 'text-slate-500';
  }
}

export function AssetsPage() {
  const { family, profile } = useAuth();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('SEMUA');
  const [statusFilter, setStatusFilter] = useState<'SEMUA_AKTIF' | AssetStatus>('SEMUA_AKTIF');
  const [assetSort, setAssetSort] = useState<SortState<AssetSortKey>>({
    key: 'createdAt',
    dir: 'desc',
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Asset | null>(null);
  const [flashcardModal, setFlashcardModal] = useState<AssetFlashcardKey | null>(null);
  const [processingArchive, setProcessingArchive] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'warning'; message: string } | null>(null);

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsubAssets = subscribeAssets(family.id, profile.uid, (items) => {
      setAssets(items);
      setLoading(false);
    });
    const unsubCats = subscribeCategories(family.id, profile.uid, setCategories);
    return () => {
      unsubAssets();
      unsubCats();
    };
  }, [family, profile]);

  const categoryNameMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const summary = useMemo(() => {
    const todayDate = new Date();
    todayDate.setHours(0, 0, 0, 0);
    const todayStr = toISODate(todayDate);
    const in30Days = new Date(todayDate);
    in30Days.setDate(in30Days.getDate() + 30);
    const limitStr = toISODate(in30Days);

    const nonArchived = assets
      .filter((a) => a.status !== 'Diarkibkan')
      .sort((a, b) => (b.purchasePrice || 0) - (a.purchasePrice || 0));
    const activeAssets = assets
      .filter((a) => a.status === 'Aktif')
      .sort((a, b) => a.name.localeCompare(b.name, 'ms'));
    const totalValue = nonArchived.reduce((sum, a) => sum + (a.purchasePrice || 0), 0);
    const repairAssets = assets
      .filter((a) => a.status === 'Dalam pembaikan')
      .sort((a, b) => a.name.localeCompare(b.name, 'ms'));
    const warrantyExpiringAssets = nonArchived
      .filter(
        (a) =>
          a.warrantyExpiryDate &&
          a.warrantyExpiryDate >= todayStr &&
          a.warrantyExpiryDate <= limitStr
      )
      .sort((a, b) => (a.warrantyExpiryDate || '').localeCompare(b.warrantyExpiryDate || ''));

    const catBreakdownMap = new Map<string, { name: string; count: number; total: number }>();
    nonArchived.forEach((a) => {
      const catName = categoryNameMap.get(a.categoryId) || a.categoryName || 'Lain-lain';
      const cur = catBreakdownMap.get(catName) || { name: catName, count: 0, total: 0 };
      cur.count += 1;
      cur.total += a.purchasePrice || 0;
      catBreakdownMap.set(catName, cur);
    });
    const categoryValueBreakdown = Array.from(catBreakdownMap.values()).sort(
      (a, b) => b.total - a.total
    );

    return {
      activeCount: activeAssets.length,
      activeAssets,
      totalValue,
      nonArchived,
      categoryValueBreakdown,
      repairCount: repairAssets.length,
      repairAssets,
      warrantyExpiring: warrantyExpiringAssets.length,
      warrantyExpiringAssets,
    };
  }, [assets, categoryNameMap]);

  const filteredAssets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = assets.filter((a) => {
      if (statusFilter === 'SEMUA_AKTIF') {
        if (a.status === 'Diarkibkan') return false;
      } else if (a.status !== statusFilter) {
        return false;
      }

      if (categoryFilter !== 'SEMUA' && a.categoryId !== categoryFilter) {
        return false;
      }

      if (!q) return true;
      const catLabel = categoryNameMap.get(a.categoryId) || a.categoryName || '';
      return (
        a.name.toLowerCase().includes(q) ||
        a.assetCode.toLowerCase().includes(q) ||
        catLabel.toLowerCase().includes(q) ||
        (a.subcategory || '').toLowerCase().includes(q) ||
        (a.brand || '').toLowerCase().includes(q) ||
        (a.model || '').toLowerCase().includes(q) ||
        (a.serialNumber || '').toLowerCase().includes(q) ||
        (a.location || '').toLowerCase().includes(q) ||
        (a.ownerName || '').toLowerCase().includes(q)
      );
    });

    const dir = assetSort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      switch (assetSort.key) {
        case 'name':
          return a.name.localeCompare(b.name, 'ms') * dir;
        case 'category': {
          const catA = categoryNameMap.get(a.categoryId) || a.categoryName || '';
          const catB = categoryNameMap.get(b.categoryId) || b.categoryName || '';
          return catA.localeCompare(catB, 'ms') * dir;
        }
        case 'location':
          return (a.location || a.ownerName || '').localeCompare(b.location || b.ownerName || '', 'ms') * dir;
        case 'purchaseDate':
          return (a.purchaseDate || '').localeCompare(b.purchaseDate || '') * dir;
        case 'purchasePrice':
          return ((a.purchasePrice || 0) - (b.purchasePrice || 0)) * dir;
        case 'status':
          return a.status.localeCompare(b.status, 'ms') * dir;
        case 'createdAt':
        default: {
          const aSec = a.createdAt?.seconds ?? 0;
          const bSec = b.createdAt?.seconds ?? 0;
          return (aSec - bSec) * dir;
        }
      }
    });
  }, [assets, statusFilter, categoryFilter, searchTerm, assetSort, categoryNameMap]);

  const sortByDropdownValue: SortOption = useMemo(() => {
    if (assetSort.key === 'createdAt' && assetSort.dir === 'desc') return 'TERBARU';
    if (assetSort.key === 'name' && assetSort.dir === 'asc') return 'NAMA_ASC';
    if (assetSort.key === 'name' && assetSort.dir === 'desc') return 'NAMA_DESC';
    if (assetSort.key === 'purchaseDate' && assetSort.dir === 'desc') return 'TARIKH_DESC';
    if (assetSort.key === 'purchasePrice' && assetSort.dir === 'desc') return 'HARGA_DESC';
    if (assetSort.key === 'purchasePrice' && assetSort.dir === 'asc') return 'HARGA_ASC';
    return 'CUSTOM';
  }, [assetSort]);

  const handleSortDropdownChange = (val: SortOption) => {
    switch (val) {
      case 'NAMA_ASC':
        setAssetSort({ key: 'name', dir: 'asc' });
        break;
      case 'NAMA_DESC':
        setAssetSort({ key: 'name', dir: 'desc' });
        break;
      case 'TARIKH_DESC':
        setAssetSort({ key: 'purchaseDate', dir: 'desc' });
        break;
      case 'HARGA_DESC':
        setAssetSort({ key: 'purchasePrice', dir: 'desc' });
        break;
      case 'HARGA_ASC':
        setAssetSort({ key: 'purchasePrice', dir: 'asc' });
        break;
      case 'TERBARU':
      default:
        setAssetSort({ key: 'createdAt', dir: 'desc' });
        break;
    }
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, categoryFilter, statusFilter, assetSort, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredAssets.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedAssets = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredAssets.slice(start, start + pageSize);
  }, [filteredAssets, safePage, pageSize]);

  const startIndexDisplay = filteredAssets.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndexDisplay = Math.min(safePage * pageSize, filteredAssets.length);

  const handleConfirmArchive = async () => {
    if (!archiveTarget || !family || !profile || !isAdmin) return;
    setProcessingArchive(true);
    try {
      const nextStatus: AssetStatus =
        archiveTarget.status === 'Diarkibkan' ? 'Aktif' : 'Diarkibkan';
      await archiveOrRestoreAsset(archiveTarget, family, profile, nextStatus);
      setFeedback({
        type: 'success',
        message: `Aset "${archiveTarget.name}" telah ${
          nextStatus === 'Diarkibkan' ? 'diarkibkan' : 'dipulihkan ke status Aktif'
        }.`,
      });
      setArchiveTarget(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengubah status arkib aset.',
      });
    } finally {
      setProcessingArchive(false);
    }
  };

  const handleExportAssets = () => {
    if (!family || !isAdmin) return;
    const hasCustomFilter = Boolean(
      searchTerm.trim() || categoryFilter !== 'SEMUA' || statusFilter !== 'SEMUA_AKTIF'
    );
    const listToExport = hasCustomFilter ? filteredAssets : assets;
    exportAssetsWorkbook(listToExport, categories, family.name);
    setFeedback({
      type: 'success',
      message: `${listToExport.length} rekod aset telah dimuat turun dalam fail Excel (.xlsx).`,
    });
  };

  const handleImportAssetsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !family || !profile || !isAdmin) return;

    setImportingExcel(true);
    setFeedback(null);
    try {
      const summaryRes = await importAssetsFromFile(file, family, profile, assets, categories);
      setFeedback({
        type: summaryRes.skipped > 0 ? 'warning' : 'success',
        message: formatImportSummaryMessage('Aset', summaryRes),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memuat naik fail Excel aset.',
      });
    } finally {
      setImportingExcel(false);
    }
  };

  if (!family || !profile) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">Pengurusan Aset</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Daftar, pantau, cari dan susun keseluruhan aset keluarga beserta rekod waranti dan foto.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportAssets}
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
                onChange={handleImportAssetsFile}
                className="hidden"
                aria-label="Muat naik fail Excel aset"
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
            onClick={() => {
              setEditingAsset(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Daftar Aset Baharu</span>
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

      {/* Ringkasan Ringkas Aset */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setFlashcardModal('ACTIVE')}
          className="text-left bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-emerald-100">Aset Aktif</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {summary.activeCount}
          </div>
          <div className="text-[11px] text-emerald-100/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('TOTAL_VALUE')}
          className="text-left bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-blue-100">Jumlah Nilai Perolehan</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {formatRM(summary.totalValue)}
          </div>
          <div className="text-[11px] text-blue-100/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('REPAIR')}
          className="text-left bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-amber-100">Dalam Pembaikan</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {summary.repairCount}
          </div>
          <div className="text-[11px] text-amber-100/90 mt-2">Klik untuk perincian →</div>
        </button>
        <button
          type="button"
          onClick={() => setFlashcardModal('WARRANTY_EXPIRING')}
          className="text-left bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm hover:shadow-md hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="text-xs font-semibold text-purple-100">Waranti Tamat ≤30 Hari</div>
          <div className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
            {summary.warrantyExpiring}
          </div>
          <div className="text-[11px] text-purple-100/90 mt-2">Klik untuk perincian →</div>
        </button>
      </div>

      {/* Bar Carian, Penapis dan Susunan */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama, kod, jenama, model, no. siri, lokasi..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          />
        </div>

        <div className="md:col-span-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Tapis mengikut kategori"
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="SEMUA">Semua Kategori</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'SEMUA_AKTIF' | AssetStatus)}
            aria-label="Tapis mengikut status"
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="SEMUA_AKTIF">Semua (Kecuali Arkib)</option>
            <option value="Aktif">Aktif</option>
            <option value="Tidak aktif">Tidak aktif</option>
            <option value="Dalam pembaikan">Dalam pembaikan</option>
            <option value="Dilupuskan">Dilupuskan</option>
            <option value="Diarkibkan">Diarkibkan</option>
          </select>
        </div>

        <div className="md:col-span-2 relative flex items-center">
          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
          <select
            value={sortByDropdownValue}
            onChange={(e) => handleSortDropdownChange(e.target.value as SortOption)}
            aria-label="Susun aset"
            className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="TERBARU">Terbaru Didaftar</option>
            <option value="NAMA_ASC">Nama (A–Z)</option>
            <option value="NAMA_DESC">Nama (Z–A)</option>
            <option value="TARIKH_DESC">Tarikh Beli Terbaru</option>
            <option value="HARGA_DESC">Harga Tertinggi</option>
            <option value="HARGA_ASC">Harga Terendah</option>
            <option value="CUSTOM" disabled hidden>
              Susunan Lajur Jadual
            </option>
          </select>
        </div>
      </div>

      {/* Senarai Aset */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Memuatkan rekod aset keluarga...
        </div>
      ) : filteredAssets.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
            <Package className="w-6 h-6" />
          </div>
          <h3 className="font-display text-base font-bold text-slate-900">
            Tiada Rekod Aset Ditemui
          </h3>
          <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
            {assets.length === 0
              ? 'Belum ada aset didaftarkan untuk keluarga ini. Klik butang di bawah untuk mendaftarkan aset pertama anda.'
              : 'Tiada aset yang sepadan dengan kata kunci carian atau penapis yang dipilih.'}
          </p>
          {assets.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                setEditingAsset(null);
                setModalOpen(true);
              }}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              Daftar Aset Pertama
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setCategoryFilter('SEMUA');
                setStatusFilter('SEMUA_AKTIF');
                setAssetSort({ key: 'createdAt', dir: 'desc' });
              }}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
            >
              Set Semula Penapis
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Jadual Desktop */}
          <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <SortableTh
                    label="Aset"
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
                    label="Lokasi / Pemilik"
                    sortKey="location"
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
                    label="Harga"
                    sortKey="purchasePrice"
                    align="right"
                    currentSort={assetSort}
                    onSort={(k) => setAssetSort((prev) => toggleSort(prev, k, 'desc'))}
                  />
                  <SortableTh
                    label="Status"
                    sortKey="status"
                    currentSort={assetSort}
                    onSort={(k) => setAssetSort((prev) => toggleSort(prev, k))}
                  />
                  <th className="py-3 px-4 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedAssets.map((asset) => {
                  const catName = categoryNameMap.get(asset.categoryId) || asset.categoryName || '-';
                  const thumb = asset.photoUrls?.[0];
                  const canMemberEdit =
                    isAdmin || (asset.status !== 'Diarkibkan' && asset.status !== 'Dilupuskan');

                  return (
                    <tr key={asset.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={asset.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Package className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <Link
                              to={`/aset/${asset.id}`}
                              className="font-semibold text-slate-900 hover:text-emerald-700 block truncate max-w-[230px]"
                            >
                              {asset.name}
                            </Link>
                            <div className="text-xs text-slate-500 font-mono truncate">
                              {asset.assetCode}
                              {asset.brand ? ` · ${asset.brand}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <div className="font-medium text-slate-800">{catName}</div>
                        {asset.subcategory && (
                          <div className="text-slate-500">{asset.subcategory}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div>{asset.location || '-'}</div>
                        <div className="text-slate-400">{asset.ownerName || '-'}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateMY(asset.purchaseDate)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRM(asset.purchasePrice)}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        <span className={statusColorClass(asset.status)}>{asset.status}</span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Link
                            to={`/aset/${asset.id}`}
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                            aria-label={`Lihat butiran ${asset.name}`}
                          >
                            <Eye className="w-4 h-4" />
                          </Link>
                          {canMemberEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAsset(asset);
                                setModalOpen(true);
                              }}
                              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                              aria-label={`Sunting ${asset.name}`}
                              title="Sunting"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(asset)}
                              className="p-2 rounded-lg text-slate-500 hover:text-amber-700 hover:bg-amber-50"
                              aria-label={
                                asset.status === 'Diarkibkan'
                                  ? `Pulihkan ${asset.name}`
                                  : `Arkibkan ${asset.name}`
                              }
                            >
                              {asset.status === 'Diarkibkan' ? (
                                <ArchiveRestore className="w-4 h-4" />
                              ) : (
                                <Archive className="w-4 h-4" />
                              )}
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

          {/* Kad Responsif Mudah Alih / Tablet */}
          <div className="lg:hidden grid grid-cols-1 sm:grid-cols-2 gap-3">
            {paginatedAssets.map((asset) => {
              const catName = categoryNameMap.get(asset.categoryId) || asset.categoryName || '-';
              const thumb = asset.photoUrls?.[0];
              const canMemberEdit =
                isAdmin || (asset.status !== 'Diarkibkan' && asset.status !== 'Dilupuskan');

              return (
                <div
                  key={asset.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-14 h-14 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package className="w-5 h-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/aset/${asset.id}`}
                        className="font-display font-bold text-sm text-slate-900 hover:text-emerald-700 block truncate"
                      >
                        {asset.name}
                      </Link>
                      <div className="text-xs text-slate-500 mt-0.5 truncate">
                        {catName}
                        {asset.subcategory ? ` · ${asset.subcategory}` : ''}
                      </div>
                      <div className="text-xs font-mono text-slate-500 mt-0.5">
                        {asset.assetCode}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {formatRM(asset.purchasePrice)}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className={`font-semibold ${statusColorClass(asset.status)}`}>
                        {asset.status}
                      </span>
                    </div>
                    <span className="text-slate-500">{asset.location || '-'}</span>
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <Link
                      to={`/aset/${asset.id}`}
                      className="flex-1 py-2 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold text-center min-h-[40px] flex items-center justify-center"
                    >
                      Lihat Butiran
                    </Link>
                    {canMemberEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAsset(asset);
                          setModalOpen(true);
                        }}
                        className="p-2.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 min-h-[40px] inline-flex items-center justify-center"
                        aria-label={`Sunting ${asset.name}`}
                        title="Sunting"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setArchiveTarget(asset)}
                        className="p-2.5 rounded-lg border border-slate-300 text-slate-600 min-h-[40px]"
                        aria-label={asset.status === 'Diarkibkan' ? 'Pulihkan' : 'Arkibkan'}
                      >
                        {asset.status === 'Diarkibkan' ? (
                          <ArchiveRestore className="w-4 h-4" />
                        ) : (
                          <Archive className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Kawalan Penomboran Halaman (Pagination) */}
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <span className="tabular-nums">
                Menunjukkan {startIndexDisplay}–{endIndexDisplay} daripada {filteredAssets.length} aset
              </span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label="Bilangan rekod setiap halaman"
                className="px-2 py-1 rounded border border-slate-300 text-xs bg-white font-mono"
              >
                <option value={10}>10 / halaman</option>
                <option value={20}>20 / halaman</option>
                <option value={50}>50 / halaman</option>
              </select>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 min-h-[36px]"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelum</span>
              </button>
              <span className="text-xs font-mono text-slate-700 px-2 tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 min-h-[36px]"
              >
                <span>Seterusnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Modal Daftar / Sunting Aset */}
      <AssetFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        family={family}
        profile={profile}
        categories={categories}
        editingAsset={editingAsset}
        onSuccess={(msg, warning) => {
          setFeedback({
            type: warning ? 'warning' : 'success',
            message: warning ? `${msg} ${warning}` : msg,
          });
        }}
      />

      {/* Dialog Pengesahan Arkib */}
      {archiveTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <h3 className="font-display text-base font-bold text-slate-900">
              {archiveTarget.status === 'Diarkibkan' ? 'Pulihkan Aset?' : 'Arkibkan Aset?'}
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              {archiveTarget.status === 'Diarkibkan'
                ? `Aset "${archiveTarget.name}" (${archiveTarget.assetCode}) akan dipulihkan semula kepada status Aktif.`
                : `Aset "${archiveTarget.name}" (${archiveTarget.assetCode}) akan diarkibkan dan bukannya dipadam kekal supaya sejarah transaksi kekal terpelihara.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmArchive}
                disabled={processingArchive}
                className="px-4 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-semibold"
              >
                {processingArchive ? 'Memproses...' : 'Sahkan'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Perincian Flashcard Aset */}
      {flashcardModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {flashcardModal === 'ACTIVE' && `Perincian Aset Aktif (${summary.activeCount})`}
                  {flashcardModal === 'TOTAL_VALUE' && `Perincian Nilai Perolehan Aset (${summary.nonArchived.length} aset)`}
                  {flashcardModal === 'REPAIR' && `Perincian Aset Dalam Pembaikan (${summary.repairCount})`}
                  {flashcardModal === 'WARRANTY_EXPIRING' && `Waranti Tamat Dalam ≤30 Hari (${summary.warrantyExpiring})`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {flashcardModal === 'TOTAL_VALUE'
                    ? `Jumlah keseluruhan (tidak termasuk aset diarkibkan): ${formatRM(summary.totalValue)}`
                    : 'Klik pada nama aset untuk membuka halaman profil terperinci.'}
                </p>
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
              {flashcardModal === 'TOTAL_VALUE' && summary.categoryValueBreakdown.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Pecahan Nilai Mengikut Kategori
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {summary.categoryValueBreakdown.map((cb) => (
                      <div
                        key={cb.name}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                      >
                        <span className="font-medium text-slate-700 truncate">
                          {cb.name} ({cb.count})
                        </span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                          {formatRM(cb.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Senarai Aset Berkaitan
                </h4>
                {(() => {
                  const list =
                    flashcardModal === 'ACTIVE'
                      ? summary.activeAssets
                      : flashcardModal === 'TOTAL_VALUE'
                        ? summary.nonArchived
                        : flashcardModal === 'REPAIR'
                          ? summary.repairAssets
                          : summary.warrantyExpiringAssets;

                  if (list.length === 0) {
                    return (
                      <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                        Tiada aset dalam kategori ini.
                      </div>
                    );
                  }

                  const todayMs = new Date().setHours(0, 0, 0, 0);

                  return (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {list.map((asset) => {
                        const catName = categoryNameMap.get(asset.categoryId) || asset.categoryName || '-';
                        let daysLeftLabel = '';
                        if (flashcardModal === 'WARRANTY_EXPIRING' && asset.warrantyExpiryDate) {
                          const expMs = new Date(asset.warrantyExpiryDate).setHours(0, 0, 0, 0);
                          const diffDays = Math.max(0, Math.round((expMs - todayMs) / 86400000));
                          daysLeftLabel = diffDays === 0 ? 'Tamat hari ini' : `${diffDays} hari lagi`;
                        }
                        return (
                          <div
                            key={asset.id}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white hover:bg-slate-50/60"
                          >
                            <div className="min-w-0">
                              <Link
                                to={`/aset/${asset.id}`}
                                onClick={() => setFlashcardModal(null)}
                                className="text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline block truncate"
                              >
                                {asset.name}
                              </Link>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                <span className="font-mono">{asset.assetCode}</span> · {catName}
                                {asset.location ? ` · ${asset.location}` : ''}
                              </div>
                              {flashcardModal === 'WARRANTY_EXPIRING' && asset.warrantyExpiryDate && (
                                <div className="text-[11px] font-medium text-purple-700 mt-0.5 font-mono">
                                  Tamat Waranti: {formatDateMY(asset.warrantyExpiryDate)} ({daysLeftLabel})
                                </div>
                              )}
                            </div>
                            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                              <div className="text-right">
                                <div className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                                  {formatRM(asset.purchasePrice)}
                                </div>
                                <div className={`text-[11px] font-semibold ${statusColorClass(asset.status)}`}>
                                  {asset.status}
                                </div>
                              </div>
                              <Link
                                to={`/aset/${asset.id}`}
                                onClick={() => setFlashcardModal(null)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700"
                              >
                                Buka
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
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
      )}
    </div>
  );
}
