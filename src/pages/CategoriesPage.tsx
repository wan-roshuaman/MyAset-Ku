import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Download,
  Edit3,
  FolderPlus,
  Layers,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  exportCategoriesWorkbook,
  formatImportSummaryMessage,
  importCategoriesFromFile,
} from '../services/excelDataService';
import {
  createCategory,
  subscribeCategories,
  toggleArchiveCategory,
  updateCategory,
} from '../services/firestoreService';
import type { Category } from '../types';
import { VALIDATION_LIMITS } from '../utils/formatters';

function parseBulkSubcategoryInput(raw: string): string[] {
  return raw
    .split(/[,;\n\r]+/)
    .map((item) => item.trim().slice(0, 60))
    .filter(Boolean);
}

export function CategoriesPage() {
  const { family, profile } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'AKTIF' | 'DIARKIB'>('AKTIF');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState(1);
  const [subcategories, setSubcategories] = useState<string[]>([]);
  const [newSubcategory, setNewSubcategory] = useState('');

  const [confirmArchive, setConfirmArchive] = useState<Category | null>(null);
  const [saving, setSaving] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const isAdmin = profile?.role === 'SUPER_ADMIN' || profile?.role === 'FAMILY_ADMIN';

  useEffect(() => {
    if (!family || !profile) return;
    setLoading(true);
    const unsub = subscribeCategories(family.id, profile.uid, (items) => {
      setCategories(items);
      setLoading(false);
    });
    return () => unsub();
  }, [family, profile]);

  const filteredCategories = useMemo(() => {
    return categories.filter((cat) => {
      const matchesStatus = statusFilter === 'AKTIF' ? !cat.isArchived : cat.isArchived;
      const q = searchTerm.trim().toLowerCase();
      if (!q) return matchesStatus;
      const inName = cat.name.toLowerCase().includes(q);
      const inCode = cat.code.toLowerCase().includes(q);
      const inSubs = cat.subcategories.some((s) => s.toLowerCase().includes(q));
      return matchesStatus && (inName || inCode || inSubs);
    });
  }, [categories, searchTerm, statusFilter]);

  const pendingBulkCount = useMemo(
    () => parseBulkSubcategoryInput(newSubcategory).length,
    [newSubcategory]
  );

  const openCreateModal = () => {
    setEditingCategory(null);
    setName('');
    setCode('');
    setDescription('');
    setSortOrder(categories.length + 1);
    setSubcategories([]);
    setNewSubcategory('');
    setModalOpen(true);
  };

  const openEditModal = (cat: Category) => {
    setEditingCategory(cat);
    setName(cat.name);
    setCode(cat.code);
    setDescription(cat.description || '');
    setSortOrder(cat.sortOrder ?? 1);
    setSubcategories([...cat.subcategories]);
    setNewSubcategory('');
    setModalOpen(true);
  };

  const mergeSubcategories = (existing: string[], incoming: string[]): { next: string[]; added: number; truncated: boolean } => {
    const next = [...existing];
    let added = 0;
    let truncated = false;
    for (const item of incoming) {
      if (next.length >= VALIDATION_LIMITS.subcategoryMaxCount) {
        truncated = true;
        break;
      }
      if (!next.some((s) => s.toLowerCase() === item.toLowerCase())) {
        next.push(item);
        added++;
      }
    }
    return { next, added, truncated };
  };

  const addSubcategoryItems = () => {
    const items = parseBulkSubcategoryInput(newSubcategory);
    if (items.length === 0) return;

    if (subcategories.length >= VALIDATION_LIMITS.subcategoryMaxCount) {
      setFeedback({ type: 'error', message: 'Maksimum 30 subkategori dibenarkan bagi setiap kategori.' });
      return;
    }

    const { next, truncated } = mergeSubcategories(subcategories, items);
    setSubcategories(next);
    setNewSubcategory('');
    if (truncated) {
      setFeedback({
        type: 'error',
        message: 'Sebahagian subkategori tidak ditambah kerana had maksimum 30 subkategori telah dicapai.',
      });
    }
  };

  const removeSubcategoryItem = (index: number) => {
    setSubcategories(subcategories.filter((_, i) => i !== index));
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!family || !profile || !isAdmin) return;
    setFeedback(null);

    if (name.trim().length < 2) {
      setFeedback({ type: 'error', message: 'Nama kategori minimum 2 aksara.' });
      return;
    }

    // Flush any un-added bulk entries still inside the textarea so nothing typed is lost
    const pendingItems = parseBulkSubcategoryInput(newSubcategory);
    const finalSubcategories =
      pendingItems.length > 0
        ? mergeSubcategories(subcategories, pendingItems).next
        : subcategories;

    const derivedCode =
      code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_') ||
      name.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');

    setSaving(true);
    try {
      if (editingCategory) {
        await updateCategory(editingCategory.id, family, profile, {
          name,
          code: derivedCode,
          description,
          subcategories: finalSubcategories,
          sortOrder,
        });
        setFeedback({ type: 'success', message: `Kategori "${name.trim()}" berjaya dikemas kini.` });
      } else {
        await createCategory(family, profile, {
          name,
          code: derivedCode,
          description,
          subcategories: finalSubcategories,
          sortOrder,
        });
        setFeedback({ type: 'success', message: `Kategori "${name.trim()}" berjaya didaftarkan.` });
      }
      setNewSubcategory('');
      setModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan kategori.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!confirmArchive || !family || !profile || !isAdmin) return;
    setSaving(true);
    try {
      await toggleArchiveCategory(confirmArchive, family, profile);
      setFeedback({
        type: 'success',
        message: `Kategori "${confirmArchive.name}" telah ${
          confirmArchive.isArchived ? 'dipulihkan' : 'diarkibkan'
        }.`,
      });
      setConfirmArchive(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menukar status arkib kategori.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExportCategories = () => {
    if (!family || !isAdmin) return;
    exportCategoriesWorkbook(categories, family.name);
    setFeedback({
      type: 'success',
      message: `${categories.length} rekod kategori telah dimuat turun dalam fail Excel (.xlsx).`,
    });
  };

  const handleImportCategoriesFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !family || !profile || !isAdmin) return;

    setImportingExcel(true);
    setFeedback(null);
    try {
      const summary = await importCategoriesFromFile(file, family, profile, categories);
      setFeedback({
        type: 'success',
        message: formatImportSummaryMessage('Kategori', summary),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memuat naik fail Excel kategori.',
      });
    } finally {
      setImportingExcel(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Kategori dan Subkategori Aset
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Susun kategori peralatan rumah, kenderaan, elektronik dan kategori tambahan keluarga anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportCategories}
                disabled={loading}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap min-h-[44px]"
              >
                <Download className="w-4 h-4 text-emerald-700" />
                <span>Muat Turun</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportCategoriesFile}
                className="hidden"
                aria-label="Muat naik fail Excel kategori"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={importingExcel}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap min-h-[44px]"
              >
                <Upload className={`w-4 h-4 text-indigo-700 ${importingExcel ? 'animate-pulse' : ''}`} />
                <span>{importingExcel ? 'Memuat naik...' : 'Muat Naik'}</span>
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Kategori</span>
              </button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 hover:opacity-75"
            aria-label="Tutup mesej"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Flashcards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-emerald-100">Kategori Aktif</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {categories.filter((c) => !c.isArchived).length}
          </div>
        </div>
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-blue-100">Jumlah Subkategori</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {categories.reduce((acc, c) => acc + (c.subcategories?.length || 0), 0)}
          </div>
        </div>
        <div className="bg-gradient-to-br from-purple-600 to-indigo-800 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-xs font-semibold text-purple-100">Kategori Diarkibkan</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {categories.filter((c) => c.isArchived).length}
          </div>
        </div>
      </div>

      {/* Bar Carian dan Penapis */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama kategori, kod atau subkategori..."
            className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 min-h-[44px]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setStatusFilter('AKTIF')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap min-h-[36px] ${
              statusFilter === 'AKTIF'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Aktif ({categories.filter((c) => !c.isArchived).length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('DIARKIB')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap min-h-[36px] ${
              statusFilter === 'DIARKIB'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Diarkibkan ({categories.filter((c) => c.isArchived).length})
          </button>
        </div>
      </div>

      {/* Senarai Kategori */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bg-white border border-slate-200 rounded-xl p-5 animate-pulse h-44" />
          ))}
        </div>
      ) : filteredCategories.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
            <Layers className="w-6 h-6" />
          </div>
          <h3 className="font-display text-base font-bold text-slate-900">
            Tiada Kategori Ditemui
          </h3>
          <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
            {statusFilter === 'AKTIF'
              ? 'Belum ada kategori aktif yang sepadan. Anda boleh menambah kategori baharu.'
              : 'Tiada kategori yang diarkibkan buat masa ini.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredCategories.map((cat) => (
            <div
              key={cat.id}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold text-slate-900 truncate">
                      {cat.name}
                    </h3>
                    <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                      <span className="font-mono">{cat.code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{cat.subcategories.length} subkategori</span>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(cat)}
                        className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                        aria-label={`Sunting ${cat.name}`}
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmArchive(cat)}
                        className="p-2 rounded-lg text-slate-500 hover:text-amber-700 hover:bg-amber-50 transition-colors"
                        aria-label={cat.isArchived ? `Pulihkan ${cat.name}` : `Arkibkan ${cat.name}`}
                      >
                        {cat.isArchived ? (
                          <ArchiveRestore className="w-4 h-4" />
                        ) : (
                          <Archive className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {cat.description && (
                  <p className="text-xs text-slate-600 mt-3 leading-relaxed">
                    {cat.description}
                  </p>
                )}

                <div className="mt-4 pt-3 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                    Subkategori
                  </div>
                  {cat.subcategories.length === 0 ? (
                    <p className="text-xs text-slate-400">Tiada subkategori ditetapkan</p>
                  ) : (
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {cat.subcategories.join(' · ')}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Cipta / Sunting Kategori */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <FolderPlus className="w-5 h-5 text-emerald-600" />
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {editingCategory ? 'Sunting Kategori' : 'Tambah Kategori Baharu'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Kategori
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={VALIDATION_LIMITS.categoryNameMax}
                    placeholder="cth: Perabot"
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kod
                  </label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    maxLength={VALIDATION_LIMITS.categoryCodeMax}
                    placeholder="PERABOT"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Penerangan Ringkas
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={VALIDATION_LIMITS.categoryDescMax}
                    placeholder="Huraian ringkas kegunaan kategori"
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Susunan
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={sortOrder}
                    onChange={(e) => setSortOrder(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Subkategori Pukal ({subcategories.length}/30)
                  </label>
                  {subcategories.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSubcategories([])}
                      className="text-[11px] font-medium text-red-600 hover:text-red-700"
                    >
                      Kosongkan Semua
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={newSubcategory}
                    onChange={(e) => setNewSubcategory(e.target.value)}
                    placeholder={'Masukkan lebih daripada 2 subkategori serentak.\nPisahkan dengan baris baharu (Enter), koma (,) atau koma bertitik (;)\nContoh: Sofa, Meja Makan, Almari Baju, Katil'}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-500">
                      Pisahkan banyak subkategori menggunakan Enter, koma (,) atau (;).
                    </p>
                    <button
                      type="button"
                      onClick={addSubcategoryItems}
                      disabled={pendingBulkCount === 0}
                      className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0 min-h-[44px]"
                    >
                      {pendingBulkCount > 1
                        ? `Tambah Pukal (${pendingBulkCount})`
                        : 'Tambah Subkategori'}
                    </button>
                  </div>
                </div>

                {subcategories.length > 0 && (
                  <div className="mt-3 border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-40 overflow-y-auto">
                    {subcategories.map((sub, idx) => (
                      <div
                        key={`${sub}-${idx}`}
                        className="flex items-center justify-between px-3 py-2 text-xs text-slate-800"
                      >
                        <span className="min-w-0 pr-2 break-words">
                          <span className="text-slate-400 font-mono mr-2">{idx + 1}.</span>
                          {sub}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeSubcategoryItem(idx)}
                          className="text-red-600 hover:text-red-700 font-medium shrink-0 py-1 px-2"
                        >
                          Buang
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold min-h-[44px]"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Kategori'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dialog Pengesahan Arkib */}
      {confirmArchive && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <h3 className="font-display text-base font-bold text-slate-900">
              {confirmArchive.isArchived ? 'Pulihkan Kategori?' : 'Arkibkan Kategori?'}
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              {confirmArchive.isArchived
                ? `Kategori "${confirmArchive.name}" akan dipulihkan semula ke senarai kategori aktif.`
                : `Kategori "${confirmArchive.name}" akan diarkibkan dan disembunyikan daripada pilihan baharu tanpa memadam sejarah aset sedia ada.`}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmArchive(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmArchive}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
              >
                {saving ? 'Memproses...' : 'Sahkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
